import { CreateRoomButton } from "@/components/create-room-button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-6 px-6 py-12">
      <h1 className="font-display text-4xl font-bold">Este link no lleva a ninguna sala</h1>
      <p className="text-lg text-chalk-dim">
        Comprueba que lo has copiado entero o crea una sala nueva.
      </p>
      <CreateRoomButton />
    </main>
  );
}
