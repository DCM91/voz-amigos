"use client";

import { useEffect, useRef, useState } from "react";
import {
  canShareScreen,
  QUALITIES,
  type Quality,
  type ScreenView,
} from "@/lib/screen-share";
import type { RoomView, VoiceRoom } from "@/lib/voice-room";
import { ControlButton } from "./control-button";

export function ShareButton({ room, sharing }: { room: VoiceRoom; sharing: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!canShareScreen()) return null;

  async function start() {
    setFailed(false);
    try {
      await room.screen.start();
    } catch (error) {
      // Cerrar el selector sin elegir nada no es un fallo.
      setFailed(!(error instanceof DOMException && error.name === "NotAllowedError"));
    }
  }

  return (
    <>
      <ControlButton
        icon="screen"
        label={sharing ? "Dejar de compartir" : "Compartir pantalla"}
        short="Pantalla"
        look={sharing ? "pressed" : "normal"}
        onClick={() => (sharing ? room.screen.stop() : void start())}
      />
      {failed && (
        <p role="alert" className="order-first basis-full text-sm text-coral">
          No se pudo capturar la pantalla. Prueba con otra ventana.
        </p>
      )}
    </>
  );
}

function viewersText(viewers: number) {
  if (viewers === 0) return "Compartes tu pantalla. Aún no la ve nadie.";
  return `Compartes tu pantalla. La ${viewers === 1 ? "ve 1 persona" : `ven ${viewers} personas`}.`;
}

const LIMIT_TEXT = {
  cpu: "Tu PC no llega a esta calidad.",
  bandwidth: "Tu conexión no llega a esta calidad.",
};

/** Lo que hay que saber de las pantallas compartidas: la propia y las de los demás. */
export function ScreenNotices({ room, view }: { room: VoiceRoom; view: RoomView }) {
  const { screen } = view;
  const others = view.peers.filter((peer) => peer.sharing && peer.id !== screen.watching);
  return (
    <>
      {screen.sharing && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p role="status">
            {viewersText(screen.viewers)}{" "}
            {screen.limit && (
              <span className="text-coral">
                {LIMIT_TEXT[screen.limit]}
                {screen.quality === "high" && " Prueba con 720p."}
              </span>
            )}
          </p>
          <select
            aria-label="Calidad de tu pantalla"
            value={screen.quality}
            onChange={(event) => void room.screen.setQuality(event.target.value as Quality)}
            className="rounded-full bg-felt-raised py-2 pr-9 pl-4 text-sm pointer-coarse:text-base"
          >
            {Object.entries(QUALITIES).map(([id, { label }]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      {others.map((peer) => (
        <div key={peer.id} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p role="status" className="min-w-0 wrap-anywhere">
            {peer.nick} comparte su pantalla.
          </p>
          <button
            type="button"
            onClick={() => room.screen.watch(peer.id)}
            aria-label={`Ver la pantalla de ${peer.nick}`}
            className="rounded-full bg-chalk px-5 py-2 font-semibold text-felt-deep hover:bg-lamp"
          >
            Ver pantalla
          </button>
        </div>
      ))}
    </>
  );
}

/** En iPhone solo el propio vídeo puede ponerse a pantalla completa. */
type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export function ScreenStage(props: { room: VoiceRoom; screen: ScreenView; nick: string }) {
  const { room, screen, nick } = props;
  const video = useRef<IosVideo>(null);

  useEffect(() => {
    const element = video.current!;
    element.srcObject = screen.stream ?? null;
    if (screen.stream) void element.play().catch(() => {});
  }, [screen.stream]);

  function openFullscreen() {
    const element = video.current!;
    if (element.requestFullscreen) void element.requestFullscreen().catch(() => {});
    else element.webkitEnterFullscreen?.();
  }

  return (
    <section aria-label={`Pantalla de ${nick}`} className="screen-stage flex flex-col gap-3">
      <video
        ref={video}
        muted
        playsInline
        onDoubleClick={openFullscreen}
        className="aspect-video w-full rounded-xl bg-black object-contain"
      />
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto min-w-0 wrap-anywhere text-chalk-dim">
          Pantalla de {nick}
          {screen.received
            ? `, ${screen.received.height}p a ${screen.received.fps} fps`
            : ". Conectando…"}
        </p>
        <button
          type="button"
          onClick={openFullscreen}
          className="rounded-full bg-felt-raised px-5 py-2 font-semibold hover:bg-felt-lit"
        >
          Pantalla completa
        </button>
        <button
          type="button"
          onClick={() => room.screen.unwatch()}
          className="rounded-full bg-felt-raised px-5 py-2 font-semibold hover:bg-felt-lit"
        >
          Dejar de ver
        </button>
      </div>
    </section>
  );
}
