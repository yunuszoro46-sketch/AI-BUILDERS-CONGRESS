import type { Metadata, Viewport } from "next";
import { APP_NAME, APP_NAME_BN } from "@/lib/strings";
import "./globals.css";

export const metadata: Metadata = {
  title: `${APP_NAME} · ${APP_NAME_BN}`,
  description: "Disaster reports from citizens, organised into incidents for an authorised organisation's coordinators. Demonstration: organisations and teams are simulated.",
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
