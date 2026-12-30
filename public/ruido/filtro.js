/* Quita el ruido con RNNoise en el hilo de audio. Lo carga src/lib/noise-filter.ts. */

const FRAME = 480;
// RNNoise trabaja con muestras de 16 bits.
const SCALE = 32768;

class NoiseFilterProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    let wasm;
    const imports = {
      env: {
        __assert_fail() {
          throw new Error("RNNoise ha fallado");
        },
        emscripten_resize_heap(size) {
          const { memory } = wasm;
          return memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536)) >= 0 ? 1 : 0;
        },
      },
      wasi_snapshot_preview1: { fd_write: () => 0 },
    };
    // Aquí no hay carga asíncrona fiable, y este contexto aún no suena: compilar no corta nada.
    wasm = new WebAssembly.Instance(new WebAssembly.Module(processorOptions.wasm), imports).exports;
    wasm.emscripten_stack_init();
    wasm.__wasm_call_ctors();
    this.wasm = wasm;
    this.state = wasm.rnnoise_create(0);
    this.pointer = wasm.malloc(FRAME * 4);
    if (!this.state || !this.pointer) throw new Error("Sin memoria para RNNoise");

    this.input = new Float32Array(FRAME);
    this.filled = 0;
    // Cola circular de salida. Lleva la ventaja justa para que nunca falten muestras.
    this.output = new Float32Array(FRAME * 4);
    this.readAt = 0;
    this.writeAt = FRAME;
    this.port.postMessage("listo");
  }

  process([input], [output]) {
    const from = input[0];
    const to = output[0];
    for (let i = 0; i < to.length; i++) {
      this.input[this.filled++] = from ? from[i] : 0;
      if (this.filled === FRAME) {
        this.clean();
        this.filled = 0;
      }
      to[i] = this.output[this.readAt];
      this.readAt = (this.readAt + 1) % this.output.length;
    }
    return true;
  }

  clean() {
    const { wasm, pointer } = this;
    // Se crea cada vez porque la memoria de WebAssembly puede cambiar de sitio al crecer.
    const samples = new Float32Array(wasm.memory.buffer, pointer, FRAME);
    for (let i = 0; i < FRAME; i++) samples[i] = this.input[i] * SCALE;
    wasm.rnnoise_process_frame(this.state, pointer, pointer);
    for (let i = 0; i < FRAME; i++) {
      this.output[this.writeAt] = samples[i] / SCALE;
      this.writeAt = (this.writeAt + 1) % this.output.length;
    }
  }
}

registerProcessor("quitar-ruido", NoiseFilterProcessor);
