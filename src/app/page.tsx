import { Brand } from "@/components/brand";
import { CallHistory } from "@/components/call-history";
import { CreateRoom } from "@/components/create-room";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-svh max-w-5xl flex-col gap-8 px-6 pt-6 pb-16">
      <Brand />
      <h1 className="headline mt-auto pt-6 text-[2.75rem] leading-[1.02] text-balance sm:text-7xl">
        Habla con tu grupo mientras jugáis
      </h1>
      <p className="max-w-xl text-lg text-chalk-dim">
        Crea una sala y pasa el link. Tus amigos entran desde el navegador, sin
        cuenta y sin instalar nada.
      </p>
      <CreateRoom />
      <CallHistory />
      <div className="mb-auto" />
    </main>
  );
}
