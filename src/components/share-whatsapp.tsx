/**
 * Enlace oficial de WhatsApp para compartir un texto sin número. En el móvil abre la app;
 * en el ordenador, su página deja elegir entre la app y WhatsApp Web.
 * Se abre en otra pestaña para no cortar la llamada.
 */
export function ShareWhatsApp({ link, locked }: { link: string; locked: boolean }) {
  // La contraseña no se incluye nunca: solo se avisa de que hace falta.
  const message = locked
    ? `Entra a hablar en mi sala de Voz Amego. Necesitas una contraseña: pídemela.\n${link}`
    : `Entra a hablar en mi sala de Voz Amego:\n${link}`;

  return (
    <a
      href={`https://wa.me/?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Compartir por WhatsApp (se abre en otra pestaña)"
      className="rounded-full bg-felt-raised px-5 py-2.5 font-semibold hover:bg-felt-deep"
    >
      WhatsApp
    </a>
  );
}
