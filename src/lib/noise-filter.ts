/** RNNoise solo entiende sonido a 48 kHz. */
const SAMPLE_RATE = 48_000;
const START_TIMEOUT_MS = 10_000;

const KEY = "voz-amigos:quitar-ruido";

/** Activado salvo que se haya quitado. Con el almacenamiento bloqueado, no se recuerda. */
export function readCleanNoise() {
  try {
    return localStorage.getItem(KEY) !== "no";
  } catch {
    return true;
  }
}

export function saveCleanNoise(clean: boolean) {
  try {
    if (clean) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "no");
  } catch {}
}

let download: Promise<ArrayBuffer> | undefined;

/** Son casi 3 MB: se descargan una vez y se vuelve a intentar si falla. */
function loadModel() {
  download ??= fetch("/ruido/rnnoise.wasm")
    .then((response) => {
      if (!response.ok) throw new Error(`Error ${response.status} al descargar el filtro de ruido`);
      return response.arrayBuffer();
    })
    .catch((error) => {
      download = undefined;
      throw error;
    });
  return download;
}

export interface NoiseFilter {
  track: MediaStreamTrack;
  /** Si el sistema para el audio de la página, el filtro solo daría silencio. */
  running(): boolean;
  close(): void;
}

/** Limpia el ruido del micro en este mismo equipo: el sonido no sale a ningún servidor. */
export async function openNoiseFilter(mic: MediaStream, changed: () => void): Promise<NoiseFilter> {
  const wasm = await loadModel();
  // Contexto propio: los 48 kHz pueden no ser los del equipo.
  const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
  let broken = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await context.audioWorklet.addModule("/ruido/filtro.js");
    const node = new AudioWorkletNode(context, "quitar-ruido", {
      channelCount: 1,
      channelCountMode: "explicit",
      outputChannelCount: [1],
      processorOptions: { wasm },
    });
    const output = context.createMediaStreamDestination();
    output.channelCount = 1;
    context.createMediaStreamSource(mic).connect(node).connect(output);
    await new Promise<void>((resolve, reject) => {
      node.port.onmessage = () => resolve();
      node.onprocessorerror = () => {
        broken = true;
        reject(new Error("El filtro de ruido se ha parado"));
        changed();
      };
      timer = setTimeout(() => reject(new Error("El filtro de ruido no arranca")), START_TIMEOUT_MS);
    });
    context.onstatechange = changed;
    const [track] = output.stream.getAudioTracks();
    return {
      track,
      running: () => {
        if (!broken && context.state !== "running") void context.resume().catch(() => {});
        return !broken && context.state === "running";
      },
      close: () => {
        context.onstatechange = null;
        node.onprocessorerror = null;
        track.stop();
        void context.close();
      },
    };
  } catch (error) {
    void context.close();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
