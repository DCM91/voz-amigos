import Link from "next/link";

export function Brand() {
  return (
    <Link
      href="/"
      className="brand flex items-center gap-2.5 self-start py-2 text-xl text-lamp hover:text-chalk"
    >
      {/* Logo provisional: el mismo dibujo que src/app/icon.svg. */}
      <svg viewBox="0 0 32 32" fill="currentColor" aria-hidden className="size-7 shrink-0">
        <path
          fillRule="evenodd"
          d="M8 4h16a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-8l-8 6v-6a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6ZM10 8v4H6v4h4v4h4v-4h4v-4h-4V8ZM22 16a2 2 0 0 0 0 4 2 2 0 0 0 0-4ZM26 8a2 2 0 0 0 0 4 2 2 0 0 0 0-4Z"
        />
      </svg>
      Voz Amego
    </Link>
  );
}
