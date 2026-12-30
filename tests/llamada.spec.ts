import { existsSync } from "node:fs";
import {
  chromium,
  expect,
  firefox,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

/** Guarda lo que la página abre, para comprobar la voz y el micro de verdad. */
function spy() {
  const w = window as unknown as Spied;
  w.pcs = [];
  w.audios = [];
  w.mics = [];
  w.chat = [];
  const PeerConnection = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends PeerConnection {
    constructor(config?: RTCConfiguration) {
      super(config);
      w.pcs.push(this);
    }
    createDataChannel(label: string, options?: RTCDataChannelInit) {
      const channel = super.createDataChannel(label, options);
      channel.addEventListener?.("message", ({ data }) => w.chat.push(String(data)));
      return channel;
    }
  };
  const NativeAudio = window.Audio;
  window.Audio = function () {
    const audio = new NativeAudio();
    w.audios.push(audio);
    return audio;
  } as unknown as typeof Audio;
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await open(constraints);
    w.mics.push(stream.getAudioTracks()[0]);
    return stream;
  };
  // Una pantalla de mentira a 1080p, siempre en movimiento.
  w.screens = [];
  navigator.mediaDevices.getDisplayMedia = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const context = canvas.getContext("2d")!;
    let frame = 0;
    setInterval(() => {
      context.fillStyle = `hsl(${frame++ % 360} 80% 50%)`;
      context.fillRect(0, 0, 1920, 1080);
    }, 16);
    const stream = canvas.captureStream(60);
    w.screens.push(stream.getVideoTracks()[0]);
    return stream;
  };
}

interface Spied {
  pcs: RTCPeerConnection[];
  audios: HTMLAudioElement[];
  mics: MediaStreamTrack[];
  /** Lo que llega por el chat, sin procesar. */
  chat: string[];
  screens: MediaStreamTrack[];
}

const newRoom = () => `/sala/${crypto.randomUUID().replaceAll("-", "")}`;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Abre o cierra los controles de alguien en el panel. */
const openControls = (page: Page, nick: string) =>
  page.locator("summary", { hasText: nick }).click();

// Playwright no los cierra solo: sus micros se acumulan hasta que Chrome no abre ninguno más.
const contexts: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

/** Cada participante usa su propio contexto, como si fuera otro ordenador. */
async function newPage(browser: Browser) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  contexts.push(context);
  const page = await context.newPage();
  await page.addInitScript(spy);
  return page;
}

async function fillAndEnter(page: Page, nick: string) {
  const input = page.getByLabel("Tu apodo");
  // Lo escrito antes de que React arranque se pierde.
  await expect
    .poll(() => input.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__react"))))
    .toBe(true);
  await input.fill(nick);
  await button(page, "Entrar").click();
}

async function enter(browser: Browser, room: string, nick: string) {
  const page = await newPage(browser);
  await page.goto(room);
  await fillAndEnter(page, nick);
  await expect(button(page, "Salir")).toBeVisible();
  return page;
}

/** Sonido recibido en total de cada conexión abierta. */
const energy = (page: Page) =>
  page.evaluate(async () => {
    const found: number[] = [];
    for (const pc of (window as unknown as Spied).pcs) {
      if (pc.connectionState !== "connected") continue;
      (await pc.getStats()).forEach((entry) => {
        if (entry.type === "inbound-rtp") found.push(entry.totalAudioEnergy);
      });
    }
    return found;
  });

const outputs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Spied).audios
      .filter((audio) => audio.srcObject)
      .map(({ muted, volume }) => ({ muted, volume })),
  );

const mics = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Spied).mics.map(({ enabled, readyState }) => ({ enabled, readyState })),
  );

/** El micro de mentira de Chrome da pitidos, y el filtro los quita porque no son voz. */
const noiseFilter = (page: Page) => page.getByRole("switch", { name: "Quitar ruido de fondo" });

const count = (page: Page, people: number) =>
  expect(page.getByRole("heading", { level: 1 })).toHaveText(
    people === 1 ? "Estás solo en la sala" : `${people} en la sala`,
  );

/** Espera a que el vídeo de la pantalla compartida llegue a 1080p y avance. */
async function seesScreen(page: Page, nick: string) {
  const video = page.getByRole("region", { name: `Pantalla de ${nick}` }).locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(1080);
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime);
  const before = await time();
  await expect.poll(time).toBeGreaterThan(before);
}

const openConnections = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as Spied).pcs.filter((pc) => pc.connectionState === "connected").length,
  );

test("tres personas se oyen y quien silencia su micro deja de oírse", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await enter(browser, room, "Marta");
  const leo = await enter(browser, room, "Leo");
  for (const page of [dani, marta, leo]) {
    await count(page, 3);
    await expect
      .poll(async () => (await energy(page)).filter((e) => e > 0).length)
      .toBe(2);
  }
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toHaveCount(2);

  for (const page of [marta, leo]) await noiseFilter(page).click();
  await button(marta, "Silenciar micro").click();
  await expect(dani.getByText(/^Micro silenciado/)).toBeVisible();
  await dani.waitForTimeout(1500);
  const before = await energy(dani);
  await dani.waitForTimeout(2500);
  const after = await energy(dani);
  expect(after.filter((e, i) => e - before[i] < 1e-6)).toHaveLength(1);
});

test("salir y cerrar la pestaña quitan al participante", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await enter(browser, room, "Marta");
  const leo = await enter(browser, room, "Leo");
  await count(dani, 3);
  await button(marta, "Salir").click();
  await count(dani, 2);
  // Supabase tarda unos segundos en registrar a quien entra; sin eso no avisa de que se ha ido.
  await dani.waitForTimeout(5000);
  await leo.close();
  await count(dani, 1);
});

test("silenciar y cambiar el volumen solo afecta a esa persona", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  await enter(browser, room, "Marta");
  await enter(browser, room, "Leo");
  await expect.poll(async () => (await outputs(dani)).length).toBe(2);
  const muted = async () => (await outputs(dani)).filter((o) => o.muted).length;

  const volume = (nick: string) => dani.getByRole("slider", { name: `Volumen de ${nick}` });
  await expect(volume("Marta")).toBeHidden();
  await openControls(dani, "Leo");
  await expect(volume("Leo")).toBeVisible();
  await openControls(dani, "Marta");
  await expect(volume("Leo")).toBeHidden();

  await button(dani, "Silenciar a Marta").click();
  await expect(dani.getByText(/^Silenciado solo para ti/)).toBeVisible();
  expect(await muted()).toBe(1);

  await button(dani, "Dejar de oír").click();
  expect(await muted()).toBe(2);
  await button(dani, "Volver a oír").click();
  expect(await muted()).toBe(1);

  await volume("Marta").press("ArrowLeft");
  expect((await outputs(dani)).map((o) => o.volume).sort()).toEqual([0.95, 1]);
  expect(await muted()).toBe(0);
});

test("si el navegador para el sonido, avisa y se activa con un toque", async ({ browser }) => {
  const room = newRoom();
  const a = await newPage(browser);
  // Como en iPhone: sin un toque reciente no deja sonar nada.
  await a.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    let allowed = false;
    document.addEventListener(
      "click",
      ({ target }) => (allowed ||= (target as Element).textContent === "Activar sonido"),
      true,
    );
    HTMLMediaElement.prototype.play = function () {
      if (allowed) return play.call(this);
      this.pause();
      return Promise.reject(new DOMException("Hace falta un toque", "NotAllowedError"));
    };
  });
  await a.goto(room);
  await fillAndEnter(a, "Ana");
  await enter(browser, room, "Bea");
  await button(a, "Activar sonido").click();
  await expect(button(a, "Activar sonido")).toHaveCount(0);
  const paused = () => a.evaluate(() => (window as unknown as Spied).audios
    .filter((audio) => audio.srcObject).map((audio) => audio.paused));
  await expect.poll(paused).toEqual([false]);

  // Si se para a media llamada, vuelve solo.
  await a.evaluate(() => (window as unknown as Spied).audios.forEach((audio) => audio.pause()));
  await expect.poll(paused).toEqual([false]);
});

/** Un micro que solo capta a alguien tecleando. */
function typing() {
  const { mediaDevices } = navigator;
  mediaDevices.getUserMedia = async () => {
    const context = new AudioContext();
    const { sampleRate } = context;
    const keys = context.createBuffer(1, sampleRate * 2, sampleRate);
    const samples = keys.getChannelData(0);
    for (let start = 0; start < samples.length; start += Math.round(sampleRate * 0.17)) {
      const pitch = 2000 + 2000 * Math.random();
      for (let i = 0; i < sampleRate * 0.05 && start + i < samples.length; i++) {
        const time = i / sampleRate;
        samples[start + i] =
          0.2 * (Math.random() * 2 - 1) * Math.exp(-time / 0.004) +
          0.12 * Math.sin(2 * Math.PI * pitch * time) * Math.exp(-time / 0.006);
      }
    }
    const source = new AudioBufferSourceNode(context, { buffer: keys, loop: true });
    const output = context.createMediaStreamDestination();
    source.connect(output);
    source.start();
    return output.stream;
  };
}

test("el teclado no llega a los demás salvo que se quite el filtro", async ({ browser }) => {
  const room = newRoom();
  const marta = await enter(browser, room, "Marta");
  const dani = await newPage(browser);
  await dani.addInitScript(typing);
  await dani.goto(room);
  await fillAndEnter(dani, "Dani");
  await expect(marta.getByText(/^Conectado, \d+ ms$/)).toBeVisible();

  const heard = async () => {
    // Deja pasar lo que quede del estado anterior.
    await marta.waitForTimeout(1500);
    const [before] = await energy(marta);
    await marta.waitForTimeout(2000);
    return (await energy(marta))[0] - before;
  };
  const filter = noiseFilter(dani);
  await expect(filter).toBeChecked();
  const clean = await heard();
  await filter.click();
  await expect(filter).not.toBeChecked();
  const noisy = await heard();
  expect(noisy).toBeGreaterThan(1e-5);
  expect(clean).toBeLessThan(noisy / 100);

  // Se recuerda para la próxima llamada.
  await button(dani, "Salir").click();
  await button(dani, "Entrar").click();
  await expect(filter).not.toBeChecked();
});

test("si el filtro de ruido no carga, avisa y la voz sigue", async ({ browser }) => {
  const room = newRoom();
  const marta = await enter(browser, room, "Marta");
  const dani = await newPage(browser);
  await dani.route("**/ruido/rnnoise.wasm", (route) => route.abort());
  await dani.goto(room);
  await fillAndEnter(dani, "Dani");
  await expect(dani.getByText("No se pudo quitar el ruido")).toBeVisible();
  await expect.poll(async () => (await energy(marta)).some((e) => e > 0)).toBe(true);
});

test("volver a oír deja el micro como estaba", async ({ browser }) => {
  const page = await enter(browser, newRoom(), "Dani");
  const live = async () => (await mics(page)).at(-1)?.enabled;

  await button(page, "Silenciar micro").click();
  await button(page, "Dejar de oír").click();
  await button(page, "Volver a oír").click();
  expect(await live()).toBe(false);

  await button(page, "Activar micro").click();
  await button(page, "Dejar de oír").click();
  expect(await live()).toBe(false);
  await button(page, "Volver a oír").click();
  expect(await live()).toBe(true);
});

test("se puede salir y volver a entrar al instante", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await enter(browser, room, "Marta");
  await count(dani, 2);
  await button(marta, "Salir").click();
  await button(marta, "Entrar").click();
  await count(marta, 2);
  await count(dani, 2);
  expect((await mics(marta)).map((m) => m.readyState)).toEqual(["ended", "live"]);
});

test("una página restaurada con atrás pide entrar de nuevo", async ({ browser }) => {
  const page = await enter(browser, newRoom(), "Dani");
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expect(button(page, "Entrar")).toBeVisible();
  expect((await mics(page)).at(-1)?.readyState).toBe("ended");
});

test("funciona con el almacenamiento bloqueado", async ({ browser }) => {
  const page = await newPage(browser);
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("bloqueado", "SecurityError");
      },
    }),
  );
  await page.goto(newRoom());
  await fillAndEnter(page, "Dani");
  await count(page, 1);
});

test("la novena persona no entra", async ({ browser }) => {
  test.setTimeout(90_000);
  const room = newRoom();
  const people: Page[] = [];
  for (let i = 1; i <= 8; i++) people.push(await enter(browser, room, `P${i}`));
  await count(people[0], 8);

  const late = await newPage(browser);
  await late.goto(room);
  await fillAndEnter(late, "Tarde");
  await expect(late.getByText("La sala está llena")).toBeVisible();
  expect((await mics(late)).at(-1)?.readyState).toBe("ended");
  await count(people[0], 8);

  await button(people[7], "Salir").click();
  await count(people[0], 7);
  await button(late, "Entrar").click();
  await count(late, 8);
});

test("sin permiso de micro explica qué hacer", async ({ browser }) => {
  const page = await newPage(browser);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await page.goto(newRoom());
  await fillAndEnter(page, "Dani");
  await expect(page.getByText("tiene bloqueado el micro")).toBeVisible();
});

test("si no se puede cambiar el volumen, solo sale silenciar", async ({ browser }) => {
  const room = newRoom();
  await enter(browser, room, "Marta");
  const page = await newPage(browser);
  // Así se comporta iOS.
  await page.addInitScript(() =>
    Object.defineProperty(HTMLMediaElement.prototype, "volume", { get: () => 1, set() {} }),
  );
  await page.goto(room);
  await fillAndEnter(page, "Dani");
  await openControls(page, "Marta");
  await expect(button(page, "Silenciar a Marta")).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
});

test("una sala privada no deja entrar solo con el link", async ({ browser }) => {
  const dani = await newPage(browser);
  await dani.goto("/");
  const isPrivate = dani.getByRole("radio", { name: /^Privada/ });
  await expect
    .poll(() => isPrivate.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__react"))))
    .toBe(true);
  await isPrivate.check();
  const field = dani.getByLabel("Contraseña", { exact: true });
  await field.fill("abc");
  await button(dani, "Crear sala").click();
  await expect(dani.getByText("al menos 6 caracteres")).toBeVisible();
  await field.fill("Pájaro azul 7");
  await button(dani, "Crear sala").click();
  await expect(dani).toHaveURL(/\/sala\/[0-9a-f]{32}-[0-9a-f]{4}$/);
  // Quien la crea no la escribe otra vez.
  await fillAndEnter(dani, "Dani");
  await count(dani, 1);
  const room = new URL(dani.url()).pathname;

  const marta = await newPage(browser);
  await marta.goto(room);
  const password = marta.getByLabel("Contraseña de la sala");
  await expect(password).toHaveValue("");
  await password.fill("pájaro azul 7");
  await fillAndEnter(marta, "Marta");
  await expect(marta.getByText("La contraseña no es correcta")).toBeVisible();
  expect(await mics(marta)).toEqual([]);

  // Quitar el código del link lleva a otra sala, vacía.
  const leo = await enter(browser, room.split("-")[0], "Leo");

  // Con espacios de más, como los que añade el móvil.
  await password.fill("Pájaro azul 7 ");
  await button(marta, "Entrar").click();
  await count(marta, 2);
  await count(dani, 2);
  await expect.poll(async () => (await energy(dani)).some((e) => e > 0)).toBe(true);
  await count(leo, 1);

  expect(await dani.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    "azul",
  );
});

test("una sala pública se crea sin contraseña", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("radio", { name: /^Pública/ })).toBeChecked();
  await expect(page.getByLabel("Contraseña", { exact: true })).toHaveCount(0);
  await expect(async () => {
    await button(page, "Crear sala").click();
    await expect(page).toHaveURL(/\/sala\/[0-9a-f]{32}$/, { timeout: 2000 });
  }).toPass();
  await expect(page.getByLabel("Tu apodo")).toBeVisible();
  await expect(page.getByLabel("Contraseña de la sala")).toHaveCount(0);
});

/** Abre el chat si está cerrado y escribe; sin destinatario, a toda la sala. */
async function write(page: Page, text: string, to?: string) {
  const chat = page.getByRole("region", { name: "Chat", exact: true });
  if (!(await chat.isVisible())) await page.getByRole("button", { name: /^Chat/ }).click();
  await chat
    .getByLabel("Para quién")
    .selectOption({ label: to ? `Solo ${to}` : "Toda la sala" });
  await chat.getByRole("textbox").fill(text);
  await chat.getByRole("textbox").press("Enter");
}

const messages = (page: Page) => page.getByRole("log", { name: "Mensajes" }).getByRole("listitem");
const unread = (page: Page, amount: number) =>
  expect(button(page, `Chat ${amount} sin leer`)).toBeVisible();
/** Todo lo que ha llegado a este navegador por el chat, se vea o no. */
const rawChat = (page: Page) =>
  page.evaluate(() => (window as unknown as Spied).chat.join("\n"));

test("el chat llega a toda la sala y lo privado solo a su destinatario", async ({ browser }) => {
  const room = newRoom();
  const dani = await newPage(browser);
  const sent: string[] = [];
  dani.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => sent.push(String(payload))),
  );
  await dani.goto(room);
  await fillAndEnter(dani, "Dani");
  const marta = await enter(browser, room, "Marta");
  const leo = await enter(browser, room, "Leo");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toHaveCount(2);

  await write(dani, "hola a todos <b>ya</b>");
  await unread(marta, 1);
  await unread(leo, 1);
  await write(dani, "secreto para Marta", "Marta");
  await unread(marta, 2);
  await expect(messages(dani).last()).toContainText("Privado: tú a Marta");

  await button(marta, "Chat 2 sin leer").click();
  await expect(messages(marta)).toHaveText([
    "Danihola a todos <b>ya</b>",
    "Privado: Dani a tisecreto para Marta",
  ]);
  await write(marta, "respuesta privada", "Dani");
  await write(marta, "mira https://example.com/a?b=1. Y javascript:alert(1)");
  await expect(messages(dani)).toHaveCount(4);
  const link = messages(dani).last().getByRole("link");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", "https://example.com/a?b=1");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  // El último mensaje a la sala ya ha llegado: lo privado, de llegar, estaría antes.
  await unread(leo, 2);
  expect(await rawChat(marta)).toContain("secreto");
  expect(await rawChat(leo)).toContain("hola a todos");
  expect(await rawChat(leo)).not.toMatch(/secreto|privada/);
  // El chat no pasa por el servidor.
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.join("\n")).not.toMatch(/hola a todos|secreto/);
  expect(await dani.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(
    /hola a todos|secreto/,
  );
  await expect(dani.getByText("Puede que no haya llegado")).toHaveCount(0);

  // Con el chat, la voz sigue yendo en paquetes de 10 ms: unos 100 por segundo.
  const packets = () =>
    dani.evaluate(async () => {
      const pc = (window as unknown as Spied).pcs.find((p) => p.connectionState === "connected")!;
      const entries = [...(await pc.getStats()).values()];
      const voice = entries.find((entry) => entry.type === "inbound-rtp");
      return { total: voice.packetsReceived as number, at: voice.timestamp as number };
    });
  const before = await packets();
  await dani.waitForTimeout(2000);
  const after = await packets();
  expect(((after.total - before.total) * 1000) / (after.at - before.at)).toBeGreaterThan(80);
});

test("el chat funciona al salir y volver, y lo privado no cambia de destino solo", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await enter(browser, room, "Marta");
  const leo = await enter(browser, room, "Leo");
  await count(dani, 3);
  await write(dani, "antes", "Marta");
  await unread(marta, 1);
  await dani.getByRole("textbox").fill("sigue siendo secreto");

  await button(marta, "Salir").click();
  await expect(dani.getByText("Marta ha salido de la sala")).toBeVisible();
  await expect(button(dani, "Enviar en privado")).toBeDisabled();
  await dani.getByRole("textbox").press("Enter");

  await button(marta, "Entrar").click();
  await count(dani, 3);
  await write(dani, "después", "Marta");
  await unread(marta, 1);
  await write(marta, "a todos");
  await unread(leo, 1);
  // Al salir se perdió lo anterior.
  await expect(messages(marta)).toHaveText(["Privado: Dani a tidespués", "Túa todos"]);
  await expect(messages(dani)).toHaveCount(3);
  expect(await rawChat(leo)).not.toMatch(/antes|secreto|después/);
});

test("avisa si un mensaje no llega y el chat vuelve al rehacerse la conexión", async ({ browser }) => {
  test.setTimeout(100_000);
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  await write(dani, "¿hay alguien?");
  await expect(messages(dani).last()).toContainText("no había nadie más");
  const marta = await enter(browser, room, "Marta");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toBeVisible();

  // Se corta la conexión sin despedirse: hay que empezar una sesión nueva.
  await marta.evaluate(() => (window as unknown as Spied).pcs.forEach((pc) => pc.close()));
  await write(dani, "perdido");
  await expect(messages(dani).last()).toContainText("Puede que no haya llegado a Marta");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toBeVisible({ timeout: 60_000 });
  await write(dani, "de vuelta");
  await unread(marta, 1);
  expect(await rawChat(marta)).not.toContain("perdido");
});

test("avisa si el otro usa una versión de la web sin chat", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await newPage(browser);
  // Así se comporta la versión antigua: no añade el canal a la conexión.
  await marta.addInitScript(() => {
    RTCPeerConnection.prototype.createDataChannel = () => ({}) as RTCDataChannel;
  });
  await marta.goto(room);
  await fillAndEnter(marta, "Marta");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toBeVisible();
  await write(dani, "hola");
  await expect(messages(dani).last()).toContainText("Puede que no haya llegado a Marta");
  await expect.poll(async () => (await energy(dani)).some((e) => e > 0)).toBe(true);
});

test("Chrome y Firefox chatean", async ({ browser }) => {
  test.skip(!existsSync(firefox.executablePath()), "Falta: npx playwright install firefox");
  const other = await launchFirefox();
  try {
    // Dos salas para que cada navegador entre primero una vez.
    const chat = async (first: Browser, second: Browser) => {
      const room = newRoom();
      const a = await enter(first, room, "Primero");
      const b = await enter(second, room, "Segundo");
      await count(a, 2);
      await write(a, "para todos");
      await unread(b, 1);
      await write(b, "solo para ti", "Primero");
      await expect(messages(a).last()).toHaveText("Privado: Segundo a tisolo para ti");
      await a.waitForTimeout(8500);
      for (const page of [a, b])
        await expect(page.getByText("Puede que no haya llegado")).toHaveCount(0);
    };
    await Promise.all([chat(browser, other), chat(other, browser)]);
  } finally {
    await other.close();
  }
});

test("en móvil el chat ocupa la pantalla y se maneja con teclado", async ({ browser }) => {
  const room = newRoom();
  const marta = await enter(browser, room, "NombreLarguisimoDe24Letr");
  const page = await enter(browser, room, "Dani");
  await count(marta, 2);
  await page.setViewportSize({ width: 375, height: 667 });
  await button(page, "Chat").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("uno");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("dos");
  await page.keyboard.press("Enter");
  await expect(messages(page)).toHaveCount(1);
  for (let i = 0; i < 12; i++) await write(marta, "x".repeat(200), "Dani");
  await expect(messages(page)).toHaveCount(13);
  await expect(messages(page).last()).toBeInViewport();
  await expect(button(page, "Enviar")).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Cerrar chat")).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(button(page, "Chat")).toBeFocused();
  await expect(page.getByRole("log")).toBeHidden();
});

test("un link incorrecto avisa", async ({ page }) => {
  await page.goto("/sala/abc");
  await expect(page.getByText("no lleva a ninguna sala")).toBeVisible();
});

test("en móvil nada se sale de la pantalla", async ({ browser }) => {
  const room = newRoom();
  await enter(browser, room, "Marta");
  const page = await enter(browser, room, "NombreLarguisimoDe24Letr");
  await count(page, 2);
  await page.setViewportSize({ width: 375, height: 760 });
  await openControls(page, "Marta");
  await expect(button(page, "Silenciar a Marta")).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("la web se llama Voz Amego", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Voz Amego");
});

const launchFirefox = () =>
  firefox.launch({
    // La configuración general es para Chrome.
    channel: undefined,
    args: [],
    firefoxUserPrefs: {
      "media.navigator.streams.fake": true,
      "media.navigator.permission.disabled": true,
      "media.autoplay.default": 0,
    },
  });

test("Chrome y Firefox se oyen", async ({ browser }) => {
  test.skip(!existsSync(firefox.executablePath()), "Falta: npx playwright install firefox");
  const other = await launchFirefox();
  try {
    // Dos salas para que cada navegador entre primero una vez.
    for (const [first, second] of [
      [browser, other],
      [other, browser],
    ]) {
      const room = newRoom();
      const a = await enter(first, room, "Primero");
      const b = await enter(second, room, "Segundo");
      for (const page of [a, b]) {
        await expect(page.getByText(/^Conectado, \d+ ms$/)).toBeVisible();
        await expect.poll(async () => (await energy(page)).some((e) => e > 0)).toBe(true);
      }
    }
  } finally {
    await other.close();
  }
});

test("avisa si el navegador bloquea las llamadas directas", async ({ browser }) => {
  const blocked = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    ],
  });
  const warning = /bloquea las llamadas directas/;
  try {
    const room = newRoom();
    const a = await enter(blocked, room, "Bloqueado");
    await expect(a.getByText(warning)).toBeVisible();
    const b = await enter(browser, room, "Normal");
    await count(b, 2);
    await expect(b.getByText(warning)).toHaveCount(0);
  } finally {
    await blocked.close();
  }
});

test("guarda el resumen y el historial, y se pueden borrar", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  const marta = await enter(browser, room, "Marta");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toBeVisible();
  await noiseFilter(marta).click();
  await dani.waitForTimeout(4000);
  await button(dani, "Salir").click();

  const summary = dani.getByRole("region", { name: /^Tu última llamada duró \d+ s$/ });
  await expect(summary).toContainText("Marta");
  await expect(summary).toContainText("Tú");
  await dani.reload();
  await expect(summary).toBeVisible();

  // Otra pestaña ve el historial (localStorage), pero no el resumen (sessionStorage).
  const tab = await dani.context().newPage();
  await tab.goto("/");
  await expect(tab.getByText(/en 1 llamada\. .* es Marta: \d+ s\.$/)).toBeVisible();
  await tab.getByRole("link", { name: /^Con Marta/ }).click();
  await expect(tab).toHaveURL(new RegExp(`${room}$`));
  await expect(tab.getByLabel("Tu apodo")).toHaveValue("Dani");
  await expect(tab.getByText("Tu última llamada")).toHaveCount(0);

  await tab.goto("/");
  tab.on("dialog", (dialog) => dialog.accept());
  await button(tab, "Borrar mis datos").click();
  await expect(tab.getByText("Salas recientes")).toHaveCount(0);
  expect(await tab.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test("estar solo en una sala no se guarda como llamada", async ({ browser }) => {
  const page = await enter(browser, newRoom(), "Dani");
  await page.waitForTimeout(500);
  await button(page, "Salir").click();
  await expect(button(page, "Entrar")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["voz-amigos:apodo"]);
});

test("compartir pantalla solo envía vídeo a quien la mira y no corta la voz", async ({ browser }) => {
  const room = newRoom();
  const marta = await enter(browser, room, "Marta");
  const dani = await enter(browser, room, "Dani");
  await count(marta, 2);
  await button(marta, "Compartir pantalla").click();
  await expect(marta.getByText("Aún no la ve nadie")).toBeVisible();
  // Quien entra después también se entera.
  const leo = await enter(browser, room, "Leo");
  await expect(button(leo, "Ver la pantalla de Marta")).toBeVisible();

  await button(dani, "Ver la pantalla de Marta").click();
  await seesScreen(dani, "Marta");
  await expect(dani.getByText(/^Pantalla de Marta, 1080p a \d+ fps$/)).toBeVisible();
  await expect(marta.getByText("La ve 1 persona")).toBeVisible();
  await expect.poll(() => openConnections(marta)).toBe(3);
  await expect.poll(() => openConnections(leo)).toBe(2);
  await expect.poll(async () => (await energy(dani)).filter((e) => e > 0).length).toBe(2);

  await button(dani, "Dejar de ver").click();
  await expect(marta.getByText("Aún no la ve nadie")).toBeVisible();
  await expect.poll(() => openConnections(marta)).toBe(2);
  await button(dani, "Ver la pantalla de Marta").click();
  await seesScreen(dani, "Marta");

  await button(marta, "Dejar de compartir").click();
  await expect(dani.locator("video")).toHaveCount(0);
  await expect(leo.getByText("Marta comparte su pantalla")).toHaveCount(0);
  expect(
    await marta.evaluate(() => (window as unknown as Spied).screens[0].readyState),
  ).toBe("ended");
  await expect.poll(() => openConnections(dani)).toBe(2);
});

test("se cambia la calidad en directo y, si quien comparte sale, se cierra su pantalla", async ({ browser }) => {
  const room = newRoom();
  const marta = await enter(browser, room, "Marta");
  const dani = await enter(browser, room, "Dani");
  await button(marta, "Compartir pantalla").click();
  await button(dani, "Ver la pantalla de Marta").click();
  await seesScreen(dani, "Marta");
  await marta.getByLabel("Calidad de tu pantalla").selectOption("low");
  await expect(dani.getByText(/^Pantalla de Marta, 720p a \d+ fps$/)).toBeVisible();
  await button(marta, "Salir").click();
  await count(dani, 1);
  await expect(dani.locator("video")).toHaveCount(0);
  expect(
    await marta.evaluate(() => (window as unknown as Spied).screens[0].readyState),
  ).toBe("ended");
});

test("cancelar el selector no da error y sin captura no hay botón", async ({ browser }) => {
  const page = await enter(browser, newRoom(), "Dani");
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await button(page, "Compartir pantalla").click();
  await expect(button(page, "Compartir pantalla")).toBeVisible();
  await expect(page.getByText("No se pudo capturar")).toHaveCount(0);

  const phone = await newPage(browser);
  await phone.addInitScript(() =>
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", { value: undefined }),
  );
  await phone.goto(newRoom());
  await fillAndEnter(phone, "Leo");
  await expect(button(phone, "Salir")).toBeVisible();
  await expect(button(phone, "Compartir pantalla")).toHaveCount(0);
});

test("Chrome y Firefox se ven la pantalla", async ({ browser }) => {
  test.skip(!existsSync(firefox.executablePath()), "Falta: npx playwright install firefox");
  const other = await launchFirefox();
  try {
    const room = newRoom();
    const chrome = await enter(browser, room, "Chrome");
    const fox = await enter(other, room, "Firefox");
    await button(chrome, "Compartir pantalla").click();
    await button(fox, "Ver la pantalla de Chrome").click();
    await seesScreen(fox, "Chrome");
    await button(fox, "Compartir pantalla").click();
    await button(chrome, "Ver la pantalla de Firefox").click();
    await seesScreen(chrome, "Firefox");
  } finally {
    await other.close();
  }
});

/** Pulsa el botón de WhatsApp sin llegar a cargarlo y devuelve el enlace que abre. */
async function shareByWhatsApp(page: Page) {
  const context = page.context();
  await context.route(/^https:\/\/([^/]+\.)?(wa\.me|whatsapp\.com)\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "WhatsApp de mentira" }),
  );
  const opened = context.waitForEvent("page");
  await page.getByRole("link", { name: /^Compartir por WhatsApp/ }).click();
  const tab = await opened;
  await tab.waitForURL(/^https:\/\/wa\.me\//);
  await expect(tab.getByText("WhatsApp de mentira")).toBeVisible();
  expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ""]);
  return new URL(tab.url());
}

test("compartir por WhatsApp lleva el link y no corta la llamada", async ({ browser }) => {
  const room = newRoom();
  const dani = await enter(browser, room, "Dani");
  await enter(browser, room, "Marta");
  await count(dani, 2);
  await expect.poll(async () => (await energy(dani)).some((e) => e > 0)).toBe(true);
  const link = dani.url();

  const shared = await shareByWhatsApp(dani);
  expect(shared.origin + shared.pathname).toBe("https://wa.me/");
  expect([...shared.searchParams.keys()]).toEqual(["text"]);
  expect(shared.searchParams.get("text")).toBe(
    `Entra a hablar en mi sala de Voz Amego:\n${link}`,
  );

  expect(dani.url()).toBe(link);
  await count(dani, 2);
  expect((await mics(dani)).at(-1)).toEqual({ enabled: true, readyState: "live" });
  const [before] = await energy(dani);
  await expect.poll(async () => (await energy(dani))[0]).toBeGreaterThan(before);
});

test("en una sala privada, WhatsApp avisa de la contraseña sin incluirla", async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto("/");
  const isPrivate = page.getByRole("radio", { name: /^Privada/ });
  await expect
    .poll(() => isPrivate.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__react"))))
    .toBe(true);
  await isPrivate.check();
  await page.getByLabel("Contraseña", { exact: true }).fill("Zorro&verde=9");
  await button(page, "Crear sala").click();
  await expect(page).toHaveURL(/\/sala\/[0-9a-f]{32}-[0-9a-f]{4}$/);
  await fillAndEnter(page, "Dani");
  await count(page, 1);

  const shared = await shareByWhatsApp(page);
  const text = shared.searchParams.get("text");
  expect(text).toContain("Necesitas una contraseña");
  expect(text?.endsWith(`\n${page.url()}`)).toBe(true);
  expect(decodeURIComponent(shared.href)).not.toMatch(/zorro|verde/i);
  await count(page, 1);
});

test("el botón de WhatsApp cabe en móvil y se ve al enfocarlo", async ({ browser }) => {
  const page = await enter(browser, newRoom(), "Dani");
  await page.setViewportSize({ width: 375, height: 760 });
  const share = page.getByRole("link", { name: /^Compartir por WhatsApp/ });
  await expect(share).toBeInViewport({ ratio: 1 });
  await expect(button(page, "Copiar link")).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);

  await button(page, "Copiar link").focus();
  await page.keyboard.press("Tab");
  await expect(share).toBeFocused();
  await expect(share).toHaveCSS("outline-style", "solid");
});
