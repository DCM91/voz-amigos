import { ICE_SERVERS } from "./ice";
import type { SignalBody, SignalMessage } from "./signaling";

const RETRY_AFTER_MS = 12_000;
// Al conectar, el navegador tantea la red: hasta entonces no se avisa de falta de caudal.
const SETTLE_MS = 10_000;

export const QUALITIES = {
  high: { label: "1080p, hasta 60 fps", width: 1920, height: 1080, fps: 60, kbps: 12_000, startKbps: 4_000 },
  low: { label: "720p, hasta 30 fps", width: 1280, height: 720, fps: 30, kbps: 3_000, startKbps: 1_500 },
} as const;

export type Quality = keyof typeof QUALITIES;

export interface ScreenView {
  sharing: boolean;
  quality: Quality;
  viewers: number;
  /** Lo que impide enviar toda la calidad elegida. */
  limit?: "cpu" | "bandwidth";
  /** De quién se está viendo la pantalla. */
  watching?: string;
  stream?: MediaStream;
  /** Lo que llega de verdad. */
  received?: { height: number; fps: number };
}

interface Link {
  peerId: string;
  session: string;
  pc?: RTCPeerConnection;
  pending: RTCIceCandidateInit[];
  connectedAt?: number;
}

interface Watching extends Link {
  stream?: MediaStream;
  received?: ScreenView["received"];
  retry?: ReturnType<typeof setTimeout>;
}

interface Host {
  send(body: SignalBody, to: string): void;
  changed(): void;
  /** Ha empezado o terminado de compartir: hay que contarlo a la sala. */
  announce(): void;
}

/** Los móviles no dejan que una web capture la pantalla. */
export function canShareScreen() {
  return typeof navigator.mediaDevices?.getDisplayMedia === "function";
}

function videoConstraints(quality: Quality): MediaTrackConstraints {
  const { width, height, fps } = QUALITIES[quality];
  return {
    width: { ideal: width, max: width },
    height: { ideal: height, max: height },
    frameRate: { ideal: fps, max: fps },
  };
}

async function isHardwareEncoded({ mimeType, sdpFmtpLine }: RTCRtpCodec, quality: Quality) {
  const { width, height, fps, kbps } = QUALITIES[quality];
  try {
    const { powerEfficient } = await navigator.mediaCapabilities.encodingInfo({
      type: "webrtc",
      video: {
        contentType: `${mimeType};${sdpFmtpLine}`,
        width,
        height,
        framerate: fps,
        bitrate: kbps * 1000,
      },
    });
    return powerEfficient;
  } catch {
    return false;
  }
}

/**
 * Si la gráfica comprime H.264, va primero: con otro formato trabaja el procesador y el juego
 * lo nota. Si no, se deja el orden del navegador: hay Firefox que aceptan H.264 y no envían nada.
 */
async function preferHardwareCodec(transceiver: RTCRtpTransceiver, quality: Quality) {
  const codecs = RTCRtpSender.getCapabilities("video")?.codecs ?? [];
  const checked = await Promise.all(
    codecs.map(
      async (codec) => codec.mimeType === "video/H264" && (await isHardwareEncoded(codec, quality)),
    ),
  );
  if (!checked.includes(true) || transceiver.currentDirection === "stopped") return;
  transceiver.setCodecPreferences([
    ...codecs.filter((_, index) => checked[index]),
    ...codecs.filter((_, index) => !checked[index]),
  ]);
}

/** Chrome empieza con muy poco caudal y tarda en subirlo; así se ve nítido desde el principio. */
function withStartBitrate(sdp: string, kbps: number) {
  return sdp.replace(
    /^a=fmtp:\d+ (?!apt=).*$/gm,
    (line) => `${line};x-google-start-bitrate=${kbps}`,
  );
}

/**
 * Pantalla compartida, en conexiones aparte de las de voz: si el vídeo falla, se sigue hablando.
 * Quien mira lo pide con "watch" y elige la sesión; quien comparte responde con la oferta.
 */
export class ScreenShare {
  private track?: MediaStreamTrack;
  private quality: Quality = "high";
  private limit: ScreenView["limit"];
  private readonly viewers = new Map<string, Link>();
  private watching?: Watching;
  private starting = false;
  private closed = false;

  constructor(private readonly host: Host) {}

  get sharing() {
    return this.track !== undefined;
  }

  getView(): ScreenView {
    return {
      sharing: this.sharing,
      quality: this.quality,
      viewers: [...this.viewers.values()].filter((link) => link.connectedAt).length,
      limit: this.limit,
      watching: this.watching?.peerId,
      stream: this.watching?.stream,
      received: this.watching?.received,
    };
  }

  // --- Compartir ---

  async start() {
    if (this.sharing || this.starting) return;
    this.starting = true;
    try {
      const options: DisplayMediaStreamOptions & { selfBrowserSurface: string } = {
        video: videoConstraints(this.quality),
        audio: false,
        selfBrowserSurface: "exclude", // evita el efecto de espejos infinitos
      };
      const stream = await navigator.mediaDevices.getDisplayMedia(options);
      const [track] = stream.getVideoTracks();
      if (this.closed) return track.stop();
      track.contentHint = "motion";
      track.onended = () => this.stop();
      this.track = track;
    } finally {
      this.starting = false;
    }
    this.host.announce();
  }

  stop() {
    if (!this.track) return;
    this.track.onended = null;
    this.track.stop();
    this.track = undefined;
    this.limit = undefined;
    for (const id of [...this.viewers.keys()]) this.dropViewer(id);
    if (!this.closed) this.host.announce();
  }

  async setQuality(quality: Quality) {
    this.quality = quality;
    this.limit = undefined;
    this.host.changed();
    await this.track?.applyConstraints(videoConstraints(quality)).catch(() => {});
    await Promise.all([...this.viewers.values()].map((link) => this.applyQuality(link)));
  }

  private async sendTo(peerId: string, session: string) {
    this.dropViewer(peerId);
    if (!this.track) return;
    const link: Link = { peerId, session, pending: [] };
    this.viewers.set(peerId, link);
    const pc = this.connect(link, () => this.dropViewer(peerId));
    const { kbps, fps } = QUALITIES[this.quality];
    const transceiver = pc.addTransceiver(this.track, {
      direction: "sendonly",
      sendEncodings: [{ maxBitrate: kbps * 1000, maxFramerate: fps }],
    });
    await preferHardwareCodec(transceiver, this.quality);
    if (link.pc !== pc) return;
    await pc.setLocalDescription(await pc.createOffer());
    if (link.pc !== pc) return;
    this.host.send({ type: "screen-offer", session, sdp: pc.localDescription!.sdp }, peerId);
  }

  private async acceptAnswer(link: Link, sdp: string) {
    await this.setRemote(link, "answer", withStartBitrate(sdp, QUALITIES[this.quality].startKbps));
    await this.applyQuality(link);
  }

  private async applyQuality({ pc }: Link) {
    const sender = pc?.getSenders()[0];
    const parameters = sender?.getParameters();
    if (!sender || !parameters?.encodings?.length) return;
    const { kbps, fps } = QUALITIES[this.quality];
    parameters.encodings[0].maxBitrate = kbps * 1000;
    parameters.encodings[0].maxFramerate = fps;
    // Sin esto, Chrome baja la resolución en cuanto duda de la red y luego tarda en subirla.
    parameters.degradationPreference = "maintain-resolution";
    await sender.setParameters(parameters).catch(() => {});
  }

  private dropViewer(id: string) {
    const link = this.viewers.get(id);
    if (!link) return;
    this.viewers.delete(id);
    this.disconnect(link);
  }

  // --- Mirar ---

  watch(peerId: string) {
    this.unwatch();
    this.request({ peerId, session: "", pending: [] });
  }

  unwatch() {
    const { watching } = this;
    if (!watching) return;
    this.watching = undefined;
    clearTimeout(watching.retry);
    this.disconnect(watching);
    this.host.send({ type: "unwatch", session: watching.session }, watching.peerId);
    this.host.changed();
  }

  private request(watching: Watching) {
    this.disconnect(watching);
    clearTimeout(watching.retry);
    watching.session = crypto.randomUUID();
    watching.stream = undefined;
    watching.received = undefined;
    watching.retry = setTimeout(() => this.request(watching), RETRY_AFTER_MS);
    this.watching = watching;
    this.host.send({ type: "watch", session: watching.session }, watching.peerId);
    this.host.changed();
  }

  private async acceptOffer(watching: Watching, sdp: string) {
    const { session } = watching;
    const pc = this.connect(watching, () => this.request(watching));
    pc.ontrack = ({ track }) => {
      if (watching.pc !== pc) return;
      watching.stream = new MediaStream([track]);
      this.host.changed();
    };
    await this.setRemote(watching, "offer", sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    if (watching.pc !== pc) return;
    this.host.send(
      { type: "screen-answer", session, sdp: pc.localDescription!.sdp },
      watching.peerId,
    );
  }

  // --- Lo que llega de la sala ---

  receive(from: string, message: SignalMessage) {
    if (message.type === "watch") return this.run(this.sendTo(from, message.session));
    if (!("session" in message)) return;
    const viewer = this.viewers.get(from);
    const link = [viewer, this.watching].find(
      (link) => link?.peerId === from && link.session === message.session,
    );
    if (!link) return;
    switch (message.type) {
      case "unwatch":
        if (link === viewer) this.dropViewer(from);
        break;
      case "screen-offer":
        if (link === this.watching && !link.pc) this.run(this.acceptOffer(link, message.sdp));
        break;
      case "screen-answer":
        if (link === viewer) this.run(this.acceptAnswer(link, message.sdp));
        break;
      case "screen-candidate":
        if (link.pc?.remoteDescription) this.run(link.pc.addIceCandidate(message.candidate));
        else link.pending.push(message.candidate);
        break;
    }
  }

  /** Alguien ha dejado de compartir o se ha ido. */
  sharerStopped(id: string) {
    if (this.watching?.peerId === id) this.unwatch();
  }

  peerLeft(id: string) {
    this.dropViewer(id);
    this.sharerStopped(id);
  }

  close() {
    this.closed = true;
    this.unwatch();
    this.stop();
  }

  async measure() {
    const { watching } = this;
    if (watching?.pc) {
      const stats = await watching.pc.getStats();
      stats.forEach((entry) => {
        if (entry.type !== "inbound-rtp" || !entry.frameHeight) return;
        watching.received = {
          height: entry.frameHeight,
          fps: Math.round(entry.framesPerSecond ?? 0),
        };
      });
    }

    let limit: ScreenView["limit"];
    for (const { pc, connectedAt } of [...this.viewers.values()]) {
      if (!pc || !connectedAt || Date.now() - connectedAt < SETTLE_MS) continue;
      (await pc.getStats()).forEach((entry) => {
        if (entry.type !== "outbound-rtp") return;
        const reason = entry.qualityLimitationReason;
        if (reason === "cpu" || reason === "bandwidth") limit = reason;
      });
    }
    this.limit = this.sharing ? limit : undefined;
  }

  // --- Conexiones ---

  private connect(link: Link, onFailed: () => void) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    link.pc = pc;
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && link.pc === pc)
        this.host.send(
          { type: "screen-candidate", session: link.session, candidate: candidate.toJSON() },
          link.peerId,
        );
    };
    pc.onconnectionstatechange = () => {
      if (link.pc !== pc) return;
      if (pc.connectionState === "connected") {
        link.connectedAt = Date.now();
        if (link === this.watching) clearTimeout(this.watching.retry);
      } else if (pc.connectionState === "failed") {
        onFailed();
      }
      this.host.changed();
    };
    return pc;
  }

  private async setRemote(link: Link, type: "offer" | "answer", sdp: string) {
    const { pc } = link;
    if (!pc) return;
    await pc.setRemoteDescription({ type, sdp });
    if (link.pc !== pc) return;
    const pending = link.pending.splice(0);
    await Promise.all(pending.map((candidate) => pc.addIceCandidate(candidate)));
  }

  private disconnect(link: Link) {
    link.pc?.close();
    link.pc = undefined;
    link.pending = [];
    link.connectedAt = undefined;
  }

  /** Si algo falla, quien mira lo vuelve a pedir pasados unos segundos. */
  private run(task: Promise<unknown>) {
    task.catch((error) => {
      if (!this.closed) console.error("No se pudo compartir la pantalla", error);
    });
  }
}
