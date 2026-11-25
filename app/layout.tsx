import type { Metadata, Viewport } from "next";
import PwaRegister from "@/components/PwaRegister";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://6point.vercel.app"),
  title: {
    default: "6point — Seu segundo cérebro",
    template: "%s · 6point",
  },
  description:
    "Agente de IA com memória em grafo neural. Converse, lembre e conecte ideias em um mapa vivo estilo Obsidian.",
  applicationName: "6point",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "6point",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    title: "6point — Seu segundo cérebro",
    description: "Memória neural persistente com um agente de IA que lembra de tudo.",
    type: "website",
    locale: "pt_BR",
  },
};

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
