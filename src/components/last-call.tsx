"use client";

import { formatDuration, useLastCall } from "@/lib/call-log";

export function LastCall({ roomId }: { roomId: string }) {
  const call = useLastCall();
  if (call?.roomId !== roomId) return null;
  const total = call.speakers.reduce((sum, { talking }) => sum + talking, 0);
  const speakers = call.speakers.toSorted((a, b) => b.talking - a.talking);

  return (
    <section aria-labelledby="ultima-llamada" className="mt-4 rounded-xl bg-felt-deep p-6">
      <h2 id="ultima-llamada" className="text-lg font-semibold">
        Tu última llamada duró {formatDuration(call.seconds)}
      </h2>
      {total > 0 && (
        <>
          <p className="mt-1 text-chalk-dim">Quién ha hablado más:</p>
          <ul className="mt-4 flex flex-col gap-3">
            {speakers.map(({ nick, self, talking }) => {
              const share = Math.round((talking / total) * 100);
              return (
                <li key={self ? "yo" : `otro:${nick}`}>
                  <div className="flex justify-between gap-4">
                    <span className="truncate">{self ? "Tú" : nick}</span>
                    <span className="tabular-nums">{share}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-felt-raised">
                    <div
                      className={`h-full rounded-full ${self ? "bg-lamp" : "bg-chalk"}`}
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
