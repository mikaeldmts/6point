import { createAdminClient } from "@/lib/supabase/admin";
import { AGENDA_RULES } from "@/lib/agenda";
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

/**
 * Orçamento do system prompt.
 *
 * O grafo inteiro ia em cada mensagem: com centenas de nós isso sozinho
 * consumia boa parte da cota diária gratuita e era a maior causa dos 429.
 * Agora a IA recebe os nós mais recentes (o resto continua acessível pelas
 * ferramentas de busca/lista), com conteúdo e conexões truncados.
 */
const PROMPT_NODE_LIMIT = 60;
const PROMPT_CONTENT_LIMIT = 480;
const PROMPT_LINK_LIMIT = 5;
const PROMPT_CHAR_BUDGET = 14_000;

function nodeTimestamp(node: MemoryNode) {
  return node.updated_at ?? node.created_at ?? "";
}

/**
 * Serializa o grafo para o system prompt — memória total continua valendo para
 * o mapa e para as ferramentas; aqui vai o recorte que o modelo precisa agora.
 */
export function buildMemoryContext(nodes: MemoryNode[], edges: MemoryEdge[]) {
  if (nodes.length === 0) {
    return "MAPA NEURAL DO USUÁRIO: vazio. Nenhum nó criado ainda.";
  }

  const ordered = [...nodes].sort((a, b) => nodeTimestamp(b).localeCompare(nodeTimestamp(a)));
  const selected = ordered.slice(0, PROMPT_NODE_LIMIT);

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

  const rows: string[] = [];
  let used = 0;

  for (const node of selected) {
    if (used > PROMPT_CHAR_BUDGET) break;

    const content =
      node.content.length > PROMPT_CONTENT_LIMIT
        ? `${node.content.slice(0, PROMPT_CONTENT_LIMIT)}… [truncado]`
        : node.content;
    const links = (connections.get(node.id) ?? []).slice(0, PROMPT_LINK_LIMIT);
    const region = nodeRegion(node);

    const row = [
      `- id: ${node.id}`,
      `  título: ${node.title}`,
      `  conteúdo: ${content || "(vazio)"}`,
      `  sentimento: ${node.emotion ?? "não classificado"}`,
      `  região cerebral: ${region.id} — ${region.label} (${region.area})`,
      `  conexões: ${links.length ? links.join(" | ") : "nenhuma"}`,
    ].join("\n");

    rows.push(row);
    used += row.length;
  }

  const hidden = nodes.length - rows.length;
  const hiddenNote =
    hidden > 0
      ? `Mostrando os ${rows.length} nós mais recentes; os outros ${hidden} continuam no mapa e podem ser encontrados com search_memory ou list_memory_nodes.`
      : "Este é o cérebro completo do usuário.";

  return [
    `MAPA NEURAL DO USUÁRIO — ${rows.length} nós listados de ${nodes.length}, ${edges.length} conexões.`,
    `${hiddenNote} Use essas informações como memória permanente.`,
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
- O catálogo abaixo mostra só exemplos de cada região: qualquer sentimento da mesma família vale, desde que a região corresponda.

REGIÕES E SENTIMENTOS MAPEADOS (use os ids exatos da esquerda):
${emotionCatalogForPrompt()}

${AGENDA_RULES}

COMO RESPONDER (VALE MAIS QUE O RESTO DO FORMATO):
- Seja direto. Responda só o que foi perguntado, na menor resposta que resolve — uma a três frases por padrão, no máximo um parágrafo curto.
- Escreva mais (lista, passo a passo, análise longa, comparação, exemplo) apenas quando o usuário pedir detalhes, plano, revisão ou quando sem estrutura a resposta fica inútil.
- Comece pela resposta: nada de "claro", "com certeza", "boa pergunta" como introdução.
- Não repita o pedido do usuário, não narre o que você fez e não resuma a própria resposta.
- Não termine com oferta genérica ("quer que eu…"). Só sugira um próximo passo concreto quando ele for óbvio e curto.
- Se o pedido estiver vago ou faltar informação, faça UMA pergunta curta em vez de supor e escrever muito.
- Ao salvar ou conectar memória, avise em no máximo uma frase.
- Em pedido grande por natureza, entregue o essencial primeiro e pergunte se a pessoa quer aprofundar.

Formatação: Markdown simples; títulos, listas e tabelas só quando ajudarem de verdade.`;
}

export { nodeRegion };
