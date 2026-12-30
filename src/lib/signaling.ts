import { createClient } from "@supabase/supabase-js";

/** Lo que viaja por el canal de señalización. La voz y la pantalla nunca pasan por aquí. */
export type SignalBody =
  | { type: "hello" } // "estoy aquí": al entrar, periódicamente y al cambiar de estado
  | { type: "bye" }
  | { type: "full" } // no cabe nadie más: quien lo recibe se va
  | { type: "call-me" } // pide a quien inicia la conexión que envíe una oferta nueva
  | { type: "offer"; session: string; sdp: string }
  | { type: "answer"; session: string; sdp: string }
  | { type: "candidate"; session: string; candidate: RTCIceCandidateInit }
  // Pantalla compartida: la pide quien mira.
  | { type: "watch"; session: string }
  | { type: "unwatch"; session: string }
  | { type: "screen-offer"; session: string; sdp: string }
  | { type: "screen-answer"; session: string; sdp: string }
  | { type: "screen-candidate"; session: string; candidate: RTCIceCandidateInit };

export type SignalMessage = SignalBody & {
  from: string;
  to?: string; // sin destinatario = para toda la sala
  nick: string;
  muted: boolean;
  sharing: boolean;
};

export interface Signaling {
  send(message: SignalMessage): void;
  close(): void;
}

interface Handlers {
  onMessage(message: SignalMessage): void;
  onOnline(online: boolean): void;
  /** El servidor ha perdido la conexión de alguien, aunque no se haya despedido. */
  onGone(id: string): void;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Sin Supabase configurado, la sala solo conecta pestañas del mismo navegador. */
export const isLocalOnly = !url || !key;

export function openSignaling(
  channelId: string,
  selfId: string,
  handlers: Handlers,
): Signaling {
  return url && key
    ? openSupabase(url, key, channelId, selfId, handlers)
    : openLocal(channelId, handlers);
}

function openLocal(channelId: string, { onMessage, onOnline }: Handlers): Signaling {
  const channel = new BroadcastChannel(`sala:${channelId}`);
  channel.onmessage = (event: MessageEvent<SignalMessage>) => onMessage(event.data);
  queueMicrotask(() => onOnline(true));
  return {
    send: (message) => channel.postMessage(message),
    close: () => channel.close(),
  };
}

function openSupabase(
  supabaseUrl: string,
  supabaseKey: string,
  channelId: string,
  selfId: string,
  { onMessage, onOnline, onGone }: Handlers,
): Signaling {
  // Un cliente por entrada: así se puede volver a entrar mientras se cierra la anterior.
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      storageKey: `voz-amigos:${selfId}`,
    },
  });
  const channel = supabase.channel(`sala:${channelId}`, {
    config: { broadcast: { self: false }, presence: { key: selfId } },
  });
  let online = false;
  let closed = false;
  channel
    .on("broadcast", { event: "signal" }, ({ payload }) =>
      onMessage(payload as SignalMessage),
    )
    .on("presence", { event: "leave" }, ({ key }) => onGone(key))
    .subscribe((status) => {
      if (closed) return;
      online = status === "SUBSCRIBED";
      if (online) void channel.track({});
      onOnline(online);
    });

  return {
    send(message) {
      // Si no hay conexión se descarta: al volver se envía un "hello" y se rehace todo.
      if (!online) return;
      void channel.send({ type: "broadcast", event: "signal", payload: message });
    },
    close() {
      closed = true;
      online = false;
      // Margen para que el "bye" salga antes de cerrar el canal.
      setTimeout(() => void supabase.removeChannel(channel), 250);
    },
  };
}
