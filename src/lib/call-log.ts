/**
 * Datos de las llamadas para quien las hace. Nunca salen de su navegador.
 * - localStorage: historial (salas recientes y totales).
 * - sessionStorage: resumen de la última llamada, hasta cerrar la pestaña.
 */
import { useMemo, useSyncExternalStore } from "react";

const PREFIX = "voz-amigos:";
const HISTORY_KEY = `${PREFIX}historial`;
const LAST_CALL_KEY = `${PREFIX}ultima-llamada`;
const MAX_ROOMS = 5;
const MAX_FRIENDS = 50;

export interface Speaker {
  nick: string;
  self: boolean;
  /** Segundos conectado con nosotros. */
  together: number;
  /** Segundos hablando. */
  talking: number;
}

export interface CallSummary {
  roomId: string;
  endedAt: number;
  /** Segundos con al menos otra persona conectada. */
  seconds: number;
  speakers: Speaker[];
}

export interface History {
  calls: number;
  seconds: number;
  /** De más a menos tiempo juntos. */
  friends: { nick: string; seconds: number }[];
  /** De más a menos reciente. */
  rooms: { id: string; endedAt: number; nicks: string[] }[];
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// El navegador puede tener bloqueado el almacenamiento: entonces no se guarda nada.
const local = () => localStorage;
const session = () => sessionStorage;

function read(storage: () => Storage, key: string) {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: unknown) {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {}
}

function parse<T>(raw: string | null): T | null {
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function useStored<T>(storage: () => Storage, key: string) {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(storage, key),
    () => null,
  );
  return useMemo(() => parse<T>(raw), [raw]);
}

export const useHistory = () => useStored<History>(local, HISTORY_KEY);
export const useLastCall = () => useStored<CallSummary>(session, LAST_CALL_KEY);

export function saveCall(call: CallSummary) {
  const old = parse<History>(read(local, HISTORY_KEY));
  const others = call.speakers.filter((speaker) => !speaker.self);

  const friends = new Map(old?.friends.map(({ nick, seconds }) => [nick, seconds]));
  for (const { nick, together } of others)
    friends.set(nick, (friends.get(nick) ?? 0) + together);

  write(session, LAST_CALL_KEY, call);
  write(local, HISTORY_KEY, {
    calls: (old?.calls ?? 0) + 1,
    seconds: (old?.seconds ?? 0) + call.seconds,
    friends: [...friends]
      .map(([nick, seconds]) => ({ nick, seconds }))
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, MAX_FRIENDS),
    rooms: [
      { id: call.roomId, endedAt: call.endedAt, nicks: others.map(({ nick }) => nick) },
      ...(old?.rooms ?? []).filter(({ id }) => id !== call.roomId),
    ].slice(0, MAX_ROOMS),
  } satisfies History);
  listeners.forEach((listener) => listener());
}

/** Borra todo lo que la app guarda, también el apodo. */
export function clearData() {
  for (const storage of [local, session]) {
    try {
      for (const key of Object.keys(storage()))
        if (key.startsWith(PREFIX)) storage().removeItem(key);
    } catch {}
  }
  listeners.forEach((listener) => listener());
}

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
