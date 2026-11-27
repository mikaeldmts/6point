import type { CapacitorConfig } from "@capacitor/cli";

/**
 * O 6point é um app Next.js com SSR, server components, middleware (proxy.ts),
 * rotas de API e Supabase com cookies de sessão. Nada disso pode ser congelado
 * em arquivos estáticos (`output: "export"`), então o app Android é um shell
 * nativo (Capacitor) que carrega a versão web já publicada na Vercel.
 *
 * Resultado: 100% das funcionalidades da web continuam iguais, servidas pela
 * mesma origem — login, banco, integrações e APIs não mudam. Nenhum código do
 * app web é alterado por esta configuração.
 *
 * Para apontar para outro domínio (domínio próprio, preview), defina
 * CAPACITOR_SERVER_URL antes de rodar `npx cap sync android`.
 */
const serverUrl = (process.env.CAPACITOR_SERVER_URL ?? "https://6point.vercel.app").replace(/\/$/, "");
const serverHost = new URL(serverUrl).host;

const config: CapacitorConfig = {
  appId: "app.sixpoint.mobile",
  appName: "6point",
  webDir: "capacitor-www",
  server: {
    url: serverUrl,
    // O app é servido por HTTPS; nada de tráfego em texto puro.
    cleartext: false,
    // Só a própria origem do 6point navega dentro do WebView. Qualquer outro
    // host (Mercado Pago, links de e-mail, redes sociais) abre no navegador
    // do aparelho, que é o comportamento seguro esperado.
    allowNavigation: [serverHost],
    // Página local exibida se o servidor estiver inacessível (offline).
    errorPath: "index.html",
  },
  plugins: {
    // O site já usa viewport-fit=cover; avisar o Capacitor evita o salto de
    // layout na abertura enquanto o meta viewport é lido.
    SystemBars: {
      insetsHandling: "css",
      initialViewportFitValueHint: "cover",
    },
  },
  android: {
    backgroundColor: "#050505",
    allowMixedContent: false,
    // Deixa links externos no navegador padrão do Android.
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
