import { existsSync } from "node:fs";
import {
  chromium,
  expect,
  firefox,
  test,
  type Browser,
  type Page,
} from "@playwright/test";

/** Guarda lo que la página abre, para comprobar la voz y el micro de verdad. */
function spy() {
  const w = window as unknown as Spied;
  w.pcs = [];
  w.audios = [];
  w.mics = [];
  const PeerConnection = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends PeerConnection {
    constructor(config?: RTCConfiguration) {
      super(config);
      w.pcs.push(this);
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
}

interface Spied {
  pcs: RTCPeerConnection[];
  audios: HTMLAudioElement[];
  mics: MediaStreamTrack[];
}

const newRoom = () => `/sala/${crypto.randomUUID().replaceAll("-", "")}`;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Abre o cierra los controles de alguien en el panel. */
const openControls = (page: Page, nick: string) =>
  page.locator("summary", { hasText: nick }).click();

/** Cada participante usa su propio contexto, como si fuera otro ordenador. */
async function newPage(browser: Browser) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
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

const count = (page: Page, people: number) =>
  expect(page.getByRole("heading", { level: 1 })).toHaveText(
    people === 1 ? "Estás solo en la sala" : `${people} en la sala`,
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

test("Chrome y Firefox se oyen", async ({ browser }) => {
  test.skip(!existsSync(firefox.executablePath()), "Falta: npx playwright install firefox");
  const other = await firefox.launch({
    // La configuración general es para Chrome.
    channel: undefined,
    args: [],
    firefoxUserPrefs: {
      "media.navigator.streams.fake": true,
      "media.navigator.permission.disabled": true,
      "media.autoplay.default": 0,
    },
  });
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
  await enter(browser, room, "Marta");
  await expect(dani.getByText(/^Conectado, \d+ ms$/)).toBeVisible();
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
