import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSystemSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  subscription_price: z.number().min(0).max(100000).optional(),
  free_trial_enabled: z.boolean().optional(),
});

async function requireAdminApi() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!viewer.access.isAdmin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return null;
}

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  return NextResponse.json(await getSystemSettings());
}

export async function PATCH(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("system_settings")
    .upsert({ id: 1, ...parsed.data }, { onConflict: "id" })
    .select("subscription_price, free_trial_enabled")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({
    subscription_price: Number(data.subscription_price),
    free_trial_enabled: data.free_trial_enabled,
  });
}
