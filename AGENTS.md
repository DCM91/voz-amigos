<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Este proyecto

Lee `README.md` para saber qué hace, cómo funciona y sus límites.

- Cada push a `master` publica en producción. No hagas push sin permiso y sin haber pasado antes `npm run lint` y `npm test`.
- `npm test` usa el puerto 3123 y necesita `.env.local`, que no se sube a git ni se muestra. No lances dos suites a la vez.
- Requisitos que mandan sobre cualquier cambio: coste 0, poco retraso en la voz y entrar solo con un link.
- La voz, la pantalla y el chat no pasan por ningún servidor. Por Supabase solo van los mensajes de `SignalBody` (`src/lib/signaling.ts`).
- Puede haber gente con la versión anterior de la web abierta: un mensaje nuevo no debe romperla.
- La contraseña de una sala no se guarda, no se envía y no aparece en links ni mensajes.
- Textos de la app, comentarios y commits, en castellano.
