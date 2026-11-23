import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadGraph } from "@/lib/memory";

export const dynamic = "force-dynamic";

const createNodeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().max(20000).default(""),
});

export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const graph = await loadGraph(viewer.user.id);
  return NextResponse.json(graph);
}

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = createNodeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("memory_nodes")
    .insert({
      user_id: viewer.user.id,
      title: parsed.data.title,
      content: parsed.data.content,
    })
    .select("id, title, content, created_at, updated_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ node: data }, { status: 201 });
}
