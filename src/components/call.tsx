"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PeerView, VoiceRoom } from "@/lib/voice-room";
import { ChatButton, ChatPanel, useChatPanel } from "./chat";
import { ScreenNotices, ScreenStage, ShareButton } from "./screen";
import { ShareWhatsApp } from "./share-whatsapp";

export function Call(props: { room: VoiceRoom; locked: boolean; onLeave: () => void }) {
  const { room, locked, onLeave } = props;
  const view = useSyncExternalStore(room.subscribe, room.getView, room.getView);
  const [copied, setCopied] = useState(false);
  const chat = useChatPanel(view.chat);
  const watched = view.peers.find((peer) => peer.id === view.screen.watching);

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
    <main className="flex min-h-dvh flex-col md:grid md:grid-cols-[minmax(0,1fr)_20rem] md:grid-rows-[auto_auto_1fr_auto]">
      <header className="flex flex-wrap items-center justify-between gap-4 px-6 pt-8 md:px-10">
        <h1 className="text-lg text-chalk-dim">
          {view.peers.length === 0
            ? "Estás solo en la sala"
            : `${view.peers.length + 1} en la sala`}
        </h1>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={copyLink}
            className="rounded-full bg-lamp px-5 py-2.5 font-semibold text-felt-deep hover:bg-chalk"
          >
            <span aria-live="polite">{copied ? "Link copiado" : "Copiar link"}</span>
          </button>
          <ShareWhatsApp link={location.href} locked={locked} />
        </div>
      </header>

      <div className="px-6 md:px-10">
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
        <ScreenNotices room={room} view={view} />
      </div>

      {view.peers.length === 0 ? (
        <p className="self-center px-6 py-10 text-lg text-chalk-dim md:px-10">
          {locked
            ? "Pasa a tu grupo el link y la contraseña: el link no la incluye. Aparecerán aquí al entrar."
            : "Copia el link y pásaselo a tu grupo. Aparecerán aquí al entrar."}
        </p>
      ) : watched ? (
        <div className="flex min-w-0 flex-col justify-center gap-5 px-3 pt-6 md:px-10 md:py-6">
          <ScreenStage room={room} screen={view.screen} nick={watched.nick} />
          <div aria-hidden="true" className="hidden flex-wrap gap-x-8 md:flex">
            <VoiceName room={room} id={view.selfId} nick={view.nick} small />
            {view.peers.map((peer) => (
              <VoiceName key={peer.id} room={room} id={peer.id} nick={peer.nick} small />
            ))}
          </div>
        </div>
      ) : (
        // El panel ya da esta información; aquí solo se ve quién habla.
        <div
          aria-hidden="true"
          className="hidden min-w-0 flex-col justify-center gap-6 px-10 py-10 md:flex"
        >
          <VoiceName room={room} id={view.selfId} nick={view.nick} />
          {view.peers.map((peer) => (
            <VoiceName key={peer.id} room={room} id={peer.id} nick={peer.nick} />
          ))}
        </div>
      )}

      <div className="flex-1 md:sticky md:top-0 md:col-start-2 md:row-span-4 md:row-start-1 md:flex md:h-dvh md:flex-col md:bg-felt-deep">
        <aside
          aria-label="Participantes"
          className={`px-3 py-6 md:overflow-y-auto md:py-8 ${chat.open ? "md:max-h-1/3 md:shrink-0" : ""}`}
        >
          <h2 className="px-3 pb-3 font-semibold">Participantes</h2>
          <ul className="flex flex-col gap-1">
            <li className="px-3 py-2">
              <PanelName room={room} id={view.selfId} nick={view.nick} />
              <p className="text-sm text-chalk-dim">
                {view.muted ? "Tú, con el micro silenciado" : "Tú"}
              </p>
            </li>
            {view.peers.map((peer) => (
              <PeerRow key={peer.id} room={room} peer={peer} />
            ))}
          </ul>
        </aside>
        <ChatPanel room={room} view={view} open={chat.open} onClose={chat.close} />
      </div>

      <footer className="sticky bottom-0 flex flex-wrap items-center gap-3 bg-felt px-6 py-5 md:row-start-4 md:px-10">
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
        <ShareButton room={room} sharing={view.screen.sharing} />
        <ChatButton
          open={chat.open}
          unread={chat.unread}
          button={chat.button}
          onClick={chat.toggle}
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

function useLevel<T extends HTMLElement>(room: VoiceRoom, id: string) {
  const ref = useRef<T>(null);
  useEffect(() => room.bindLevel(id, ref.current!), [room, id]);
  return ref;
}

interface NameProps {
  room: VoiceRoom;
  id: string;
  nick: string;
}

function VoiceName({ room, id, nick, small }: NameProps & { small?: boolean }) {
  const ref = useLevel<HTMLParagraphElement>(room, id);
  return (
    <p
      ref={ref}
      className={`voice-name truncate leading-tight ${small ? "text-2xl" : "text-5xl lg:text-6xl"}`}
    >
      {nick}
    </p>
  );
}

function PanelName({ room, id, nick }: NameProps) {
  const ref = useLevel<HTMLSpanElement>(room, id);
  return (
    <span ref={ref} className="block truncate text-lg font-semibold data-speaking:text-lamp">
      {nick}
    </span>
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

/** Un clic en la fila abre sus controles; al compartir `name`, solo hay una abierta. */
function PeerRow({ room, peer }: { room: VoiceRoom; peer: PeerView }) {
  const [adjustable] = useState(canSetVolume);
  return (
    <li>
      <details name="participante" className="group rounded-xl open:bg-felt-raised">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 hover:bg-felt-raised [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <PanelName room={room} id={peer.id} nick={peer.nick} />
            <span
              className={`block text-sm ${peer.status === "failed" ? "text-coral" : "text-chalk-dim"}`}
            >
              {peerNote(peer)}
            </span>
          </span>
          <svg
            aria-hidden="true"
            viewBox="0 0 12 8"
            className="w-3 fill-none stroke-chalk-dim stroke-2 group-open:rotate-180"
          >
            <path d="M1 1.5 6 6.5 11 1.5" />
          </svg>
        </summary>
        <div className="flex flex-col gap-4 px-3 pt-2 pb-4">
          {adjustable && (
            <label className="flex flex-col gap-1 text-sm">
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
          <button
            type="button"
            onClick={() => room.setSilenced(peer.id, !peer.silenced)}
            aria-label={`${peer.silenced ? "Volver a oír" : "Silenciar"} a ${peer.nick}`}
            className={`rounded-full px-4 py-2.5 font-semibold ${
              peer.silenced ? "bg-chalk text-felt-deep" : "bg-felt-deep hover:bg-felt"
            }`}
          >
            {peer.silenced ? "Volver a oír" : "Silenciar"}
          </button>
        </div>
      </details>
    </li>
  );
}

function ToggleButton(props: {
  pressed: boolean;
  onClick: () => void;
  label: string;
  pressedLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`rounded-full px-6 py-3 font-semibold ${
        props.pressed
          ? "bg-chalk text-felt-deep"
          : "bg-felt-raised hover:bg-felt-deep"
      }`}
    >
      {props.pressed ? props.pressedLabel : props.label}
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
