import { NextResponse } from "next/server";
import { dispatchDueReminders, saoPauloDay } from "@/lib/agenda";
import { telegramToken } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Dispara os lembretes que venceram: resumo do dia (08:00 SP) e "1 hora antes".
 *
 * Principal chamador é o cron da Vercel (vercel.json), que já envia
 * `Authorization: Bearer $CRON_SECRET`. Também aceita `AGENDA_CRON_SECRET`
 * via header `x-cron-secret` ou query `?secret=`. Sem segredo configurado,
 * a rota fica desligada — os lembretes continuam chegando pelos gatilhos de
 * atividade (chat, sino do app, bot do Telegram).
 */
function authorized(request: Request) {
  const expected = process.env.AGENDA_CRON_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  if (!expected) return false;

  const header = request.headers.get("authorization") ?? "";
  const bearer = header.replace(/^Bearer\s+/i, "").trim();
  const custom = request.headers.get("x-cron-secret")?.trim();
  const query = new URL(request.url).searchParams.get("secret")?.trim();

  return [bearer, custom, query].some((value) => value === expected);
}

async function run(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!telegramToken()) {
    return NextResponse.json({ error: "telegram_not_configured" }, { status: 503 });
  }

  const result = await dispatchDueReminders();

  return NextResponse.json({ day: saoPauloDay(), sent: result.sent, failed: result.failed });
}

export async function POST(request: Request) {
  return run(request);
}

export async function GET(request: Request) {
  return run(request);
}
