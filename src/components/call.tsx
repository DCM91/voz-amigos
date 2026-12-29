"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PeerView, VoiceRoom } from "@/lib/voice-room";

export function Call({ room, onLeave }: { room: VoiceRoom; onLeave: () => void }) {
  const view = useSyncExternalStore(room.subscribe, room.getView, room.getView);
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("Copia el link de la sala:", location.href);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6 pt-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-lg text-chalk-dim">
          {view.peers.length === 0
            ? "Estás solo en la sala"
            : `${view.peers.length + 1} en la sala`}
        </h1>
        <button
          type="button"
          onClick={copyLink}
          className="rounded-full bg-lamp px-5 py-2.5 font-semibold text-felt-deep hover:bg-chalk"
        >
          <span aria-live="polite">{copied ? "Link copiado" : "Copiar link"}</span>
        </button>
      </header>

      <div role="status">
        {!view.online && (
          <p className="mt-4 text-coral">
            Sin conexión con la sala. Reintentando; las llamadas ya abiertas siguen.
          </p>
        )}
        {view.blocked && (
          <p className="mt-4 text-coral">
            Tu navegador bloquea las llamadas directas y no podrás hablar. Entra con
            Chrome o Edge, o revisa el ajuste de WebRTC, la VPN y las extensiones de
            privacidad.
          </p>
        )}
        {view.micLost && (
          <p className="mt-4 text-coral">
            Se ha desconectado tu micro. Elige otro abajo.
          </p>
        )}
      </div>

      <ul className="flex flex-1 flex-col justify-center py-10">
        <li className="py-4">
          <VoiceName room={room} id={view.selfId} nick={view.nick} />
          <p className="mt-1 text-chalk-dim">
            {view.muted ? "Tú, con el micro silenciado" : "Tú"}
          </p>
        </li>
        {view.peers.map((peer) => (
          <PeerLane key={peer.id} room={room} peer={peer} />
        ))}
        {view.peers.length === 0 && (
          <li className="py-4 text-lg text-chalk-dim">
            Copia el link y pásaselo a tu grupo. Aparecerán aquí al entrar.
          </li>
        )}
      </ul>

      <footer className="sticky bottom-0 -mx-6 flex flex-wrap items-center gap-3 bg-felt px-6 py-5">
        <ToggleButton
          pressed={view.muted}
          onClick={() => room.setMuted(!view.muted)}
          label="Silenciar micro"
          pressedLabel="Activar micro"
        />
        <ToggleButton
          pressed={view.deafened}
          onClick={() => room.setDeafened(!view.deafened)}
          label="Dejar de oír"
          pressedLabel="Volver a oír"
        />
        <MicPicker room={room} micId={view.micId} />
        <button
          type="button"
          onClick={onLeave}
          className="rounded-full bg-coral px-6 py-3 font-semibold text-felt-deep hover:bg-chalk sm:ml-auto"
        >
          Salir
        </button>
      </footer>
    </main>
  );
}

function VoiceName({ room, id, nick }: { room: VoiceRoom; id: string; nick: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => room.bindLevel(id, ref.current!), [room, id]);
  return (
    <h2 ref={ref} className="voice-name truncate text-4xl leading-tight sm:text-6xl">
      {nick}
    </h2>
  );
}

function peerNote(peer: PeerView) {
  if (peer.status === "failed") return "No se pudo conectar. Reintentando…";
  if (peer.status === "connecting") return "Conectando…";
  const state = peer.silenced
    ? "Silenciado solo para ti"
    : peer.muted
      ? "Micro silenciado"
      : "Conectado";
  return peer.ping === undefined ? state : `${state}, ${peer.ping} ms`;
}

/** iOS no deja que una web cambie el volumen: allí solo se puede silenciar. */
function canSetVolume() {
  const audio = new Audio();
  audio.volume = 0.5;
  return audio.volume === 0.5;
}

function PeerLane({ room, peer }: { room: VoiceRoom; peer: PeerView }) {
  const [adjustable] = useState(canSetVolume);
  return (
    <li className="grid items-center gap-x-8 gap-y-2 py-4 sm:grid-cols-[1fr_9rem_12rem]">
      <div className="min-w-0">
        <VoiceName room={room} id={peer.id} nick={peer.nick} />
        <p className={`mt-1 ${peer.status === "failed" ? "text-coral" : "text-chalk-dim"}`}>
          {peerNote(peer)}
        </p>
      </div>
      <ToggleButton
        pressed={peer.silenced}
        onClick={() => room.setSilenced(peer.id, !peer.silenced)}
        label="Silenciar"
        pressedLabel="Volver a oír"
        target={peer.nick}
        compact
      />
      {adjustable && (
        <label className="flex flex-col gap-1 text-sm text-chalk-dim">
          Volumen {Math.round(peer.volume * 100)}%
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={peer.volume}
            aria-label={`Volumen de ${peer.nick}`}
            onChange={(event) => room.setVolume(peer.id, event.target.valueAsNumber)}
          />
        </label>
      )}
    </li>
  );
}

function ToggleButton(props: {
  pressed: boolean;
  onClick: () => void;
  label: string;
  pressedLabel: string;
  /** A quién afecta, para lectores de pantalla. */
  target?: string;
  compact?: boolean;
}) {
  const text = props.pressed ? props.pressedLabel : props.label;
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={props.target && `${text} a ${props.target}`}
      className={`rounded-full font-semibold ${
        props.compact ? "justify-self-start px-4 py-2 text-sm" : "px-6 py-3"
      } ${
        props.pressed
          ? "bg-chalk text-felt-deep"
          : "bg-felt-raised hover:bg-felt-deep"
      }`}
    >
      {text}
    </button>
  );
}

function MicPicker({ room, micId }: { room: VoiceRoom; micId: string }) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const refresh = async () => {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setMics(devices.filter((device) => device.kind === "audioinput"));
    };
    void refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, []);

  async function change(deviceId: string) {
    setFailed(false);
    try {
      await room.setMic(deviceId);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <select
        aria-label="Micro"
        value={micId}
        onChange={(event) => void change(event.target.value)}
        className="max-w-56 rounded-full bg-felt-raised px-5 py-3.5 text-sm"
      >
        {mics.map((mic) => (
          <option key={mic.deviceId} value={mic.deviceId}>
            {mic.label || "Micro"}
          </option>
        ))}
      </select>
      {failed && (
        <p role="alert" className="text-sm text-coral">
          No se pudo abrir ese micro. Elige otro.
        </p>
      )}
    </>
  );
}
