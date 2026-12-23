import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Evita que `next dev`/`next build` regeneren AGENTS.md/CLAUDE.md en
  // cada corrida — ya tenemos nuestro propio CLAUDE.md en la raíz del repo.
  agentRules: false,

  // El sitio público vive en kalai.com.ar desde 2026-12-22 (repo kalai-site).
  // Acá queda solo el panel (login, cuenta, organizaciones, eventos,
  // invitaciones) y /eliminar-cuenta, que está linkeado desde las tiendas.
  async redirects() {
    return [
      { source: "/", destination: "https://kalai.com.ar/", permanent: true },
      { source: "/soporte", destination: "https://kalai.com.ar/soporte", permanent: true },
      { source: "/privacidad", destination: "https://kalai.com.ar/privacidad", permanent: true },
      { source: "/terminos", destination: "https://kalai.com.ar/terminos", permanent: true },
    ];
  },
};

export default nextConfig;
