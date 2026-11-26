import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Intranet — Portail Démo",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://rsms.me/inter/inter.css" />
      </head>
      {/* suppressHydrationWarning : extensions navigateur qui ajoutent des attributs au <body> */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
