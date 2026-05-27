import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HyperPine",
  description: "AI chat Pine Script con Qiskit, Hyperliquid e worker distribuiti."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  );
}
