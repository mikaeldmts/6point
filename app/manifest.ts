import type { MetadataRoute } from "next";
import { logoMimeType, resolveLogoUrl, versionedLogoUrl } from "@/lib/branding";
import { getSystemSettings } from "@/lib/settings";

// A logo é lida do banco a cada requisição: o manifest não pode ser congelado no build.
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const logoUrl = versionedLogoUrl(resolveLogoUrl((await getSystemSettings()).logo_url));
  const type = logoMimeType(logoUrl);

  const icon = (sizes: string, purpose: "any" | "maskable" = "any") => ({
    src: logoUrl,
    sizes,
    ...(type ? { type } : {}),
    purpose,
  });

  return {
    name: "6point — Segundo Cérebro",
    short_name: "6point",
    description:
      "Agente de IA com memória em grafo neural. Converse, lembre e conecte ideias.",
    id: "/app",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#07070b",
    theme_color: "#07070b",
    lang: "pt-BR",
    categories: ["productivity", "utilities"],
    icons: [icon("192x192"), icon("512x512"), icon("512x512", "maskable")],
  };
}
