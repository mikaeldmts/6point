import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const errorCode = url.searchParams.get("error_code") ?? url.searchParams.get("error");
  const nextParam = url.searchParams.get("next") ?? "/auth/confirmado";
  const next =
    nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/auth/confirmado";

  // A Supabase devolve ?error=access_denied&error_code=otp_expired quando o token
  // já foi usado/expirado; não adianta tentar trocar o code.
  if (errorCode) {
    const expired = /otp_expired|expired|access_denied/i.test(errorCode);
    return NextResponse.redirect(
      new URL(expired ? "/login?erro=link-expirado" : "/login?erro=confirmacao", url.origin),
    );
  }

  if (code) {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return NextResponse.redirect(new URL("/login?erro=confirmacao", url.origin));
    }

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(next, url.origin));
    }

    console.error("[auth/callback] exchangeCodeForSession:", error.message);

    // O `code` só é emitido depois que a Supabase já confirmou o e-mail. Se a troca
    // falhou, a conta está confirmada e o que faltou foi abrir a sessão neste
    // navegador — o caso clássico é clicar no link dentro de outro navegador/aparelho
    // (o fluxo PKCE depende do cookie criado no navegador do cadastro, e o Gmail no
    // celular abre o link no navegador embutido dele). Em vez de dizer que a
    // confirmação falhou, levamos para a página de confirmação com o aviso de entrar
    // com e-mail e senha.
    return NextResponse.redirect(new URL(`${next}?manual=1`, url.origin));
  }

  return NextResponse.redirect(new URL("/login?erro=confirmacao", url.origin));
}
