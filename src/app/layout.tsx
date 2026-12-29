import type { Metadata } from "next";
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
  title: "Voz amigos",
  description: "Llamadas de voz para jugar en grupo. Abre el link y entra.",
  robots: { index: false },
  // El link de la sala es la llave: no se filtra a otras webs.
  referrer: "no-referrer",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${anybody.variable} ${figtree.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
