# Voz Amego

Llamadas de voz en grupo desde el navegador. Se crea una sala, se pasa el link y listo.

- **Voz:** WebRTC, directa entre los participantes (malla). Máximo 8 personas por sala.
- **Señalización:** Supabase Realtime (Broadcast y Presence). Solo pone en contacto a los navegadores.
- **Web:** Next.js, Tailwind y Vercel.

## Probar en local

```
npm install
npm run dev
```

Sin Supabase funciona en modo local: solo conecta pestañas del mismo navegador. Usa auriculares para evitar el eco.

## Pruebas

```
npm test
```

Compila la web y simula llamadas reales con varios Chrome y micros de mentira. Necesita Chrome instalado y Supabase configurado en `.env.local`. Para probar también con Firefox, ejecuta antes `npx playwright install firefox`.

## Conectar Supabase

1. Crea un proyecto en Supabase. No hacen falta tablas.
2. En Realtime > Settings, comprueba que se permite el acceso público a los canales.
3. Copia `.env.example` como `.env.local` y rellena la URL y la clave **publishable**.
   Nunca uses la clave `secret` ni `service_role`: estas variables son visibles en el navegador.
4. Reinicia `npm run dev`.

El plan gratuito pausa los proyectos tras una semana sin uso; se reactivan desde el panel.

## Publicar en Vercel

1. Sube el repositorio a GitHub e impórtalo en Vercel.
2. Añade las dos variables de `.env.example` en Settings > Environment Variables.
3. Despliega. Si cambias las variables, hay que volver a desplegar.

## Límites conocidos

- Quien tenga el link puede entrar en la sala y hacerse pasar por otro participante.
- El límite de 8 lo aplican los navegadores que ya están dentro. Si varios entran a la vez en la última plaza, puede que se rechace a más de uno.
- Al ser conexión directa, los participantes pueden ver la IP de los demás.
- Algunas redes impiden la conexión directa. Haría falta un servidor TURN en `ICE_SERVERS` (`src/lib/voice-room.ts`).
- Si el navegador bloquea WebRTC (por ejemplo, Opera con "Desactivar UDP sin proxy"), no hay llamada: la app avisa.
- El navegador no permite pulsar para hablar con el juego en primer plano.

## Código

- `src/lib/signaling.ts`: mensajes entre navegadores (Supabase o local).
- `src/lib/voice-room.ts`: conexiones, audio y estado de la sala.
- `src/lib/call-log.ts`: historial y resumen de llamadas, guardados solo en el navegador.
- `src/components/`: entrada y pantalla de la llamada.
