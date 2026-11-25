import { NextResponse } from "next/server";
import { getApiViewer } from "@/lib/auth";
import { activeAgents } from "@/lib/agent-activity";

export const dynamic = "force-dynamic";

/**
 * Agentes de IA trabalhando agora (chamado pela interface enquanto o chat está
 * ocupado). O estado é do processo: some sozinho quando o trabalho termina.
 */
export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  return NextResponse.json(
    { agents: activeAgents(), now: Date.now() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
