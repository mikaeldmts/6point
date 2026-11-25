import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { cancelAgendaEvent, updateAgendaEvent } from "@/lib/agenda";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  details: z.string().max(2000).nullable().optional(),
  starts_at: z.string().min(8).optional(),
  status: z.enum(["scheduled", "done", "cancelled"]).optional(),
  /** Marca que o aviso já foi visto no app (some o destaque do sino). */
  acknowledged: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const { acknowledged, ...patch } = parsed.data;
  const result = await updateAgendaEvent(viewer.user.id, id, {
    ...patch,
    ...(acknowledged === undefined
      ? {}
      : { acknowledged_at: acknowledged ? new Date().toISOString() : null }),
  });

  if (result.error === "not_found") return NextResponse.json({ error: result.error }, { status: 404 });
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });

  return NextResponse.json({ event: result.event });
}

export async function DELETE(_request: Request, { params }: Params) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const result = await cancelAgendaEvent(viewer.user.id, id);

  if (result.error === "not_found") return NextResponse.json({ error: result.error }, { status: 404 });
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });

  return NextResponse.json({ ok: true, event: result.event });
}
