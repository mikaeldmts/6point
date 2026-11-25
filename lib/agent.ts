import { generateText, stepCountIs, tool, type ModelMessage } from "ai";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildSystemPrompt,
  insertMemoryNode,
  loadGraph,
  updateMemoryNode,
} from "@/lib/memory";
import { EMOTION_REGION_IDS, nodeRegion } from "@/lib/emotions";
import { GROQ_MODEL, withAiFallback } from "@/lib/ai";
import { addTokens } from "@/lib/ai-budget";
import { delegateForPrompt, delegationSystemBlock } from "@/lib/ai-orchestrator";

export const AGENT_MODEL = GROQ_MODEL;
export const AGENT_MAX_STEPS = 5;
/**
 * Teto de tokens da resposta. Sem teto, uma resposta longa consome a cota
 * diária inteira de uma chave de uma vez; com teto, o gasto fica previsível.
 */
export const AGENT_MAX_OUTPUT_TOKENS = 900;
/** Quantas mensagens da conversa entram no contexto do agente. */
export const AGENT_CONTEXT_MESSAGES = 14;

/**
 * Canal de onde a mensagem chegou. O cérebro, as ferramentas e a regra de acesso
 * são os mesmos; só muda o formato da resposta (o Telegram não renderiza Markdown).
 */
export type AgentChannel = "web" | "telegram";

const CHANNEL_NOTES: Record<AgentChannel, string> = {
  web: "",
  telegram:
    "\n\nCANAL: você está respondendo pelo Telegram. Escreva em texto simples — sem **negrito**, sem # títulos, sem tabelas — porque esses marcadores aparecem crus no chat. Prefira respostas curtas (até ~6 parágrafos) e listas usando \"- \".",
};

export function agentToday() {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "full",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}

function makeTools(userId: string) {
  const admin = createAdminClient();

  async function connect(sourceId: string, targetIds: string[]) {
    const ids = [...new Set(targetIds)].filter((id) => id && id !== sourceId);
    if (ids.length === 0) return [];

    const { data: owned } = await admin
      .from("memory_nodes")
      .select("id")
      .eq("user_id", userId)
      .in("id", ids);

    const rows = (owned ?? []).map((row) => ({
      user_id: userId,
      source_id: sourceId,
      target_id: row.id as string,
      label: null,
    }));

    if (rows.length > 0) {
      await admin
        .from("memory_edges")
        .upsert(rows, { onConflict: "user_id,source_id,target_id", ignoreDuplicates: true });
    }

    return rows.map((row) => row.target_id);
  }

  return {
    create_memory_node: tool({
      description:
        "Cria um nó permanente na memória neural do usuário, numa região cerebral definida pelo sentimento do assunto. Use sempre que o usuário compartilhar um fato, preferência, projeto, pessoa, meta ou pedir para lembrar de algo. Título curto (3-8 palavras), conteúdo autossuficiente e SEMPRE o par emotion/emotion_region.",
      inputSchema: z.object({
        title: z.string().min(1).max(160).describe("Título curto e memorável do nó"),
        content: z
          .string()
          .min(1)
          .describe("Conteúdo completo e autossuficiente: o que, quem, quando, detalhes e contexto"),
        emotion: z
          .string()
          .min(1)
          .max(60)
          .describe(
            "Sentimento exato do assunto, minúsculo e retirado do catálogo do system prompt (ex.: 'saudade', 'orgulho', 'preocupação')",
          ),
        emotion_region: z
          .enum(EMOTION_REGION_IDS as [string, ...string[]])
          .describe("Região cerebral correspondente ao sentimento, usando o id exato do catálogo"),
        connect_to: z
          .array(z.string())
          .optional()
          .describe("IDs de nós existentes que devem se conectar a este novo nó"),
      }),
      execute: async ({ title, content, connect_to, emotion, emotion_region }) => {
        const created = await insertMemoryNode(userId, { title, content, emotion, emotion_region });
        if (!created.node) return { ok: false, error: created.error ?? "insert_failed" };

        const connected = await connect(created.node.id, connect_to ?? []);
        const region = nodeRegion(created.node);
        return {
          ok: true,
          node_id: created.node.id,
          title: created.node.title,
          emotion,
          region: region.id,
          region_label: region.label,
          connected_to: connected,
        };
      },
    }),

    update_memory_node: tool({
      description:
        "Atualiza título e/ou conteúdo de um nó existente. Use quando o usuário corrigir, complementar ou detalhar algo que já está na memória (evita duplicar nós).",
      inputSchema: z.object({
        node_id: z.string().describe("ID do nó (está listado no mapa neural)"),
        title: z.string().min(1).max(160).optional(),
        content: z.string().min(1).optional().describe("Novo conteúdo completo do nó"),
        emotion: z
          .string()
          .min(1)
          .max(60)
          .optional()
          .describe("Novo sentimento do assunto (catálogo), quando o tom emocional mudar"),
        emotion_region: z
          .enum(EMOTION_REGION_IDS as [string, ...string[]])
          .optional()
          .describe("Região cerebral do novo sentimento; o nó se muda de área no mapa"),
      }),
      execute: async ({ node_id, title, content, emotion, emotion_region }) => {
        if (!title && !content && !emotion && !emotion_region) {
          return { ok: false, error: "nothing_to_update" };
        }

        const result = await updateMemoryNode(userId, node_id, {
          title,
          content,
          ...(emotion ? { emotion } : {}),
          ...(emotion_region ? { emotion_region } : {}),
        });

        if (result.error) return { ok: false, error: result.error };
        if (!result.node) return { ok: false, error: "node_not_found" };

        const node = result.node as {
          id: string;
          title: string;
          emotion?: string | null;
          emotion_region?: string | null;
        };
        const region = nodeRegion({ id: node.id, emotion: node.emotion, emotion_region: node.emotion_region });
        return {
          ok: true,
          node_id: node.id,
          title: node.title,
          emotion: node.emotion ?? null,
          region: region.id,
          region_label: region.label,
        };
      },
    }),

    link_memory_nodes: tool({
      description:
        "Cria (ou reforça) uma conexão neural entre dois nós existentes. Use quando duas ideias se relacionarem.",
      inputSchema: z.object({
        source_id: z.string().describe("ID do primeiro nó"),
        target_id: z.string().describe("ID do segundo nó"),
        label: z.string().max(80).optional().describe("Rótulo curto da relação, ex: 'trabalho', 'família'"),
      }),
      execute: async ({ source_id, target_id, label }) => {
        if (source_id === target_id) return { ok: false, error: "self_link" };

        const { data: owned } = await admin
          .from("memory_nodes")
          .select("id")
          .eq("user_id", userId)
          .in("id", [source_id, target_id]);

        if (!owned || owned.length !== 2) return { ok: false, error: "node_not_found" };

        const { data, error } = await admin
          .from("memory_edges")
          .upsert(
            { user_id: userId, source_id, target_id, label: label ?? null },
            { onConflict: "user_id,source_id,target_id" },
          )
          .select("id")
          .single();

        if (error) return { ok: false, error: error.message };
        return { ok: true, edge_id: data.id };
      },
    }),

    list_memory_nodes: tool({
      description:
        "Lista os nós mais recentes da memória, opcionalmente filtrando por região cerebral. Use para revisar o mapa antes de organizar conexões, resumir a memória ou procurar padrões.",
      inputSchema: z.object({
        region: z
          .enum(EMOTION_REGION_IDS as [string, ...string[]])
          .optional()
          .describe("Região cerebral para filtrar (id exato do catálogo)"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Quantidade máxima de nós a devolver (padrão 25)"),
      }),
      execute: async ({ region, limit }) => {
        const { data } = await admin
          .from("memory_nodes")
          .select("id, title, emotion, emotion_region, updated_at")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(200);

        const nodes = (data ?? []).map((node) => ({
          id: node.id as string,
          title: node.title as string,
          emotion: (node.emotion as string | null) ?? null,
          updated_at: (node.updated_at as string | null) ?? null,
          region: nodeRegion({
            id: node.id as string,
            emotion: node.emotion as string | null,
            emotion_region: node.emotion_region as string | null,
          }),
        }));

        const filtered = region ? nodes.filter((node) => node.region.id === region) : nodes;
        const picked = filtered.slice(0, limit ?? 25);

        return {
          count: filtered.length,
          nodes: picked.map((node) => ({
            id: node.id,
            title: node.title,
            emotion: node.emotion,
            region: node.region.id,
            region_label: node.region.label,
            updated_at: node.updated_at,
          })),
        };
      },
    }),

    merge_memory_nodes: tool({
      description:
        "Mescla dois nós que falam do mesmo assunto: o conteúdo do source é incorporado ao target, as conexões são transferidas e o source é removido. Use para eliminar duplicatas ou unir dois nós do mesmo tema.",
      inputSchema: z.object({
        source_id: z.string().describe("ID do nó que será absorvido e removido"),
        target_id: z.string().describe("ID do nó que permanece e recebe o conteúdo"),
        title: z.string().min(1).max(160).optional().describe("Novo título para o nó que permanece"),
      }),
      execute: async ({ source_id, target_id, title }) => {
        if (source_id === target_id) return { ok: false, error: "same_node" };

        const { data: rows } = await admin
          .from("memory_nodes")
          .select("id, title, content")
          .eq("user_id", userId)
          .in("id", [source_id, target_id]);

        const source = (rows ?? []).find((row) => row.id === source_id);
        const target = (rows ?? []).find((row) => row.id === target_id);
        if (!source || !target) return { ok: false, error: "node_not_found" };

        const mergedContent = [target.content, "", `— ${source.title}`, source.content]
          .filter((part) => part !== null && part !== undefined)
          .join("\n")
          .slice(0, 20000);

        const { error: updateError } = await admin
          .from("memory_nodes")
          .update({ content: mergedContent, ...(title ? { title } : {}) })
          .eq("id", target_id)
          .eq("user_id", userId);
        if (updateError) return { ok: false, error: updateError.message };

        const { data: sourceEdges } = await admin
          .from("memory_edges")
          .select("source_id, target_id, label")
          .eq("user_id", userId)
          .or(`source_id.eq.${source_id},target_id.eq.${source_id}`);

        const otherIds = new Map<string, string | null>();
        for (const edge of sourceEdges ?? []) {
          const other = edge.source_id === source_id ? edge.target_id : edge.source_id;
          if (other && other !== target_id) otherIds.set(other, edge.label ?? null);
        }

        await admin.from("memory_edges").delete().eq("user_id", userId).eq("source_id", source_id);
        await admin.from("memory_edges").delete().eq("user_id", userId).eq("target_id", source_id);

        if (otherIds.size > 0) {
          await admin.from("memory_edges").upsert(
            [...otherIds.entries()].map(([otherId, label]) => ({
              user_id: userId,
              source_id: target_id,
              target_id: otherId,
              label,
            })),
            { onConflict: "user_id,source_id,target_id", ignoreDuplicates: true },
          );
        }

        const { error: deleteError } = await admin
          .from("memory_nodes")
          .delete()
          .eq("id", source_id)
          .eq("user_id", userId);
        if (deleteError) return { ok: false, error: deleteError.message };

        return {
          ok: true,
          kept_id: target_id,
          kept_title: title ?? target.title,
          removed_title: source.title,
          connected_to: [...otherIds.keys()],
        };
      },
    }),

    delete_memory_node: tool({
      description:
        "Remove permanentemente um nó e todas as suas conexões. Use somente quando o usuário pedir para esquecer, apagar ou remover um assunto; nunca apague por iniciativa própria.",
      inputSchema: z.object({
        node_id: z.string().describe("ID do nó (listado no mapa neural)"),
        reason: z.string().max(200).optional().describe("Motivo do esquecimento, para o registro"),
      }),
      execute: async ({ node_id }) => {
        const { data: node } = await admin
          .from("memory_nodes")
          .select("id, title")
          .eq("id", node_id)
          .eq("user_id", userId)
          .maybeSingle();

        if (!node) return { ok: false, error: "node_not_found" };

        await admin.from("memory_edges").delete().eq("user_id", userId).eq("source_id", node_id);
        await admin.from("memory_edges").delete().eq("user_id", userId).eq("target_id", node_id);

        const { error } = await admin
          .from("memory_nodes")
          .delete()
          .eq("id", node_id)
          .eq("user_id", userId);
        if (error) return { ok: false, error: error.message };

        return { ok: true, deleted_id: node_id, title: node.title };
      },
    }),

    search_memory: tool({
      description:
        "Busca textual nos nós de memória do usuário. Use quando precisar encontrar um nó específico antes de atualizar/conectar.",
      inputSchema: z.object({
        query: z.string().min(1).describe("Texto a procurar em títulos e conteúdos"),
      }),
      execute: async ({ query }) => {
        const term = query.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
        if (!term) return { count: 0, nodes: [] };
        const { data } = await admin
          .from("memory_nodes")
          .select("id, title, content")
          .eq("user_id", userId)
          .or(`title.ilike.%${term}%,content.ilike.%${term}%`)
          .limit(12);

        return {
          count: data?.length ?? 0,
          nodes: (data ?? []).map((node) => ({
            id: node.id,
            title: node.title,
            content: String(node.content).slice(0, 400),
          })),
        };
      },
    }),
  };
}

export { makeTools as makeMemoryTools };

/** System prompt com o mapa neural completo + as regras do canal. */
export async function buildAgentSystemPrompt(userId: string, channel: AgentChannel = "web") {
  const graph = await loadGraph(userId);
  return `${buildSystemPrompt(graph.nodes, graph.edges, agentToday())}${CHANNEL_NOTES[channel]}`;
}

/** Tempo máximo para dividir o pedido antes de responder (função tem 60 s). */
const DELEGATION_BUDGET_MS = 20_000;

function messageText(content: ModelMessage["content"] | undefined): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("\n")
    .trim();
}

/**
 * Executa o agente sem streaming (usado pelo Telegram, onde a resposta é enviada
 * de uma vez). Mesmo cérebro, mesmas ferramentas, mesma regra de memória do chat web.
 *
 * O pedido também pode ser dividido entre as chaves: as subtarefas rodam em
 * paralelo nos outros provedores e o texto final sai pela chave com mais folga.
 */
export async function runAgent(userId: string, messages: ModelMessage[], channel: AgentChannel = "web") {
  const system = await buildAgentSystemPrompt(userId, channel);
  const tools = makeTools(userId);
  const recent = messages.slice(-AGENT_CONTEXT_MESSAGES);

  const lastUser = [...recent].reverse().find((message) => message.role === "user");
  const prompt = messageText(lastUser?.content);
  const context = recent
    .slice(-4)
    .map((message) => {
      const text = messageText(message.content).slice(0, 400);
      return text ? `${message.role === "user" ? "Usuário" : "Agente"}: ${text}` : null;
    })
    .filter(Boolean)
    .join("\n");

  const delegation = await delegateForPrompt({
    prompt,
    context,
    deadline: Date.now() + DELEGATION_BUDGET_MS,
  });

  const systemWithFindings = `${system}${delegationSystemBlock(delegation.findings)}`;

  // Se todas as chaves estiverem no limite, a resposta sai pela próxima da fila.
  return withAiFallback(
    async (model, provider) => {
      const result = await generateText({
        model,
        system: systemWithFindings,
        messages: recent,
        tools,
        stopWhen: stepCountIs(AGENT_MAX_STEPS),
        temperature: 0.6,
        maxOutputTokens: AGENT_MAX_OUTPUT_TOKENS,
        maxRetries: 0,
      });

      addTokens(provider.id, result.usage?.totalTokens ?? 0);
      return result.text.trim();
    },
    { retryTransient: true, preferredIds: delegation.preferredIds },
  );
}
