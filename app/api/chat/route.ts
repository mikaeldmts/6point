import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { getApiViewer } from "@/lib/auth";
import {
  AGENT_MAX_OUTPUT_TOKENS,
  AGENT_MAX_STEPS,
  agentToday,
  makeMemoryTools,
} from "@/lib/agent";
import { buildSystemPrompt, loadGraph } from "@/lib/memory";
import {
  AiExhaustedError,
  noteProviderTrouble,
  resilientUiStream,
  STREAM_INTERRUPTED_TEXT,
  withAiFallback,
} from "@/lib/ai";
import { trimUiMessages } from "@/lib/chat-messages";
import { checkDailyQuota, recordMessage } from "@/lib/quota";
import { addTokens } from "@/lib/ai-budget";
import { delegateForPrompt, delegationSystemBlock } from "@/lib/ai-orchestrator";

export const maxDuration = 60;

/** Fecha o stream com uma frase antes de a função ser cortada pelo limite. */
const STREAM_BUDGET_MS = 50_000;
/** Quanto do tempo da função pode ser gasto dividindo o pedido entre as chaves. */
const DELEGATION_BUDGET_MS = 20_000;

function textOf(message: UIMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part as { text: string }).text)
    .join("\n")
    .trim();
}

function lastUserText(messages: UIMessage[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role !== "user") continue;
    const text = textOf(messages[index]);
    if (text) return text;
  }
  return "";
}

/** Contexto enxuto para os agentes auxiliares: não manda o grafo inteiro. */
function delegationContext(messages: UIMessage[], titles: string[]) {
  const turns = messages
    .slice(-4)
    .map((message) => {
      const text = textOf(message).slice(0, 400);
      if (!text) return null;
      return `${message.role === "user" ? "Usuário" : "Agente"}: ${text}`;
    })
    .filter(Boolean)
    .join("\n");

  const memory = titles.length > 0 ? `Memória do usuário (títulos):\n- ${titles.join("\n- ")}` : "";
  return [turns, memory].filter(Boolean).join("\n\n");
}

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  if (!viewer.access.hasAccess) {
    return Response.json(
      { error: "subscription_required", price: viewer.settings.subscription_price },
      { status: 402 },
    );
  }

  const body = (await request.json().catch(() => null)) as { messages?: UIMessage[] } | null;
  const messages = body?.messages;

  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "invalid_messages" }, { status: 400 });
  }

  // Cota diária do painel admin: vale até para assinantes e para admins.
  const quota = await checkDailyQuota(viewer.user.id);
  if (quota && !quota.allowed) {
    return Response.json(
      {
        error: "daily_limit_reached",
        limit: quota.limit,
        used: quota.used,
        message: `Você chegou ao limite de ${quota.limit} mensagens por dia. O contador zera à meia-noite (UTC).`,
      },
      { status: 429 },
    );
  }
  await recordMessage(viewer.user.id, "app");

  const startedAt = Date.now();

  try {
    const graph = await loadGraph(viewer.user.id);
    const baseSystem = buildSystemPrompt(graph.nodes, graph.edges, agentToday());

    // O pedido é dividido entre as chaves (planejador → agentes em paralelo) e a
    // resposta final sai pela chave com mais orçamento, já com esse material.
    // Se não houver chaves suficientes, `findings` vem nulo e tudo segue como
    // antes: uma chave só, sem custo extra.
    const [modelMessages, delegation] = await Promise.all([
      convertToModelMessages(trimUiMessages(messages)),
      delegateForPrompt({
        prompt: lastUserText(messages),
        context: delegationContext(
          messages,
          graph.nodes.slice(0, 12).map((node) => node.title),
        ),
        deadline: startedAt + DELEGATION_BUDGET_MS,
      }),
    ]);

    if (delegation.findings) {
      console.info(`[chat] pedido dividido: ${delegation.reason}`);
    }

    const system = `${baseSystem}${delegationSystemBlock(delegation.findings)}`;
    const tools = makeMemoryTools(viewer.user.id);

    // Cada provedor tem seu próprio limite free. `resilientUiStream` lê o começo
    // do stream: se o provedor da vez já responder com erro (rate limit), a
    // tentativa é descartada e a próxima assume — o usuário não vê o 429.
    return await withAiFallback(async (model, provider) => {
      const result = streamText({
        model,
        system,
        messages: modelMessages,
        tools,
        stopWhen: stepCountIs(AGENT_MAX_STEPS),
        temperature: 0.6,
        maxOutputTokens: AGENT_MAX_OUTPUT_TOKENS,
        maxRetries: 0,
        // Se o usuário fechar a aba, a geração para: não gasta cota à toa.
        abortSignal: request.signal,
      });

      const response = result.toUIMessageStreamResponse({
        onError: (error) => {
          console.error("[chat] stream error", error);
          return STREAM_INTERRUPTED_TEXT;
        },
      });

      // O consumo real da chave só é conhecido no fim do stream; registra para
      // o orçamento diário não ser estourado silenciosamente.
      void Promise.resolve(result.usage)
        .then((usage) => addTokens(provider.id, usage?.totalTokens ?? 0))
        .catch(() => {});

      return resilientUiStream(response, {
        providerId: provider.id,
        deadline: startedAt + STREAM_BUDGET_MS,
        onTrouble: (providerId, message) => noteProviderTrouble(providerId, new Error(message)),
      });
    }, { preferredIds: delegation.preferredIds });
  } catch (error) {
    if (error instanceof AiExhaustedError) {
      const retryAfter = Math.max(5, Math.round(error.retryAfterMs / 1000));
      console.error("[chat] todas as chaves de IA estão no limite:", error.details.join(" | "));
      return Response.json(
        {
          error: "ai_unavailable",
          message:
            "As chaves de IA estão no limite agora. Já reorganizei a fila — tente de novo em instantes.",
          retryAfter,
        },
        { status: 503, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    console.error("[chat]", error);
    return Response.json({ error: "chat_failed" }, { status: 500 });
  }
}
