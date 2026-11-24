import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const EMAIL_OTP_TYPES: EmailOtpType[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

/**
 * Confirmação de e-mail via token_hash.
 *
 * O template "Confirm signup" do Supabase deve apontar para esta rota:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/auth/confirmado
 *
 * Diferença para /auth/callback: aqui o token é trocado por uma sessão no servidor,
 * então o link funciona mesmo aberto em outro navegador/aparelho (o fluxo PKCE com
 * ?code= exige o cookie criado no navegador do cadastro) e o usuário nunca vê a
 * página de erro hospedada pela Supabase.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const rawType = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/auth/confirmado";
  const next =
    nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/auth/confirmado";

  // Sem variáveis do Supabase não há como trocar o token: volta para o login com
  // mensagem amigável em vez de estourar um 500 na cara de quem clicou no e-mail.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return NextResponse.redirect(new URL("/login?erro=confirmacao", url.origin));
  }

  const supabase = await createSupabaseServerClient();

  // Links antigos (fluxo PKCE) que chegam aqui com ?code=
  if (!tokenHash && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
    console.error("[auth/confirm] exchangeCodeForSession:", error.message);
    return NextResponse.redirect(new URL("/login?erro=link-expirado", url.origin));
  }

  if (!tokenHash) {
    return NextResponse.redirect(new URL("/login?erro=confirmacao", url.origin));
  }

  const requested = EMAIL_OTP_TYPES.includes(rawType as EmailOtpType)
    ? (rawType as EmailOtpType)
    : "email";

  // `email` e `signup` aceitam o mesmo token de confirmação de cadastro; tentamos as
  // duas variantes porque o template do Supabase pode gerar o link com uma ou outra.
  const typesToTry: EmailOtpType[] =
    requested === "signup" ? ["signup", "email"] : requested === "email" ? ["email", "signup"] : [requested];

  let lastError = "";
  for (const type of typesToTry) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      return NextResponse.redirect(new URL(next, url.origin));
    }
    lastError = error.message;
  }

  console.error("[auth/confirm] verifyOtp:", lastError);

  const expired = /expired|invalid|used/i.test(lastError);
  return NextResponse.redirect(
    new URL(expired ? "/login?erro=link-expirado" : "/login?erro=confirmacao", url.origin),
  );
}
