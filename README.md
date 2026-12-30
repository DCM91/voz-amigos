# Voz Amego

Llamadas de voz en grupo desde el navegador, para hablar mientras se juega. Se crea una sala, se pasa el link y listo: sin cuentas y sin instalar nada.

**Web:** https://voz-amego.vercel.app

El repositorio y algunos nombres internos siguen siendo `voz-amigos`, el nombre anterior.

## Qué hace

- **Salas:** públicas (basta el link) o privadas (link y contraseña). Máximo 8 personas.
- **Invitar:** se copia el link o se comparte por WhatsApp, en la app o en WhatsApp Web. El mensaje nunca incluye la contraseña.
- **Voz:** directa entre los participantes. Se puede silenciar el micro, dejar de oír a todos, y silenciar o cambiar el volumen de cada persona solo para uno mismo.
- **Ruido:** el teclado y el ruido de fondo se quitan antes de enviar la voz. Viene activado y cada uno lo puede quitar en su micro.
- **Pantalla:** hasta 1080p y 60 fps. Solo se envía a quien pulsa "Ver pantalla", y pueden compartir varios a la vez.
- **Chat:** mensajes a toda la sala o privados a una persona. No se guardan: quien entra después no ve lo anterior y, al salir, se borran.
- **Historial:** salas recientes, tiempo hablado y resumen de la última llamada.

## Cómo funciona

- **Conexiones:** cada navegador se conecta por WebRTC con todos los demás (malla), sin servidor de audio ni de vídeo. El chat va por la conexión de voz; la pantalla, por conexiones aparte, para que un fallo de vídeo no corte la voz.
- **Ruido:** cada navegador limpia su propio micro con [RNNoise](https://github.com/xiph/rnnoise), sin servidor. Son casi 3 MB que se descargan al entrar en la sala; hasta entonces, o si falla, se envía la voz normal.
- **Señalización:** Supabase Realtime (Broadcast y Presence) pone en contacto a los navegadores. No hay tablas.
- **Salas privadas:** de la contraseña sale (con PBKDF2) el canal secreto donde se encuentran los participantes. La contraseña no viaja nunca, y sin ella el link lleva a un aviso de error.
- **Vídeo:** si la gráfica comprime H.264, se usa ese formato para no cargar el procesador. Si no, decide el navegador.
- **Web:** Next.js, React y Tailwind, publicada en Vercel.

### Qué ve cada uno

| Quién | Qué ve |
| --- | --- |
| Los participantes | La voz, la pantalla y los mensajes que se les envían, el apodo y la IP de los demás |
| Supabase | Apodos, si se está silenciado o compartiendo y los datos de conexión, que incluyen la IP |
| Servidores STUN (Cloudflare y Google) | La IP de quien se conecta |
| El propio navegador | El apodo, el historial y si se ha quitado el filtro de ruido (`localStorage`) y el resumen de la última llamada (`sessionStorage`). Se borran con "Borrar mis datos" |

La voz, la pantalla y el chat van cifrados entre navegadores y no pasan por Supabase ni por Vercel.

## Probar en local

Necesita Node 20.9 o superior.

```
npm install
npm run dev
```

Se abre en http://localhost:3000. Sin Supabase funciona en modo local: solo conecta pestañas del mismo navegador. Usa auriculares para evitar el eco.

## Pruebas

```
npm run lint
npm test
```

`npm test` compila la web, la arranca en el puerto 3123 y simula llamadas reales con varios Chrome y micros de mentira. Necesita Chrome instalado y Supabase configurado en `.env.local`. Para probar también con Firefox, ejecuta antes `npx playwright install firefox`.

Para pasar las mismas pruebas en la web publicada, desde PowerShell:

```
$env:BASE_URL = "https://voz-amego.vercel.app"; npm test; Remove-Item Env:BASE_URL
```

Conviene no lanzar dos veces las pruebas a la vez: abren muchos navegadores y, con el equipo cargado, algunas fallan sin motivo.

## Conectar Supabase

1. Crea un proyecto en Supabase. No hacen falta tablas.
2. En Realtime > Settings, comprueba que se permite el acceso público a los canales.
3. Copia `.env.example` como `.env.local` y rellena la URL y la clave **publishable**.
   Nunca uses la clave `secret` ni `service_role`: estas variables son visibles en el navegador.
4. Reinicia `npm run dev`.

## Publicar

**Cada push a `master` se publica en producción**, así que antes hay que pasar las pruebas.

Para montarlo desde cero:

1. Sube el repositorio a GitHub e impórtalo en Vercel.
2. Añade las dos variables de `.env.example` en Settings > Environment Variables.
3. Despliega. Si cambias las variables, hay que volver a desplegar.

Después de publicar, quien tenga la web abierta debe recargarla para usar lo nuevo.

### Coste

Funciona con los planes gratuitos de Vercel (Hobby) y Supabase (Free). Al pasarse de sus límites se corta el servicio, no se cobra. Supabase pausa los proyectos tras una semana sin uso; se reactivan desde su panel.

## Límites conocidos

**Conexión**

- Algunas redes, sobre todo de datos móviles, impiden la conexión directa. Haría falta un servidor TURN en `ICE_SERVERS` (`src/lib/ice.ts`), que puede tener coste.
- Si el navegador bloquea WebRTC (por ejemplo, Opera con "Desactivar UDP sin proxy"), no hay llamada: la app avisa.
- Si alguien cierra la pestaña justo después de entrar, puede tardar más de un minuto y medio en desaparecer de la sala.

**Ruido**

- El filtro añade entre 50 y 60 ms de retraso a la voz (medido en Chrome para Windows). Quien quiera el mínimo puede quitarlo.
- Solo limpia el micro de quien lo tiene: si se oye el teclado de alguien, es esa persona quien debe tener la versión nueva y el filtro puesto.
- Mientras se habla y se teclea a la vez, el tecleo baja, pero no desaparece del todo.

**Salas**

- Quien tenga el link (y la contraseña, si la sala tiene) puede entrar y hacerse pasar por otro participante. No se puede expulsar a nadie.
- La contraseña no se puede cambiar ni recuperar. El link de una sala privada lleva un código corto para avisar de erratas, que ayudaría a adivinar contraseñas fáciles: conviene que sea larga.
- El límite de 8 lo aplican los navegadores que ya están dentro. Si varios entran a la vez en la última plaza, puede que se rechace a más de uno.

**Pantalla**

- Los fps los limita la captura del navegador. Medido en Chrome para Windows, con una RTX 5070: unos 48 con una ventana de 1080p, entre 32 y 40 con una pantalla 4K y 60 con una pestaña. Para jugar, lo mejor es el modo ventana a 1920×1080.
- Quien comparte sube una copia del vídeo por espectador (hasta 12 Mbps cada una).
- Se comparte sin sonido, y desde el móvil solo se puede ver.

**Chat**

- Si alguien no confirma un mensaje (sin conexión o con una versión antigua de la web), se avisa a quien lo escribe, pero no se reenvía.

**Móvil y navegador**

- En iPhone no se puede cambiar el volumen de cada persona, solo silenciarla.
- El sistema puede cortar el micro al bloquear el móvil o cambiar de app.
- El navegador no permite pulsar para hablar con el juego en primer plano.
- Falta probar a fondo en móviles reales y en Safari: las pruebas automáticas usan Chrome y Firefox de escritorio.

## Código

| Archivo | Qué contiene |
| --- | --- |
| `src/lib/voice-room.ts` | Conexiones de voz, audio y estado de la sala |
| `src/lib/noise-filter.ts`, `public/ruido/` | Filtro de ruido. `rnnoise.wasm` viene de otro proyecto: ver `LICENCIAS.txt` |
| `src/lib/signaling.ts` | Mensajes entre navegadores (Supabase o local) |
| `src/lib/room-id.ts` | Ids de sala y contraseñas |
| `src/lib/screen-share.ts` | Compartir y ver pantallas |
| `src/lib/chat.ts` | Mensajes de texto y su confirmación |
| `src/lib/call-log.ts` | Historial y resumen de llamadas |
| `src/lib/ice.ts` | Servidores STUN |
| `src/components/room.tsx` | Entrada a la sala |
| `src/components/call.tsx` | Pantalla de la llamada, con `screen.tsx`, `chat.tsx` y `share-whatsapp.tsx` |
| `src/components/control-button.tsx`, `icons.tsx`, `brand.tsx` | Botones de la llamada, iconos y nombre de la web |
| `src/app/page.tsx`, `src/components/create-room.tsx`, `call-history.tsx` | Portada |
| `src/app/icon.svg`, `favicon.ico`, `apple-icon.png` | Logo provisional; el mismo dibujo está en `brand.tsx` |
| `src/images/mando.webp` | Foto de la portada, [CC0](https://www.rawpixel.com/image/5908241/photo-image-background-public-domain-technology) y retocada de color |
| `tests/llamada.spec.ts` | Pruebas |
