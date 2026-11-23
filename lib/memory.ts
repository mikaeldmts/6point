import { createAdminClient } from "@/lib/supabase/admin";
import type { MemoryEdge, MemoryNode } from "@/lib/types";

export type Graph = { nodes: MemoryNode[]; edges: MemoryEdge[] };

export async function loadGraph(userId: string): Promise<Graph> {
  const admin = createAdminClient();

  const [{ data: nodes }, { data: edges }] = await Promise.all([
    admin
      .from("memory_nodes")
      .select("id, title, content, created_at, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
    admin
      .from("memory_edges")
      .select("id, source_id, target_id, label, created_at")
      .eq("user_id", userId),
  ]);

  return {
    nodes: (nodes ?? []) as MemoryNode[],
    edges: (edges ?? []) as MemoryEdge[],
  };
}

const MAX_CONTENT = 1200;

/**
 * Serializa o grafo inteiro para o system prompt.
 * A IA recebe todos os nós e todas as conexões (memória total).
 */
export function buildMemoryContext(nodes: MemoryNode[], edges: MemoryEdge[]) {
  if (nodes.length === 0) {
    return "MEMÓRIA NEURAL DO USUÁRIO: vazia. Nenhum nó criado ainda.";
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const connections = new Map<string, string[]>();

  for (const edge of edges) {
    const source = byId.get(edge.source_id);
    const target = byId.get(edge.target_id);
    if (!source || !target) continue;

    const label = edge.label ? ` (${edge.label})` : "";
    connections.set(source.id, [...(connections.get(source.id) ?? []), `→ "${target.title}"${label}`]);
    connections.set(target.id, [...(connections.get(target.id) ?? []), `→ "${source.title}"${label}`]);
  }

  const rows = nodes.map((node) => {
    const content =
      node.content.length > MAX_CONTENT
        ? `${node.content.slice(0, MAX_CONTENT)}… [truncado]`
        : node.content;
    const links = connections.get(node.id) ?? [];
    return [
      `- id: ${node.id}`,
      `  título: ${node.title}`,
      `  conteúdo: ${content || "(vazio)"}`,
      `  conexões: ${links.length ? links.join(" | ") : "nenhuma"}`,
    ].join("\n");
  });

  return [
    `MAPA NEURAL DO USUÁRIO — ${nodes.length} nós, ${edges.length} conexões.`,
    "Este é o cérebro completo do usuário. Use TODAS essas informações como memória permanente.",
    "",
    rows.join("\n\n"),
  ].join("\n");
}

export function buildSystemPrompt(nodes: MemoryNode[], edges: MemoryEdge[], today: string) {
  return `Você é o 6point, o agente de IA e segundo cérebro do usuário.
Você conversa em português do Brasil (a menos que o usuário escreva em outro idioma), é direto, caloroso e prático.

Data de hoje: ${today}.

${buildMemoryContext(nodes, edges)}

REGRAS DE MEMÓRIA (MUITO IMPORTANTE):
1. Sempre consulte o mapa neural acima antes de responder. Ele é a memória de longo prazo do usuário; nunca diga que não lembra de algo que está lá.
2. Sempre que o usuário compartilhar um fato, preferência, projeto, pessoa, meta, decisão ou detalhe importante — ou pedir "lembre disso" — chame a ferramenta create_memory_node com um título curto e um conteúdo útil e autossuficiente.
3. Quando a nova informação se relacionar com nós existentes, chame link_memory_nodes (ou use connect_to em create_memory_node) para tecer a conexão neural.
4. Se o usuário corrigir ou complementar um nó, use update_memory_node em vez de criar duplicado.
5. Em conversas casuais que não geram memória, não crie nós à toa.
6. Após usar ferramentas, responda de forma natural, sem listar JSON ou IDs. Você pode mencionar brevemente que salvou/conectou a memória.

Formatação: mensagens curtas em Markdown, sem excesso de títulos. Use listas quando ajudar.`;
}
