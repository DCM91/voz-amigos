import { CallHistory } from "@/components/call-history";
import { CreateRoomButton } from "@/components/create-room-button";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-center gap-8 px-6 py-12">
      <h1 className="headline text-5xl leading-[1.05] text-balance sm:text-7xl">
        Habla con tu grupo mientras jugáis
      </h1>
      <p className="max-w-xl text-lg text-chalk-dim">
        Crea una sala y pasa el link. Tus amigos entran desde el navegador, sin
        cuenta y sin instalar nada.
      </p>
      <CreateRoomButton />
      <CallHistory />
    </main>
  );
}
