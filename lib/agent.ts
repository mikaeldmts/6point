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

export const AGENT_MODEL = GROQ_MODEL;
export const AGENT_MAX_STEPS = 6;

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

/**
 * Executa o agente sem streaming (usado pelo Telegram, onde a resposta é enviada
 * de uma vez). Mesmo cérebro, mesmas ferramentas, mesma regra de memória do chat web.
 */
export async function runAgent(userId: string, messages: ModelMessage[], channel: AgentChannel = "web") {
  const system = await buildAgentSystemPrompt(userId, channel);
  const tools = makeTools(userId);

  // Se a Groq estourar o limite, a resposta sai pela próxima chave/provedor.
  return withAiFallback(async (model) => {
    const result = await generateText({
      model,
      system,
      messages,
      tools,
      stopWhen: stepCountIs(AGENT_MAX_STEPS),
      temperature: 0.6,
      maxRetries: 0,
    });

    return result.text.trim();
  });
}
