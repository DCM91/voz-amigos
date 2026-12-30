import { saveCall, type Speaker } from "./call-log";
import { Chat, type ChatMessage } from "./chat";
import { ICE_SERVERS } from "./ice";
import {
  openNoiseFilter,
  readCleanNoise,
  saveCleanNoise,
  type NoiseFilter,
} from "./noise-filter";
import { ScreenShare, type ScreenView } from "./screen-share";
import {
  openSignaling,
  type SignalBody,
  type Signaling,
  type SignalMessage,
} from "./signaling";

const HEARTBEAT_MS = 20_000;
const RETRY_AFTER_MS = 15_000;
// Los navegadores pueden frenar los temporizadores en segundo plano a uno por minuto.
const GONE_AFTER_MS = 100_000;
const LEVEL_MS = 80;
const SPEAKING_LEVEL = 0.2;
// Si el PC se suspende, ese rato no cuenta como llamada.
const MAX_TICK_S = 5;
const STATS_MS = 3_000;
// WebRTC usa 20 ms por paquete. Con 10 la voz llega unos 13 ms antes.
const PACKET_MS = 10;
const VOICE_BITRATE = 64_000;

/** En malla cada uno envía su voz a todos: con más gente se satura la subida. */
export const MAX_PEOPLE = 8;

export type PeerStatus = "connecting" | "connected" | "failed";

export interface PeerView {
  id: string;
  nick: string;
  muted: boolean;
  /** Está compartiendo su pantalla. */
  sharing: boolean;
  volume: number;
  /** Silenciado solo para mí: los demás le siguen oyendo. */
  silenced: boolean;
  status: PeerStatus;
  /** Ida y vuelta por la red, en ms. */
  ping?: number;
}

export interface RoomView {
  selfId: string;
  nick: string;
  muted: boolean;
  deafened: boolean;
  online: boolean;
  micLost: boolean;
  /** El navegador no deja sonar las voces hasta que se toque la página. */
  soundBlocked: boolean;
  /** El navegador no permite conexiones directas. */
  blocked: boolean;
  micId: string;
  /** Quitar el ruido de fondo de mi micro. */
  cleanNoise: boolean;
  /** Se ha pedido quitar el ruido, pero este navegador no puede. */
  noiseFailed: boolean;
  screen: ScreenView;
  chat: ChatMessage[];
  peers: PeerView[];
}

interface Peer extends PeerView {
  audio: HTMLAudioElement;
  lastSeen: number;
  attemptAt: number;
  /** Ha perdido la señalización: si también cae la voz, se ha ido. */
  gone: boolean;
  session?: string;
  pc?: RTCPeerConnection;
  meter?: Meter;
  /** Candidatos que llegan antes que la descripción remota. */
  pending: RTCIceCandidateInit[];
}

interface Meter {
  read(): number;
  stop(): void;
}

/**
 * Algunos navegadores bloquean las conexiones directas por privacidad (ajuste de WebRTC,
 * VPN o extensiones). Entonces no ofrecen ninguna dirección a la que conectarse.
 */
async function isDirectBlocked() {
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  try {
    pc.createDataChannel("prueba");
    return await new Promise<boolean>((resolve, reject) => {
      pc.onicecandidate = ({ candidate }) => {
        if (candidate?.candidate) resolve(false);
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") resolve(true);
      };
      pc.setLocalDescription().catch(reject);
    });
  } finally {
    pc.close();
  }
}

function micConstraints(deviceId?: string): MediaStreamConstraints {
  return {
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  };
}

/** Pide al otro lado la duración de paquete de la voz. El chat va en otra sección del SDP. */
function withPacketTime(sdp: string) {
  return sdp
    .split(/^(?=m=)/m)
    .map((part) => (part.startsWith("m=audio") ? `${part}a=ptime:${PACKET_MS}\r\n` : part))
    .join("");
}

/**
 * Llamada en malla: una conexión directa con cada participante.
 * En cada pareja, siempre inicia quien tiene el id menor, así nunca se cruzan ofertas.
 * Reconectar es empezar una sesión nueva; los mensajes de sesiones viejas se ignoran.
 */
export class VoiceRoom {
  readonly screen = new ScreenShare({
    send: (body, to) => this.send(body, to),
    changed: () => this.emit(),
    announce: () => {
      this.send({ type: "hello" });
      this.emit();
    },
  });
  readonly chat: Chat;
  private readonly selfId = crypto.randomUUID();
  private readonly peers = new Map<string, Peer>();
  private readonly listeners = new Set<() => void>();
  private readonly levelTargets = new Map<HTMLElement, string>();
  private readonly context = new AudioContext();
  private readonly signaling: Signaling;
  private readonly timers: ReturnType<typeof setInterval>[];
  private selfMeter: Meter;
  private metered?: MediaStreamTrack;
  private muted = false;
  private deafened = false;
  /** Por apodo, para que quien sale y vuelve no cuente dos veces. */
  private readonly speakers = new Map<string, Speaker>();
  private readonly self: Speaker;
  private lastTick = Date.now();
  private mutedBeforeDeafen = false;
  private micRequest = 0;
  private online = false;
  private micLost = false;
  private cleanNoise = readCleanNoise();
  private noiseFailed = false;
  private noiseFilter?: NoiseFilter;
  private noiseRequest = 0;
  private soundBlocked = false;
  private blocked = false;
  private closed = false;
  private view: RoomView;

  static async join(roomId: string, channel: string, nick: string, onFull: () => void): Promise<VoiceRoom> {
    const mic = await navigator.mediaDevices.getUserMedia(micConstraints());
    try {
      return new VoiceRoom(roomId, channel, nick, mic, onFull);
    } catch (error) {
      mic.getTracks().forEach((track) => track.stop());
      throw error;
    }
  }

  private constructor(
    private readonly roomId: string,
    channel: string,
    private readonly nick: string,
    private mic: MediaStream,
    private readonly onFull: () => void,
  ) {
    this.self = { nick, self: true, together: 0, talking: 0 };
    this.chat = new Chat({
      nick,
      people: () => [...this.peers.values()],
      changed: () => this.emit(),
    });
    this.selfMeter = this.createMeter(mic);
    this.watchMic();
    this.view = this.buildView();
    this.signaling = openSignaling(channel, this.selfId, {
      onMessage: (message) => this.receive(message),
      onOnline: (online) => {
        if (this.closed) return;
        this.online = online;
        if (online) this.send({ type: "hello" });
        this.emit();
      },
      onGone: (id) => this.markGone(id),
    });
    this.timers = [
      setInterval(() => this.heartbeat(), HEARTBEAT_MS),
      setInterval(() => this.updateLevels(), LEVEL_MS),
      setInterval(() => void this.measure(), STATS_MS),
      setInterval(this.wakeSound, STATS_MS),
    ];
    document.addEventListener("click", this.wakeSound);
    document.addEventListener("visibilitychange", this.wakeSound);
    window.addEventListener("pagehide", this.leave);
    void this.checkBlocked();
    void this.openFilter();
  }

  // --- Interfaz para React ---

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getView = () => this.view;

  /** El nivel de voz va directo al DOM para no renderizar React 12 veces por segundo. */
  bindLevel(id: string, element: HTMLElement) {
    this.levelTargets.set(element, id);
    return () => void this.levelTargets.delete(element);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (!muted) this.setDeafenedOnly(false);
    this.applyMute();
  }

  /**
   * Dejar de oír a los demás también silencia el micro, para no hablar sin enterarse.
   * Al volver a oír, el micro queda como estaba.
   */
  setDeafened(deafened: boolean) {
    if (deafened) this.mutedBeforeDeafen = this.muted;
    this.setDeafenedOnly(deafened);
    this.muted = deafened || this.mutedBeforeDeafen;
    this.applyMute();
  }

  setVolume(id: string, volume: number) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.volume = volume;
    peer.audio.volume = volume;
    // Mover el volumen de alguien silenciado es querer oírle.
    peer.silenced = false;
    this.applyOutput(peer);
    this.emit();
  }

  setSilenced(id: string, silenced: boolean) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.silenced = silenced;
    this.applyOutput(peer);
    this.emit();
  }

  async setMic(deviceId: string) {
    const request = ++this.micRequest;
    const mic = await navigator.mediaDevices.getUserMedia(micConstraints(deviceId));
    // Si mientras se abría se ha elegido otro, vale el último.
    if (this.closed || request !== this.micRequest)
      return mic.getTracks().forEach((track) => track.stop());
    this.releaseMic();
    this.mic = mic;
    this.micLost = false;
    this.selfMeter = this.createMeter(mic);
    this.watchMic();
    mic.getAudioTracks()[0].enabled = !this.muted;
    void this.openFilter();
  }

  setCleanNoise(clean: boolean) {
    this.cleanNoise = clean;
    saveCleanNoise(clean);
    void this.openFilter();
  }

  leave = () => {
    if (this.closed) return;
    this.screen.close();
    this.send({ type: "bye" });
    this.closed = true;
    this.timers.forEach(clearInterval);
    window.removeEventListener("pagehide", this.leave);
    document.removeEventListener("click", this.wakeSound);
    document.removeEventListener("visibilitychange", this.wakeSound);
    for (const id of [...this.peers.keys()]) this.removePeer(id);
    this.releaseMic();
    this.signaling.close();
    void this.context.close();
    this.saveSummary();
  };

  // --- Señalización ---

  private send(body: SignalBody, to?: string) {
    this.signaling.send({
      ...body,
      to,
      from: this.selfId,
      nick: this.nick,
      muted: this.muted,
      sharing: this.screen.sharing,
    });
  }

  private receive(message: SignalMessage) {
    const { from } = message;
    if (this.closed || from === this.selfId) return;
    if (message.to && message.to !== this.selfId) return;
    if (message.type === "bye") {
      this.removePeer(from);
      this.emit();
      return;
    }

    if (message.type === "full") {
      this.leave();
      this.onFull();
      return;
    }

    const known = this.peers.get(from);
    if (!known && this.peers.size >= MAX_PEOPLE - 1) {
      this.send({ type: "full" }, from);
      return;
    }
    const peer = known ?? this.addPeer(from);
    peer.nick = String(message.nick).slice(0, 24);
    peer.muted = Boolean(message.muted);
    peer.sharing = Boolean(message.sharing);
    if (!peer.sharing) this.screen.sharerStopped(from);
    peer.lastSeen = Date.now();
    peer.gone = false;

    switch (message.type) {
      case "hello":
        if (!known) this.startCall(peer);
        break;
      case "call-me":
        if (this.isInitiator(peer)) this.startCall(peer);
        break;
      case "offer":
        this.run(peer, this.acceptOffer(peer, message.session, message.sdp));
        break;
      case "answer":
        if (message.session === peer.session)
          this.run(peer, this.acceptDescription(peer, "answer", message.sdp));
        break;
      case "candidate":
        if (message.session !== peer.session) break;
        if (peer.pc?.remoteDescription)
          this.run(peer, peer.pc.addIceCandidate(message.candidate));
        else peer.pending.push(message.candidate);
        break;
      default:
        this.screen.receive(from, message);
    }
    this.emit();
  }

  private markGone(id: string) {
    const peer = this.peers.get(id);
    if (this.closed || !peer) return;
    peer.gone = true;
    if (peer.status !== "connected") this.removePeer(id);
    this.emit();
  }

  private heartbeat() {
    this.send({ type: "hello" });
    const now = Date.now();
    for (const peer of [...this.peers.values()]) {
      if (peer.status === "connected") continue;
      if (now - peer.lastSeen > GONE_AFTER_MS) this.removePeer(peer.id);
      else if (now - peer.attemptAt > RETRY_AFTER_MS) this.startCall(peer);
    }
    this.emit();
  }

  // --- Conexiones ---

  private async checkBlocked() {
    this.blocked = await isDirectBlocked().catch(() => false);
    this.emit();
  }

  private isInitiator(peer: Peer) {
    return this.selfId < peer.id;
  }

  private addPeer(id: string): Peer {
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.deafened;
    const peer: Peer = {
      id,
      nick: "",
      muted: false,
      sharing: false,
      volume: 1,
      silenced: false,
      status: "connecting",
      audio,
      lastSeen: Date.now(),
      attemptAt: 0,
      gone: false,
      pending: [],
    };
    this.peers.set(id, peer);
    return peer;
  }

  private startCall(peer: Peer) {
    peer.attemptAt = Date.now();
    if (this.isInitiator(peer)) this.run(peer, this.makeOffer(peer));
    else this.send({ type: "call-me" }, peer.id);
  }

  private async makeOffer(peer: Peer) {
    const session = crypto.randomUUID();
    const pc = this.openConnection(peer, session);
    await pc.setLocalDescription(await pc.createOffer());
    if (peer.session !== session) return;
    this.send({ type: "offer", session, sdp: pc.localDescription!.sdp }, peer.id);
  }

  private async acceptOffer(peer: Peer, session: string, sdp: string) {
    peer.attemptAt = Date.now();
    const pc = this.openConnection(peer, session);
    await this.acceptDescription(peer, "offer", sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    if (peer.session !== session) return;
    this.send({ type: "answer", session, sdp: pc.localDescription!.sdp }, peer.id);
  }

  private async acceptDescription(peer: Peer, type: "offer" | "answer", sdp: string) {
    const { pc } = peer;
    if (!pc) return;
    // Cada lado envía con la duración de paquete que le pide la descripción del otro.
    await pc.setRemoteDescription({ type, sdp: withPacketTime(sdp) });
    if (peer.pc !== pc) return;
    const pending = peer.pending.splice(0);
    await Promise.all(pending.map((candidate) => pc.addIceCandidate(candidate)));
  }

  private openConnection(peer: Peer, session: string) {
    this.closeConnection(peer);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    peer.pc = pc;
    peer.session = session;
    peer.status = "connecting";
    peer.ping = undefined;

    const sender = pc.addTrack(this.voiceTrack(), this.mic);
    this.chat.connect(peer.id, pc);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate)
        this.send(
          { type: "candidate", session, candidate: candidate.toJSON() },
          peer.id,
        );
    };
    pc.ontrack = ({ track }) => {
      const stream = new MediaStream([track]);
      peer.audio.srcObject = stream;
      void this.play(peer);
      peer.meter?.stop();
      peer.meter = this.createMeter(stream);
    };
    pc.onconnectionstatechange = () => {
      if (peer.pc !== pc) return;
      if (pc.connectionState === "connected") {
        peer.status = "connected";
        void this.raiseBitrate(sender);
      } else if (peer.gone) {
        this.removePeer(peer.id);
      } else if (pc.connectionState === "failed") {
        // El siguiente latido lo vuelve a intentar.
        peer.status = "failed";
      } else {
        peer.status = "connecting";
      }
      this.emit();
    };
    return pc;
  }

  private async measure() {
    await Promise.all([
      this.screen.measure(),
      ...[...this.peers.values()].map(async (peer) => {
        const { pc } = peer;
        if (!pc || peer.status !== "connected") return;
        const stats = await pc.getStats();
        if (peer.pc !== pc) return;
        stats.forEach((entry) => {
          if (entry.type !== "candidate-pair" || !entry.nominated) return;
          if (entry.currentRoundTripTime === undefined) return;
          peer.ping = Math.max(1, Math.round(entry.currentRoundTripTime * 1000));
        });
      }),
    ]);
    this.emit();
  }

  private async raiseBitrate(sender: RTCRtpSender) {
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) return;
    parameters.encodings[0].maxBitrate = VOICE_BITRATE;
    await sender.setParameters(parameters).catch(() => {});
  }

  /** Un fallo de negociación marca al participante; el latido reintentará. */
  private run(peer: Peer, task: Promise<unknown>) {
    const { session } = peer;
    task.catch((error) => {
      if (this.closed || peer.session !== session) return;
      console.error("No se pudo conectar con un participante", error);
      if (peer.status !== "connected") peer.status = "failed";
      this.emit();
    });
  }

  private closeConnection(peer: Peer) {
    this.chat.disconnect(peer.id);
    peer.pc?.close();
    peer.meter?.stop();
    peer.audio.srcObject = null;
    peer.pc = undefined;
    peer.meter = undefined;
    peer.session = undefined;
    peer.pending = [];
  }

  private removePeer(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.closeConnection(peer);
    this.peers.delete(id);
    this.screen.peerLeft(id);
  }

  // --- Audio ---

  /**
   * El iPhone puede negarse a sonar sin un toque, o parar el sonido al recibir una llamada
   * o cambiar de app. Se reintenta con cada toque, al volver a la página y cada pocos segundos.
   */
  wakeSound = () => {
    if (this.closed) return;
    if (this.context.state !== "running") void this.context.resume().catch(() => {});
    for (const peer of this.peers.values())
      if (peer.audio.srcObject && peer.audio.paused) void this.play(peer);
    this.sendVoice();
  };

  private async play(peer: Peer) {
    let blocked = false;
    try {
      await peer.audio.play();
    } catch (error) {
      // Los demás errores son de cambiar de conexión a medias: no hay nada que tocar.
      blocked = error instanceof DOMException && error.name === "NotAllowedError";
    }
    if (blocked === this.soundBlocked) return;
    this.soundBlocked = blocked;
    this.emit();
  }

  private setDeafenedOnly(deafened: boolean) {
    this.deafened = deafened;
    for (const peer of this.peers.values()) this.applyOutput(peer);
  }

  private applyOutput(peer: Peer) {
    peer.audio.muted = this.deafened || peer.silenced;
  }

  private applyMute() {
    for (const track of this.mic.getAudioTracks()) track.enabled = !this.muted;
    this.send({ type: "hello" });
    this.emit();
  }

  private watchMic() {
    this.mic.getAudioTracks()[0].onended = () => {
      this.micLost = true;
      this.emit();
    };
  }

  /** La voz limpia si el filtro funciona; si no, la del micro. Nunca silencio. */
  private voiceTrack() {
    return this.noiseFilter?.running() ? this.noiseFilter.track : this.mic.getAudioTracks()[0];
  }

  private sendVoice = () => {
    if (this.closed) return;
    const track = this.voiceTrack();
    if (this.metered !== track) {
      // Mi nivel es el de lo que oyen los demás: si el teclado no pasa, mi nombre no se mueve.
      this.selfMeter.stop();
      this.selfMeter = this.createMeter(new MediaStream([track]));
      this.metered = track;
    }
    for (const { pc } of this.peers.values()) {
      const sender = pc?.getSenders()[0];
      // Falla si la conexión se está cerrando: la siguiente ya nace con la voz buena.
      if (sender && sender.track !== track) void sender.replaceTrack(track).catch(() => {});
    }
  };

  /** Pone o quita el filtro. Mientras se prepara, se sigue oyendo la voz del micro. */
  private async openFilter() {
    const request = ++this.noiseRequest;
    this.closeFilter();
    this.noiseFailed = false;
    this.sendVoice();
    this.emit();
    if (!this.cleanNoise) return;
    try {
      const filter = await openNoiseFilter(this.mic, this.sendVoice);
      if (this.closed || request !== this.noiseRequest) return filter.close();
      this.noiseFilter = filter;
      this.sendVoice();
    } catch (error) {
      if (this.closed || request !== this.noiseRequest) return;
      console.error("No se pudo quitar el ruido de fondo", error);
      this.noiseFailed = true;
      this.closeFilter();
      this.sendVoice();
    }
    this.emit();
  }

  private closeFilter() {
    this.noiseFilter?.close();
    this.noiseFilter = undefined;
  }

  private releaseMic() {
    this.closeFilter();
    this.selfMeter.stop();
    for (const track of this.mic.getTracks()) {
      track.onended = null;
      track.stop();
    }
  }

  private createMeter(stream: MediaStream): Meter {
    const source = this.context.createMediaStreamSource(stream);
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    return {
      read() {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const decibels = 10 * Math.log10(sum / samples.length + 1e-10);
        // De -50 dB (silencio) a -15 dB (voz fuerte).
        return Math.min(1, Math.max(0, (decibels + 50) / 35));
      },
      stop: () => source.disconnect(),
    };
  }

  private updateLevels() {
    const levels = new Map([[this.selfId, this.selfMeter.read()]]);
    for (const { id, meter } of this.peers.values()) levels.set(id, meter?.read() ?? 0);
    this.countTime(levels);

    for (const [element, id] of this.levelTargets) {
      const level = levels.get(id) ?? 0;
      element.style.setProperty("--level", level.toFixed(2));
      element.toggleAttribute("data-speaking", level > SPEAKING_LEVEL);
    }
  }

  // --- Resumen de la llamada ---

  private countTime(levels: Map<string, number>) {
    const now = Date.now();
    const seconds = Math.min((now - this.lastTick) / 1000, MAX_TICK_S);
    this.lastTick = now;

    const active = new Map<string, boolean>();
    for (const { id, nick, status } of this.peers.values())
      if (status === "connected")
        active.set(nick, active.get(nick) || levels.get(id)! > SPEAKING_LEVEL);
    if (active.size === 0) return;

    this.self.together += seconds;
    if (levels.get(this.selfId)! > SPEAKING_LEVEL) this.self.talking += seconds;
    for (const [nick, talking] of active) {
      const speaker = this.speakers.get(nick) ?? { nick, self: false, together: 0, talking: 0 };
      speaker.together += seconds;
      if (talking) speaker.talking += seconds;
      this.speakers.set(nick, speaker);
    }
  }

  private saveSummary() {
    if (this.speakers.size === 0) return;
    saveCall({
      roomId: this.roomId,
      endedAt: Date.now(),
      seconds: this.self.together,
      speakers: [this.self, ...this.speakers.values()],
    });
  }

  // --- Estado ---

  private buildView(): RoomView {
    return {
      selfId: this.selfId,
      nick: this.nick,
      muted: this.muted,
      deafened: this.deafened,
      online: this.online,
      micLost: this.micLost,
      soundBlocked: this.soundBlocked && this.peers.size > 0,
      blocked: this.blocked,
      micId: this.mic.getAudioTracks()[0]?.getSettings().deviceId ?? "",
      cleanNoise: this.cleanNoise,
      noiseFailed: this.noiseFailed,
      screen: this.screen.getView(),
      chat: this.chat.getView(),
      peers: [...this.peers.values()].map(
        ({ id, nick, muted, sharing, volume, silenced, status, ping }) => ({
          id,
          nick,
          muted,
          sharing,
          volume,
          silenced,
          status,
          ping,
        }),
      ),
    };
  }

  private emit() {
    if (this.closed) return;
    this.view = this.buildView();
    this.listeners.forEach((listener) => listener());
  }
}
