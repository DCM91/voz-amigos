import type { Metadata, Viewport } from "next";
import { Anybody, Figtree } from "next/font/google";
import "./globals.css";

const anybody = Anybody({
  variable: "--font-anybody",
  subsets: ["latin"],
  axes: ["wdth"],
});

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Voz Amego",
  description: "Llamadas de voz para jugar en grupo. Abre el link y entra.",
  robots: { index: false },
  // El link de la sala es la llave: no se filtra a otras webs.
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  // El fondo llega hasta los bordes; el contenido deja libre la muesca con env().
  viewportFit: "cover",
  // El color de la foto y del fondo en el borde de arriba.
  themeColor: "#032a2d",
  // En Android, el teclado encoge la página en vez de tapar el campo del chat.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${anybody.variable} ${figtree.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
