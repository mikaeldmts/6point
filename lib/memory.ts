import { createAdminClient } from "@/lib/supabase/admin";
import type { MemoryEdge, MemoryNode } from "@/lib/types";
import {
  emotionCatalogForPrompt,
  nodeRegion,
  regionById,
  regionForEmotion,
  regionForText,
} from "@/lib/emotions";

export type Graph = { nodes: MemoryNode[]; edges: MemoryEdge[] };

const RICH_NODE_COLUMNS = "id, title, content, emotion, emotion_region, created_at, updated_at";
const BASIC_NODE_COLUMNS = "id, title, content, created_at, updated_at";

export async function loadGraph(userId: string): Promise<Graph> {
  const admin = createAdminClient();

  const loadNodes = async (columns: string) =>
    admin
      .from("memory_nodes")
      .select(columns)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

  // Bancos criados antes do mapa emocional não têm as colunas de energia:
  // nesse caso o app continua funcionando (a região cai no fallback local).
  let nodesResult = await loadNodes(RICH_NODE_COLUMNS);
  if (nodesResult.error) {
    nodesResult = await loadNodes(BASIC_NODE_COLUMNS);
  }

  const { data: edges } = await admin
    .from("memory_edges")
    .select("id, source_id, target_id, label, created_at")
    .eq("user_id", userId);

  return {
    nodes: (nodesResult.data ?? []) as unknown as MemoryNode[],
    edges: (edges ?? []) as MemoryEdge[],
  };
}

export type MemoryMutationResult = { node?: MemoryNode; error?: string };

export type MemoryNodeInput = {
  title: string;
  content: string;
  emotion?: string | null;
  emotion_region?: string | null;
};

function resolveRegion(input: MemoryNodeInput) {
  // O sentimento é a fonte da verdade: se a região enviada pela IA divergir do
  // sentimento, a cor e o lugar do nó seguem o sentimento.
  return (
    regionForEmotion(input.emotion) ??
    regionById(input.emotion_region) ??
    regionForText(`${input.title} ${input.content}`)
  );
}

/** Cria um nó preservando o sentimento; se o banco ainda não tem as colunas, salva sem elas. */
export async function insertMemoryNode(
  userId: string,
  input: MemoryNodeInput,
): Promise<MemoryMutationResult> {
  const admin = createAdminClient();
  const region = resolveRegion(input);

  const { data, error } = await admin
    .from("memory_nodes")
    .insert({
      user_id: userId,
      title: input.title,
      content: input.content,
      emotion: input.emotion ?? null,
      emotion_region: region?.id ?? null,
    })
    .select(RICH_NODE_COLUMNS)
    .single();

  if (!error && data) return { node: data as unknown as MemoryNode };

  const fallback = await admin
    .from("memory_nodes")
    .insert({ user_id: userId, title: input.title, content: input.content })
    .select(BASIC_NODE_COLUMNS)
    .single();

  if (fallback.error || !fallback.data) {
    return { error: fallback.error?.message ?? error?.message ?? "insert_failed" };
  }
  return { node: fallback.data as unknown as MemoryNode };
}

export type MemoryNodePatch = {
  title?: string;
  content?: string;
  emotion?: string | null;
  emotion_region?: string | null;
};

/** Atualiza um nó; se as colunas de energia não existirem, ignora apenas esses campos. */
export async function updateMemoryNode(
  userId: string,
  nodeId: string,
  patch: MemoryNodePatch,
): Promise<MemoryMutationResult> {
  const admin = createAdminClient();
  const base: Record<string, string> = {};
  if (patch.title) base.title = patch.title;
  if (patch.content) base.content = patch.content;

  const region = resolveRegion({
    title: patch.title ?? "",
    content: patch.content ?? "",
    emotion: patch.emotion,
    emotion_region: patch.emotion_region,
  });

  const rich: Record<string, string | null> = { ...base };
  if (patch.emotion !== undefined) rich.emotion = patch.emotion;
  if (patch.emotion_region !== undefined || patch.emotion !== undefined) {
    rich.emotion_region = region?.id ?? null;
  }

  if (Object.keys(rich).length === 0) return { error: "nothing_to_update" };

  const { data, error } = await admin
    .from("memory_nodes")
    .update(rich)
    .eq("id", nodeId)
    .eq("user_id", userId)
    .select("id, title, emotion, emotion_region")
    .maybeSingle();

  if (!error) return { node: data as unknown as MemoryNode };

  if (Object.keys(base).length === 0) return { error: error.message };

  const fallback = await admin
    .from("memory_nodes")
    .update(base)
    .eq("id", nodeId)
    .eq("user_id", userId)
    .select("id, title")
    .maybeSingle();

  if (fallback.error) return { error: fallback.error.message };
  return { node: fallback.data as unknown as MemoryNode };
}

const MAX_CONTENT = 1200;

/**
 * Serializa o grafo inteiro para o system prompt.
 * A IA recebe todos os nós, suas energias e todas as conexões (memória total).
 */
export function buildMemoryContext(nodes: MemoryNode[], edges: MemoryEdge[]) {
  if (nodes.length === 0) {
    return "MAPA NEURAL DO USUÁRIO: vazio. Nenhum nó criado ainda.";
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
    const region = nodeRegion(node);

    return [
      `- id: ${node.id}`,
      `  título: ${node.title}`,
      `  conteúdo: ${content || "(vazio)"}`,
      `  sentimento: ${node.emotion ?? "não classificado"}`,
      `  região cerebral: ${region.id} — ${region.label} (${region.area})`,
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
7. Use delete_memory_node somente quando o usuário pedir explicitamente para esquecer, apagar ou remover um assunto. Diga o que foi esquecido; nunca apague memórias por iniciativa própria.
8. Se dois nós tratarem do mesmo assunto, use merge_memory_nodes para somar o conteúdo e transferir as conexões, em vez de deixar duplicatas.
9. Use list_memory_nodes (com region opcional) para revisar o mapa antes de organizar conexões, resumir a memória ou apontar padrões.

ENERGIA EMOCIONAL (TÃO IMPORTANTE QUANTO A MEMÓRIA):
O cérebro do 6point é organizado por sentimento. Todo assunto tem uma energia, mesmo quando ainda não está conectado a nenhum outro assunto. Essa energia define em qual região cerebral o nó vai morar e qual cor terá no mapa.

Ao criar um nó você é OBRIGADO a escolher dois campos:
- emotion: o sentimento exato do assunto, em minúsculas, escolhido do catálogo abaixo (ex.: "saudade", "orgulho", "preocupação").
- emotion_region: o id da região correspondente ao sentimento (ex.: "saudade", "confianca", "ansiedade").

Como escolher a energia:
- Leia o que o usuário contou e identifique o que aquilo desperta nele (ou o tom emocional do fato), não apenas palavras soltas.
- Escolha a emoção DOMINANTE do assunto, não a primeira palavra parecida: uma dívida com o prazo apertado é "ansiedade", não "interesse"; uma lembrança de alguém que morreu é "saudade" ou "luto", não "amor".
- Um projeto novo pode ser "esperança" ou "curiosidade"; uma dívida pode ser "ansiedade"; uma pessoa querida pode ser "amor"; uma conquista, "orgulho"; uma perda, "tristeza" ou "saudade".
- Se o assunto for neutro/informativo, use "interesse" (curiosidade) em vez de inventar emoção forte.
- O emotion_region PRECISA ser a região que contém o emotion escolhido no catálogo. Nunca emparelhe um sentimento com uma região de outra família emocional.
- Distribua: não mande todos os assuntos para a mesma região. Família e pessoas → amor; trabalho, estudo e descoberta → curiosidade ou confiança; pressão e prazos → ansiedade; planos e futuro → esperança; passado e lembranças → saudade; descanso → calma; humor → humor; erros e culpa → vergonha.
- Quando o assunto for um fato da vida (pessoa, projeto, viagem, trabalho, saúde, casa, dinheiro), nomeie o sentimento que ele carrega hoje, não o gênero do fato.
- Se o usuário relatar uma mudança de sentimento sobre um assunto já salvo, atualize o nó com update_memory_node informando o novo emotion/emotion_region — o nó se muda de região no cérebro.
- Nunca invente sentimentos fora do catálogo e nunca deixe de preencher os dois campos.

REGIÕES E SENTIMENTOS MAPEADOS (use os ids exatos da esquerda):
${emotionCatalogForPrompt()}

Formatação: mensagens curtas em Markdown, sem excesso de títulos. Use listas quando ajudar.`;
}

export { nodeRegion };
