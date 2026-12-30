import { Brand } from "@/components/brand";
import { CreateRoom } from "@/components/create-room";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 px-6 pt-6 pb-16">
      <Brand />
      <h1 className="brand mt-auto text-4xl text-balance sm:text-5xl">Este link no lleva a ninguna sala</h1>
      <p className="text-lg text-chalk-dim">
        Comprueba que lo has copiado entero o crea una sala nueva.
      </p>
      <CreateRoom />
      <div className="mb-auto" />
    </main>
  );
}
