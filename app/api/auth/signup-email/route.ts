import { NextResponse } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin, emailConfig } from "@/lib/email/config";
import { confirmationEmail } from "@/lib/email/templates";

export const dynamic = "force-dynamic";

/**
 * Cadastro e reenvio do link de confirmação com envio próprio de e-mail.
 *
 * Nada de SMTP e nada do envio do Supabase (que responde "email email rate limit
 * exceeded"): o token é gerado pela API admin e a mensagem sai pela API HTTP do
 * Resend.
 *
 * `generateLink({ type: "signup" })` faz exatamente o que precisamos (verificado no
 * código do GoTrue): cria o usuário com a senha informada quando o e-mail é novo e,
 * quando o e-mail já existe e **ainda não foi confirmado**, apenas reemite o token —
 * sem mexer na senha. Se a conta já estiver confirmada, responde com erro de e-mail
 * existente.
 *
 * Respostas:
 *   200 { ok: true }            link enviado
 *   400 { error: "invalid_body" }
 *   409 { error: "already_registered" }
 *   429 { error: "rate_limited" }
 *   502 { error: "send_failed" }
 *   503 { error: "email_not_configured" }  → o cliente cai no envio padrão do Supabase
 */
const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(72),
});

/** Limite simples por e-mail (melhor esforço: cada instância tem sua memória). */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 3;
const sends = new Map<string, number[]>();

function allowSend(email: string) {
  const now = Date.now();
  const recent = (sends.get(email) ?? []).filter((at) => now - at < WINDOW_MS);

  if (recent.length >= MAX_PER_WINDOW) {
    sends.set(email, recent);
    return false;
  }

  recent.push(now);
  sends.set(email, recent);
  return true;
}

export async function POST(request: Request) {
  const config = emailConfig();
  if (!config) {
    return NextResponse.json({ error: "email_not_configured" }, { status: 503 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const { email, password } = parsed.data;

  if (!allowSend(email)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const admin = createAdminClient();

  const { data: generated, error: linkError } = await admin.auth.admin.generateLink({
    type: "signup",
    email,
    password,
  });

  const tokenHash = generated?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    const raw = linkError?.message ?? "";

    // Conta que já confirmou o e-mail: não há link de confirmação a reenviar.
    if (/already|exists|registered|confirmed/i.test(raw)) {
      return NextResponse.json({ error: "already_registered" }, { status: 409 });
    }

    console.error("[auth/signup-email] generateLink:", raw);
    return NextResponse.json({ error: "signup_failed" }, { status: 500 });
  }

  const link =
    `${appOrigin(request)}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}` +
    `&type=signup&next=${encodeURIComponent("/auth/confirmado")}`;

  const { subject, html, text } = confirmationEmail(link);

  const { error: sendError } = await new Resend(config.apiKey).emails.send({
    from: config.from,
    to: email,
    subject,
    html,
    text,
  });

  if (sendError) {
    console.error("[auth/signup-email] resend:", sendError.message);
    return NextResponse.json({ error: "send_failed" }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
