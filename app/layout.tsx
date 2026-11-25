import type { Metadata, Viewport } from "next";
import PwaRegister from "@/components/PwaRegister";
import {
  isAppleIconFriendly,
  logoMimeType,
  resolveLogoUrl,
  versionedLogoUrl,
} from "@/lib/branding";
import { getSystemSettings } from "@/lib/settings";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const SITE_TITLE = "6point — Seu segundo cérebro";
const SITE_DESCRIPTION =
  "Agente de IA com memória em grafo neural. Converse, lembre e conecte ideias em um mapa vivo estilo Obsidian.";
const SHARE_DESCRIPTION = "Memória neural persistente com um agente de IA que lembra de tudo.";

/** A logo do admin vale também para o favicon, o app instalado e o link compartilhado. */
export async function generateMetadata(): Promise<Metadata> {
  const { logo_url } = await getSystemSettings();
  const logoUrl = versionedLogoUrl(resolveLogoUrl(logo_url));
  const logoType = logoMimeType(logoUrl);
  const icon = { url: logoUrl, ...(logoType ? { type: logoType } : {}) };

  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://6point.vercel.app"),
    title: {
      default: SITE_TITLE,
      template: "%s · 6point",
    },
    description: SITE_DESCRIPTION,
    applicationName: "6point",
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      title: "6point",
      statusBarStyle: "black-translucent",
    },
    icons: {
      icon: [icon],
      shortcut: [logoUrl],
      apple: [
        {
          url: isAppleIconFriendly(logoUrl) ? logoUrl : "/icons/icon-180.png",
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
    formatDetection: { telephone: false, email: false, address: false },
    openGraph: {
      title: SITE_TITLE,
      description: SHARE_DESCRIPTION,
      type: "website",
      locale: "pt_BR",
      siteName: "6point",
      images: [{ url: logoUrl, alt: "6point" }],
    },
    twitter: {
      card: "summary",
      title: SITE_TITLE,
      description: SHARE_DESCRIPTION,
      images: [logoUrl],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#050505",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* aplica o tema salvo antes da primeira pintura (sem piscar) */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="6point" />
      </head>
      <body className="bg-void text-ink antialiased">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
