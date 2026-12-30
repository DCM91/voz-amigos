import type { ComponentProps } from "react";
import { Icon, type IconName } from "./icons";

const LOOKS = {
  normal: "xl:bg-felt-raised hover:bg-felt-raised xl:hover:bg-felt-lit",
  pressed: "bg-chalk text-felt-deep",
  leave: "bg-coral text-felt-deep hover:bg-chalk",
};

/** Botón de la barra de la llamada: si no cabe el texto entero, icono y una palabra. */
export function ControlButton({
  icon,
  label,
  short,
  look = "normal",
  className = "",
  children,
  ...props
}: ComponentProps<"button"> & {
  icon: IconName;
  label: string;
  short: string;
  look?: keyof typeof LOOKS;
}) {
  return (
    <button
      type="button"
      className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-xs font-semibold xl:flex-none xl:flex-row xl:gap-2.5 xl:rounded-full xl:px-5 xl:py-3 xl:text-base ${LOOKS[look]} ${className}`}
      {...props}
    >
      <Icon name={icon} className="size-6 xl:size-5" />
      <span className="sr-only xl:not-sr-only">{label}</span>
      <span aria-hidden="true" className="xl:hidden">
        {short}
      </span>
      {children}
    </button>
  );
}
