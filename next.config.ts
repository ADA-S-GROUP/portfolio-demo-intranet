import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite"],
  // PiÃ¨ces jointes du ticketing envoyÃ©es par Server Action : 20 Mo au plus par envoi (FILES, src/lib/tickets.ts).
  experimental: { serverActions: { bodySizeLimit: "21mb" } },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Simulateurs et PDF des ressources de vente : affichÃ©s dans un cadre de l'intranet (la derniÃ¨re rÃ¨gle l'emporte).
      { source: "/api/ressources/vente/:kit/:file", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // PDF de la documentation : affichÃ©s dans un cadre de la page.
      { source: "/api/documentation/fichiers/:id", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
};

export default nextConfig;

