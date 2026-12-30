"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { hasPassword, knownPassword, openRoom } from "@/lib/room-id";
import { isLocalOnly } from "@/lib/signaling";
import { MAX_PEOPLE, VoiceRoom } from "@/lib/voice-room";
import { Brand } from "./brand";
import { Call } from "./call";
import { LastCall } from "./last-call";

const NICK_KEY = "voz-amigos:apodo";

/** El navegador puede tener bloqueado el almacenamiento: recordar el apodo es opcional. */
function readNick() {
  try {
    return localStorage.getItem(NICK_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveNick(nick: string) {
  try {
    localStorage.setItem(NICK_KEY, nick);
  } catch {}
}

function joinError(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError")
    return "El navegador tiene bloqueado el micro. Permítelo en el candado de la barra de direcciones (en iPhone, también en Ajustes, dentro de tu navegador) y vuelve a entrar.";
  if (name === "NotFoundError")
    return "No se encuentra ningún micro. Conecta uno y vuelve a entrar.";
  if (name === "NotReadableError")
    return "Otro programa está usando el micro. Ciérralo y vuelve a entrar.";
  if (!name && navigator.mediaDevices)
    return "No se pudo entrar en la sala. Recarga la página y vuelve a intentarlo.";
  return "No se pudo abrir el micro. Abre el link en Safari, Chrome o Edge actualizados, no dentro de otra app.";
}

export function Room({ roomId }: { roomId: string }) {
  const [room, setRoom] = useState<VoiceRoom | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<VoiceRoom | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    // Con "atrás", el navegador puede devolver la página congelada con la llamada ya cerrada.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      active.current = null;
      setRoom(null);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      mounted.current = false;
      active.current?.leave();
      active.current = null;
      // Next puede conservar la página oculta al navegar: al volver se pide entrar de nuevo.
      setRoom(null);
    };
  }, []);

  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const nick = String(data.get("nick")).trim();
    if (!nick) return;
    saveNick(nick);
    setJoining(true);
    setError("");
    try {
      const channel = await openRoom(roomId, String(data.get("password") ?? ""));
      if (!mounted.current) return;
      if (!channel) return setError("La contraseña no es correcta. Revísala y vuelve a intentarlo.");
      const joined = await VoiceRoom.join(roomId, channel, nick, () => {
        active.current = null;
        setRoom(null);
        setError(`La sala está llena: el máximo es de ${MAX_PEOPLE} personas.`);
      });
      if (!mounted.current) return joined.leave();
      active.current = joined;
      setRoom(joined);
    } catch (cause) {
      setError(joinError(cause));
    } finally {
      setJoining(false);
    }
  }

  function leave() {
    room?.leave();
    active.current = null;
    setRoom(null);
  }

  return (
    <>
      {isLocalOnly && (
        <p className="bg-felt-deep px-6 py-3 text-sm text-chalk-dim">
          Modo local: solo se conectan pestañas de este navegador. Configura
          Supabase para hablar con tus amigos.
        </p>
      )}
      {room ? (
        <Call room={room} locked={hasPassword(roomId)} onLeave={leave} />
      ) : (
        <main className="mx-auto flex min-h-svh max-w-xl flex-col px-6 pt-6 pb-16">
          <Brand />
          <h1 className="brand mt-auto pt-10 text-[1.75rem] sm:text-5xl">Entra en la sala</h1>
          <form onSubmit={join} className="mt-8 flex flex-col gap-3">
            <label htmlFor="nick" className="font-semibold">
              Tu apodo
            </label>
            <input
              id="nick"
              name="nick"
              required
              maxLength={24}
              autoComplete="nickname"
              ref={(input) => {
                if (input && !input.value) input.value = readNick();
              }}
              className="rounded-lg border-2 border-chalk-dim bg-felt-deep px-4 py-3 text-xl"
            />
            {hasPassword(roomId) && (
              <>
                <label htmlFor="password" className="mt-2 font-semibold">
                  Contraseña de la sala
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  autoComplete="off"
                  defaultValue={knownPassword(roomId)}
                  className="rounded-lg border-2 border-chalk-dim bg-felt-deep px-4 py-3 text-xl"
                />
              </>
            )}
            <button
              disabled={joining}
              className="mt-3 rounded-full bg-lamp px-8 py-4 text-lg font-semibold text-felt-deep hover:bg-chalk disabled:opacity-60"
            >
              {joining ? "Entrando…" : "Entrar"}
            </button>
            <p role="alert" className="min-h-12 text-coral">
              {error}
            </p>
          </form>
          <LastCall roomId={roomId} />
          <div className="mb-auto" />
        </main>
      )}
    </>
  );
}
