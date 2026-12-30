import type { Viewport } from "next";
import Image from "next/image";
import { Brand } from "@/components/brand";
import { CallHistory } from "@/components/call-history";
import { CreateRoom } from "@/components/create-room";
import mando from "@/images/mando.webp";

// La barra del móvil toma el color del borde de arriba de la foto.
export const viewport: Viewport = { themeColor: "#032a2d" };

export default function Home() {
  return (
    <main className="home relative isolate flex min-h-dvh flex-col bg-night">
      {/* Ya va comprimida: así no gasta la cuota de imágenes de Vercel. */}
      <Image
        src={mando}
        alt=""
        unoptimized
        preload
        fetchPriority="high"
        className="home-photo"
      />
      <div className="flex flex-col px-6 pt-5 pb-8 lg:min-h-[calc(100svh-6rem)] lg:px-20 lg:pt-10">
        <Brand />
        <div className="mt-(--gap) flex max-w-xl flex-col gap-5 lg:my-auto lg:ml-[calc(54vw-5rem)] lg:gap-7">
          <h1 className="headline text-[2.5rem] leading-[1.02] text-balance sm:text-6xl lg:text-[4rem]">
            Habla con tu grupo mientras jugáis
          </h1>
          <p className="text-lg text-pretty text-chalk-dim lg:text-xl">
            Crea una sala y pasa el link. Tus amigos entran desde el navegador, sin
            cuenta y sin instalar nada.
          </p>
          <CreateRoom />
        </div>
      </div>
      <div className="px-6 pb-16 empty:hidden lg:px-20">
        <CallHistory />
      </div>
    </main>
  );
}
