export const MAX_TEXT = 1000;
const MAX_MESSAGES = 300;
/** Pasado este tiempo sin confirmación, se avisa de que puede no haber llegado. */
const CONFIRM_MS = 8_000;

interface Recipient {
  peerId: string;
  nick: string;
  state: "sending" | "delivered" | "missed";
}

export interface ChatMessage {
  id: string;
  mine: boolean;
  /** Quien lo escribe. */
  nick: string;
  text: string;
  isPrivate: boolean;
  /** Solo en los míos: a quién va y si le ha llegado. */
  recipients: Recipient[];
}

/** Lo que viaja entre navegadores. */
type Packet =
  | { type: "message"; id: string; text: string; isPrivate: boolean }
  | { type: "received"; id: string };

interface Host {
  nick: string;
  /** Participantes que hay ahora en la sala. */
  people(): { id: string; nick: string }[];
  changed(): void;
}

/** Lo que llega lo escribe otro navegador: se descarta si no es lo esperado. */
function readPacket(data: unknown): Packet | undefined {
  if (typeof data !== "string") return;
  let packet;
  try {
    packet = JSON.parse(data);
  } catch {
    return;
  }
  if (typeof packet?.id !== "string" || packet.id.length > 64) return;
  if (packet.type === "received") return { type: "received", id: packet.id };
  if (packet.type !== "message" || typeof packet.text !== "string") return;
  const text = packet.text.slice(0, MAX_TEXT).trim();
  if (!text) return;
  // Ante la duda, privado: así nadie lo comenta como si lo hubiera leído toda la sala.
  return { type: "message", id: packet.id, text, isPrivate: packet.isPrivate !== false };
}

/**
 * Chat de texto, directo entre navegadores por la conexión de voz de cada participante.
 * Quien recibe un mensaje lo confirma: así se sabe si alguien se lo ha perdido.
 */
export class Chat {
  private messages: ChatMessage[] = [];
  private readonly channels = new Map<string, RTCDataChannel>();

  constructor(private readonly host: Host) {}

  getView = () => this.messages;

  /** Sin destinatario, va a toda la sala. */
  send(text: string, to?: string) {
    const clean = text.trim().slice(0, MAX_TEXT);
    if (!clean) return;
    const people = this.host.people().filter(({ id }) => to === undefined || id === to);
    const message: ChatMessage = {
      id: crypto.randomUUID(),
      mine: true,
      nick: this.host.nick,
      text: clean,
      isPrivate: to !== undefined,
      recipients: people.map(({ id, nick }) => ({ peerId: id, nick, state: "sending" })),
    };
    this.add(message);
    for (const { id } of people) this.deliver(message, id);
    setTimeout(() => {
      for (const { id } of people) this.settle(id, "missed", message.id);
    }, CONFIRM_MS);
  }

  /** Hay que llamarlo en los dos lados antes de negociar: el canal no se anuncia. */
  connect(peerId: string, pc: RTCPeerConnection) {
    const channel = pc.createDataChannel("chat", { negotiated: true, id: 0 });
    this.channels.set(peerId, channel);
    channel.onopen = () => {
      // Lo escrito mientras se conectaba.
      for (const message of this.messages)
        if (message.recipients.some((r) => r.peerId === peerId && r.state === "sending"))
          this.deliver(message, peerId);
    };
    channel.onmessage = ({ data }) => {
      if (this.channels.get(peerId) === channel) this.receive(peerId, data);
    };
  }

  disconnect(peerId: string) {
    if (this.channels.delete(peerId)) this.settle(peerId, "missed");
  }

  private deliver({ id, text, isPrivate }: ChatMessage, peerId: string) {
    this.transmit(peerId, { type: "message", id, text, isPrivate });
  }

  /** Si el canal no está abierto no se envía, y al no confirmarse se avisa. */
  private transmit(peerId: string, packet: Packet) {
    const channel = this.channels.get(peerId);
    if (channel?.readyState !== "open") return;
    try {
      channel.send(JSON.stringify(packet));
    } catch (error) {
      console.error("No se pudo enviar por el chat", error);
    }
  }

  private receive(peerId: string, data: unknown) {
    const packet = readPacket(data);
    const author = this.host.people().find(({ id }) => id === peerId);
    if (!packet || !author) return;
    if (packet.type === "received") return this.settle(peerId, "delivered", packet.id);
    this.add({
      id: crypto.randomUUID(),
      mine: false,
      nick: author.nick,
      text: packet.text,
      isPrivate: packet.isPrivate,
      recipients: [],
    });
    this.transmit(peerId, { type: "received", id: packet.id });
  }

  private add(message: ChatMessage) {
    this.messages = [...this.messages, message].slice(-MAX_MESSAGES);
    this.host.changed();
  }

  /** Anota si los mensajes a alguien le han llegado. Una confirmación tardía también vale. */
  private settle(peerId: string, state: "delivered" | "missed", messageId?: string) {
    const applies = (message: ChatMessage, recipient: Recipient) =>
      recipient.peerId === peerId &&
      (messageId === undefined || message.id === messageId) &&
      (recipient.state === "sending" || (recipient.state === "missed" && state === "delivered"));
    if (!this.messages.some((m) => m.recipients.some((r) => applies(m, r)))) return;
    this.messages = this.messages.map((message) => ({
      ...message,
      recipients: message.recipients.map((r) => (applies(message, r) ? { ...r, state } : r)),
    }));
    this.host.changed();
  }
}
