"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createRoomId, MIN_PASSWORD } from "@/lib/room-id";

const KINDS = [
  { id: "publica", label: "Pública", help: "Se entra solo con el link." },
  { id: "privada", label: "Privada", help: "Hacen falta el link y la contraseña." },
] as const;

export function CreateRoom() {
  const router = useRouter();
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("publica");
  const [error, setError] = useState("");
  const isPrivate = kind === "privada";

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "").trim();
    if (isPrivate && password.length < MIN_PASSWORD)
      return setError(`La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`);
    setError("");
    router.push(`/sala/${await createRoomId(password)}`);
  }

  return (
    <form onSubmit={create} className="flex w-full max-w-xl flex-col items-start gap-5">
      <fieldset className="grid w-full gap-3 sm:grid-cols-2">
        <legend className="sr-only">Tipo de sala</legend>
        {KINDS.map(({ id, label, help }) => (
          <label
            key={id}
            className="flex cursor-pointer gap-3 rounded-xl border-2 border-chalk-dim/40 px-4 py-3 transition-colors hover:bg-felt-raised has-checked:border-lamp has-checked:bg-felt-raised has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-lamp"
          >
            <input
              type="radio"
              name="kind"
              value={id}
              checked={kind === id}
              onChange={() => {
                setKind(id);
                setError("");
              }}
              className="mt-0.5 size-5 shrink-0 outline-none"
            />
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-chalk-dim">{help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {isPrivate && (
        <div className="flex w-full flex-col gap-2">
          <label htmlFor="password" className="font-semibold">
            Contraseña
          </label>
          <input
            id="password"
            name="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={100}
            aria-describedby="password-ayuda"
            className="w-full rounded-lg border-2 border-chalk-dim bg-felt-deep px-4 py-3 text-lg"
          />
          <p id="password-ayuda" className="text-sm text-chalk-dim">
            Apúntala: no se guarda en ningún sitio y no se puede recuperar.
          </p>
          <p role="alert" className="text-coral">
            {error}
          </p>
        </div>
      )}
      <button className="rounded-full bg-lamp px-8 py-4 text-lg max-sm:w-full font-semibold text-felt-deep hover:bg-chalk">
        Crear sala
      </button>
    </form>
  );
}
