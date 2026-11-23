import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const createEdgeSchema = z.object({
  source_id: z.string().uuid(),
  target_id: z.string().uuid(),
  label: z.string().trim().max(80).nullish(),
});

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = createEdgeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  if (parsed.data.source_id === parsed.data.target_id) {
    return NextResponse.json({ error: "self_link" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: owned } = await admin
    .from("memory_nodes")
    .select("id")
    .eq("user_id", viewer.user.id)
    .in("id", [parsed.data.source_id, parsed.data.target_id]);

  if (!owned || owned.length !== 2) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { data, error } = await admin
    .from("memory_edges")
    .upsert(
      {
        user_id: viewer.user.id,
        source_id: parsed.data.source_id,
        target_id: parsed.data.target_id,
        label: parsed.data.label ?? null,
      },
      { onConflict: "user_id,source_id,target_id" },
    )
    .select("id, source_id, target_id, label, created_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ edge: data }, { status: 201 });
}
