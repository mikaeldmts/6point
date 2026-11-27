import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { getNotificationPrefs, setNotificationPrefs } from "@/lib/notification-prefs";
import { pushConfigured } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  reminders: z.boolean().optional(),
  nudges: z.boolean().optional(),
});

/** Preferências + se este usuário tem algum dispositivo registrado para push. */
export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const prefs = await getNotificationPrefs(viewer.user.id);

  let devices = 0;
  try {
    const admin = createAdminClient();
    const { count } = await admin
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", viewer.user.id);
    devices = count ?? 0;
  } catch {
    devices = 0;
  }

  return NextResponse.json(
    { prefs, push: { configured: pushConfigured(), devices } },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Liga/desliga lembretes e pergunta do dia. Vale para todos os aparelhos. */
export async function PATCH(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  try {
    const prefs = await setNotificationPrefs(viewer.user.id, parsed.data);
    return NextResponse.json({ prefs });
  } catch (error) {
    console.error("[api/notifications] falha ao salvar:", error);
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }
}
