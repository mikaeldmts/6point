import { NextResponse } from "next/server";
import { dispatchDueReminders, saoPauloDay } from "@/lib/agenda";
import { dispatchDueNudges } from "@/lib/nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Dispara o que venceu: resumo do dia (08:00 SP), "1 hora antes" dos
 * compromissos e a pergunta do dia ("gostaria de anotar algo hoje?").
 *
 * Principal chamador é o cron da Vercel (vercel.json), que já envia
 * `Authorization: Bearer $CRON_SECRET`. Também aceita `AGENDA_CRON_SECRET`
 * via header `x-cron-secret` ou query `?secret=`.
 *
 * Os avisos saem pelo Telegram (conta vinculada) e/ou push do navegador —
 * nenhum dos dois é obrigatório, então a rota não exige Telegram configurado.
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

  const [reminders, nudges] = await Promise.all([
    dispatchDueReminders(),
    dispatchDueNudges().catch((error) => {
      console.error(
        "[nudge] pergunta do dia não enviada:",
        error instanceof Error ? error.message : error,
      );
      return { sent: 0, skipped: 0 };
    }),
  ]);

  return NextResponse.json({
    day: saoPauloDay(),
    sent: reminders.sent,
    failed: reminders.failed,
    nudges: nudges.sent,
  });
}

export async function POST(request: Request) {
  return run(request);
}

export async function GET(request: Request) {
  return run(request);
}
