"use client";

import Link from "next/link";
import { clearData, formatDuration, useHistory } from "@/lib/call-log";
import { hasPassword } from "@/lib/room-id";
import { Icon } from "./icons";

const dateFormat = new Intl.DateTimeFormat("es", { day: "numeric", month: "long" });

export function CallHistory() {
  const history = useHistory();
  if (!history) return null;
  const [best] = history.friends;

  function clear() {
    if (confirm("¿Borrar tus salas recientes, tus totales y tu apodo de este navegador?"))
      clearData();
  }

  return (
    <div className="mt-6 grid gap-10 md:grid-cols-2">
      <section aria-labelledby="salas-recientes">
        <h2 id="salas-recientes" className="text-lg font-semibold">
          Salas recientes
        </h2>
        <ul className="mt-3 flex flex-col gap-2">
          {history.rooms.map(({ id, endedAt, nicks }) => (
            <li key={id}>
              <Link
                href={`/sala/${id}`}
                className="flex items-center gap-3 rounded-xl bg-felt-raised px-4 py-3 hover:bg-felt-lit"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">Con {nicks.join(", ")}</span>
                  <span className="block text-sm text-chalk-dim">
                    Última llamada: {dateFormat.format(endedAt)}
                  </span>
                </span>
                {hasPassword(id) && (
                  <>
                    <Icon name="lock" className="size-5 text-chalk-dim" />
                    <span className="sr-only">Sala privada</span>
                  </>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="tus-llamadas">
        <h2 id="tus-llamadas" className="text-lg font-semibold">
          Tus llamadas
        </h2>
        <p className="mt-3 text-lg">
          Has pasado {formatDuration(history.seconds)} hablando en{" "}
          {history.calls === 1 ? "1 llamada" : `${history.calls} llamadas`}.
          {best &&
            ` Con quien más tiempo has estado es ${best.nick}: ${formatDuration(best.seconds)}.`}
        </p>
        <p className="mt-3 text-sm text-chalk-dim">
          Estos datos solo están en este navegador.{" "}
          <button type="button" onClick={clear} className="underline hover:text-chalk">
            Borrar mis datos
          </button>
        </p>
      </section>
    </div>
  );
}
