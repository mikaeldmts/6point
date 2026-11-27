import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import {
  createAgendaEvent,
  dispatchDueRemindersForUser,
  listAgendaEvents,
  saoPauloDay,
  shouldDispatchReminders,
} from "@/lib/agenda";
import { dispatchNudgeForUser } from "@/lib/nudges";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  title: z.string().trim().min(1).max(160),
  details: z.string().max(2000).optional().nullable(),
  starts_at: z.string().min(8),
});

/** Compromissos do usuário; a interface usa isso para o sino de notificações. */
export async function GET(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get("days")) || 14));
  const from = url.searchParams.get("from") ?? new Date(Date.now() - 86_400_000).toISOString();
  const to =
    url.searchParams.get("to") ?? new Date(Date.now() + days * 86_400_000).toISOString();

  const events = await listAgendaEvents(viewer.user.id, { from, to });

  // O sino abre a cada minuto no app: aproveitamos o mesmo poll para disparar
  // os lembretes do Telegram que venceram (sem cron dedicado, sem custo extra).
  if (shouldDispatchReminders(viewer.user.id)) {
    void dispatchDueRemindersForUser(viewer.user.id).catch((error) => {
      console.error(
        "[agenda] lembretes (sino) não enviados:",
        error instanceof Error ? error.message : error,
      );
    });
  }

  // Mesmo poll: se for a hora de um dos cutucões do dia, ele sai agora.
  void dispatchNudgeForUser(viewer.user.id).catch((error) => {
    console.error(
      "[nudge] pergunta do dia (sino) não enviada:",
      error instanceof Error ? error.message : error,
    );
  });

  return NextResponse.json(
    { events, today: saoPauloDay() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Criação manual (pelo app, sem passar pelo chat). */
export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const result = await createAgendaEvent(viewer.user.id, {
    ...parsed.data,
    source: "manual",
  });

  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ event: result.event, duplicate: Boolean(result.duplicate) });
}
