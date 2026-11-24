import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { insertMemoryNode, loadGraph } from "@/lib/memory";
import { EMOTION_REGION_IDS } from "@/lib/emotions";

export const dynamic = "force-dynamic";

const createNodeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().max(20000).default(""),
  emotion: z.string().trim().max(60).optional(),
  emotion_region: z.enum(EMOTION_REGION_IDS as [string, ...string[]]).optional(),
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

  const created = await insertMemoryNode(viewer.user.id, parsed.data);
  if (!created.node) {
    return NextResponse.json({ error: created.error ?? "insert_failed" }, { status: 500 });
  }

  return NextResponse.json({ node: created.node }, { status: 201 });
}
