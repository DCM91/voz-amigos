# Voz amigos

Llamadas de voz en grupo desde el navegador. Se crea una sala, se pasa el link y listo.

- **Voz:** WebRTC, directa entre los participantes (malla). Pensado para unas 6-8 personas.
- **Señalización:** Supabase Realtime (Broadcast y Presence). Solo pone en contacto a los navegadores.
- **Web:** Next.js, Tailwind y Vercel.

## Probar en local

```
npm install
npm run dev
```

Sin Supabase funciona en modo local: solo conecta pestañas del mismo navegador. Usa auriculares para evitar el eco.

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

- Quien tenga el link puede entrar en la sala.
- Al ser conexión directa, los participantes pueden ver la IP de los demás.
- Algunas redes impiden la conexión directa. Haría falta un servidor TURN en `ICE_SERVERS` (`src/lib/voice-room.ts`).
- El navegador no permite pulsar para hablar con el juego en primer plano.

## Código

- `src/lib/signaling.ts`: mensajes entre navegadores (Supabase o local).
- `src/lib/voice-room.ts`: conexiones, audio y estado de la sala.
- `src/components/`: entrada y pantalla de la llamada.
