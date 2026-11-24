/**
 * Configuração do envio de e-mail do próprio app.
 *
 * Usamos a API HTTP do Resend (sem SMTP): o app gera o token de confirmação pelo
 * Supabase e envia a mensagem por conta própria, então o limite de e-mails do
 * Supabase (que responde "email rate limit exceeded") deixa de existir no fluxo.
 *
 * Sem `RESEND_API_KEY` (ou sem a service role) o app cai no envio padrão do
 * Supabase — nada quebra, só continua sujeito ao limite dele.
 */
export type EmailConfig = { apiKey: string; from: string };

/** Remetente padrão: só entrega para o dono da conta Resend, útil para testar. */
const DEFAULT_FROM = "6point <onboarding@resend.dev>";

export function emailConfig(): EmailConfig | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!apiKey || !supabaseUrl || !serviceRole) return null;

  return {
    apiKey,
    from: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM,
  };
}

/** Origem pública usada no link do e-mail (nunca um preview morto da Vercel). */
export function appOrigin(request: Request) {
  const { hostname, origin } = new URL(request.url);
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(hostname);
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");

  return configured && !isLocal ? configured : origin;
}
