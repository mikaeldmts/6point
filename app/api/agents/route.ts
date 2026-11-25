import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { activeAgents } from "@/lib/agent-activity";

export const dynamic = "force-dynamic";

/**
 * Agentes de IA trabalhando agora (chamado pela interface enquanto o chat está
 * ocupado). O estado é do processo: some sozinho quando o trabalho termina.
 */
export async function GET() {
  // Autenticação leve: a interface consulta esta rota a cada 800 ms enquanto o
  // chat trabalha, e uma leitura só precisa saber que existe sessão.
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  return NextResponse.json(
    { agents: activeAgents(), now: Date.now() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
