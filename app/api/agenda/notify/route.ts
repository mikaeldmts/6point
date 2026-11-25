import { NextResponse } from "next/server";
import {
  agendaRemindersForDay,
  markTelegramNotified,
  reminderMessage,
  saoPauloDay,
} from "@/lib/agenda";
import { sendTelegramMessage, telegramToken } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Lembretes do dia pelo Telegram.
 *
 * Chame uma vez por dia (ex.: 08:00 de São Paulo) por um cron:
 *   curl -X POST https://seu-app/api/agenda/notify -H "Authorization: Bearer $AGENDA_CRON_SECRET"
 * O segredo vem de `AGENDA_CRON_SECRET` (ou `CRON_SECRET`, que a Vercel já envia
 * como Bearer). Sem segredo configurado, a rota fica desligada.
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

  const day = saoPauloDay();
  const reminders = await agendaRemindersForDay(day);
  const sent: string[] = [];
  const failed: string[] = [];

  for (const event of reminders) {
    try {
      await sendTelegramMessage(event.telegram_chat_id, reminderMessage(event, day));
      sent.push(event.id);
    } catch (error) {
      console.error(
        `[agenda] lembrete ${event.id} não enviado:`,
        error instanceof Error ? error.message : error,
      );
      failed.push(event.id);
    }
  }

  await markTelegramNotified(sent);

  return NextResponse.json({ day, pending: reminders.length, sent: sent.length, failed });
}

export async function POST(request: Request) {
  return run(request);
}

export async function GET(request: Request) {
  return run(request);
}
