import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QuakeShield",
  description: "Earthquake reports from citizens, organised into incidents for an authorised organisation's coordinators. Demonstration: organisations and teams are simulated.",
};

export const viewport: Viewport = {
  themeColor: "#0b1118",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="bn">
      <body className="antialiased">{children}</body>
    </html>
  );
}
