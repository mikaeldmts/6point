import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSystemSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * Cadastro sem confirmação por e-mail.
 *
 * O admin pode fechar o cadastro em system_settings.allow_signups. Quando aberto,
 * a conta é criada já confirmada (`email_confirm: true`) e o cliente entra com
 * `signInWithPassword` em seguida — nenhum link de confirmação é enviado.
 *
 * Respostas:
 *   200 { ok: true }                       conta criada
 *   400 { error: "invalid_body" }
 *   403 { error: "signups_disabled" }      admin desativou novos cadastros
 *   409 { error: "already_registered" }
 *   429 { error: "rate_limited" }
 */
const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(72),
});

/** Limite simples por e-mail (melhor esforço: cada instância tem sua memória). */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const attempts = new Map<string, number[]>();

function allowAttempt(email: string) {
  const now = Date.now();
  const recent = (attempts.get(email) ?? []).filter((at) => now - at < WINDOW_MS);

  if (recent.length >= MAX_PER_WINDOW) {
    attempts.set(email, recent);
    return false;
  }

  recent.push(now);
  attempts.set(email, recent);
  return true;
}

export async function POST(request: Request) {
  const settings = await getSystemSettings();
  if (!settings.allow_signups) {
    return NextResponse.json({ error: "signups_disabled" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const { email, password } = parsed.data;

  if (!allowAttempt(email)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }

  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error) {
    const raw = error.message ?? "";
    if (/already|exists|registered/i.test(raw)) {
      return NextResponse.json({ error: "already_registered" }, { status: 409 });
    }
    if (/disabled|signups? not allowed/i.test(raw)) {
      return NextResponse.json({ error: "signups_disabled" }, { status: 403 });
    }

    console.error("[auth/signup] createUser:", raw);
    return NextResponse.json({ error: "signup_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
