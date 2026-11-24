import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { telegramBotUsername, telegramToken } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/** Situação da conexão do usuário logado com o bot. */
export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data } = await admin
    .from("telegram_links")
    .select("telegram_username, created_at")
    .eq("user_id", viewer.user.id)
    .maybeSingle();

  const link = data as { telegram_username: string | null; created_at: string } | null;

  return NextResponse.json({
    bot: telegramBotUsername(),
    botConfigured: Boolean(telegramToken()),
    linked: Boolean(link),
    username: link?.telegram_username ?? null,
    linkedAt: link?.created_at ?? null,
  });
}

/** Gera um código de vinculação (15 minutos, uso único). */
export async function POST() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  // Códigos anteriores não usados deixam de valer.
  await admin.from("telegram_link_codes").delete().eq("user_id", viewer.user.id).is("used_at", null);

  const code = randomBytes(9).toString("base64url");
  const { error } = await admin.from("telegram_link_codes").insert({ code, user_id: viewer.user.id });

  if (error) {
    console.error("[telegram/link] insert", error.message);
    return NextResponse.json({ error: "link_code_failed" }, { status: 500 });
  }

  const bot = telegramBotUsername();

  return NextResponse.json(
    {
      code,
      command: `/vincular ${code}`,
      deepLink: `https://t.me/${bot}?start=${code}`,
      bot,
      expiresInMinutes: 15,
    },
    { status: 201 },
  );
}

/** Desconecta o Telegram da conta. */
export async function DELETE() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { error } = await admin.from("telegram_links").delete().eq("user_id", viewer.user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
