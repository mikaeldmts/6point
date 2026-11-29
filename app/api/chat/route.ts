import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { getApiViewer } from "@/lib/auth";
import { AGENT_MAX_STEPS, agentToday, makeMemoryTools } from "@/lib/agent";
import { buildSystemPrompt, loadGraph } from "@/lib/memory";
import {
  AiExhaustedError,
  noteProviderTrouble,
  outputTokenBudget,
  providerReasoningOptions,
  resilientUiStream,
  STREAM_INTERRUPTED_TEXT,
  withAiFallback,
} from "@/lib/ai";
import { trimUiMessages } from "@/lib/chat-messages";
import { checkDailyQuota, consumeDailyQuota } from "@/lib/quota";
import { dispatchDueRemindersForUser, shouldDispatchReminders } from "@/lib/agenda";
import { addUsage } from "@/lib/ai-budget";
import {
  continueFinalAnswer,
  delegateForPrompt,
  delegationSystemBlock,
} from "@/lib/ai-orchestrator";
import { detectAndStoreAgenda } from "@/lib/agenda";

export const maxDuration = 60;

/** Instruções quando a resposta será falada em voz alta (modo voz). */
const VOICE_MODE_RULES = `

MODO VOZ (mãos livres): sua resposta será lida em voz alta pelo alto-falante.
- Converse: 1 ou 2 frases curtas, no máximo ~40 palavras. Só passe disso se o usuário pedir detalhes.
- Vá direto à resposta: não repita a pergunta nem cumprimente.
- Não use listas, tabelas, títulos, Markdown, emojis, links nem blocos de código.
- Escreva números, horas e datas como se fala; detalhes que só fazem sentido na tela ficam de fora.
- Se o assunto pedir mais, entregue o essencial e ofereça continuar.
- Se você criou ou atualizou algo na memória ou na agenda, diga isso em uma frase natural.
- Nunca agende compromisso, crie lembrete ou crie nó de agenda sem pedido direto do usuário. Pergunta sobre a agenda ("tenho algo amanhã?", "qual meu próximo compromisso?") é consulta: consulte e responda, sem criar nada. Sem horário dito, pergunte — não invente 09:00.
- Nada de emoji: eles viram o nome do emoji na fala.`;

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

/**
 * Cota do dia do próprio usuário (o painel admin já vê a de todos).
 * Alimenta o badge de cota do cabeçalho do app.
 */
export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return Response.json({ error: "unauthorized" }, { status: 401 });

  const quota = await checkDailyQuota(viewer.user.id);
  return Response.json({ quota });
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

  const body = (await request.json().catch(() => null)) as
    | { messages?: UIMessage[]; voice?: boolean }
    | null;
  const messages = body?.messages;
  const voiceMode = body?.voice === true;

  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "invalid_messages" }, { status: 400 });
  }

  // Cota diária do painel admin: vale até para assinantes e para admins.
  // `consumeDailyQuota` decide E registra na mesma chamada (atômica no banco),
  // então dois envios simultâneos não furam o limite.
  const quota = await consumeDailyQuota(viewer.user.id, "app");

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

  // Existe limite definido, mas o consumo não pôde ser medido/gravado: sem
  // contador a cota não vale nada, então não deixa passar como se fosse livre.
  if (quota && !quota.recorded && !quota.unlimited) {
    console.error("[chat] cota não medida nem registrada; envio recusado para não furar o limite");
    return Response.json(
      {
        error: "quota_unavailable",
        limit: quota.limit,
        message:
          "A cota diária está indisponível no servidor agora. Avise o administrador para conferir a tabela de consumo (message_usage).",
      },
      { status: 503, headers: { "Retry-After": "60" } },
    );
  }

  // Mensagem do usuário é um ótimo momento para despachar lembretes da agenda
  // que venceram (resumo do dia / 1h antes), sem depender de cron.
  if (shouldDispatchReminders(viewer.user.id)) {
    void dispatchDueRemindersForUser(viewer.user.id).catch((error) => {
      console.error(
        "[agenda] lembretes (chat) não enviados:",
        error instanceof Error ? error.message : error,
      );
    });
  }

  const startedAt = Date.now();

  try {
    const graph = await loadGraph(viewer.user.id);
    const baseSystem = buildSystemPrompt(graph.nodes, graph.edges, agentToday());

    // O pedido é dividido entre as chaves (planejador → agentes em paralelo) e a
    // resposta final sai pela chave com mais orçamento, já com esse material.
    // Se não houver chaves suficientes, `findings` vem nulo e tudo segue como
    // antes: uma chave só, sem custo extra.
    const userPrompt = lastUserText(messages);

    const [modelMessages, delegation] = await Promise.all([
      convertToModelMessages(trimUiMessages(messages)),
      delegateForPrompt({
        // No modo voz a resposta precisa sair rápido e curta: dividir o pedido
        // entre as chaves só somaria latência e texto para depois resumir.
        enabled: !voiceMode,
        prompt: userPrompt,
        context: delegationContext(
          messages,
          graph.nodes.slice(0, 12).map((node) => node.title),
        ),
        deadline: startedAt + DELEGATION_BUDGET_MS,
      }),
      // AGENDA: compromissos citados na mensagem são registrados em paralelo,
      // mesmo que o modelo esqueça de chamar a ferramenta.
      detectAndStoreAgenda(viewer.user.id, userPrompt, "chat")
        .then((created) => {
          if (created.length > 0) {
            console.info(`[agenda] ${created.length} compromisso(s) detectado(s) na mensagem`);
          }
          return created;
        })
        .catch((error) => {
          console.warn("[agenda] detecção falhou:", error instanceof Error ? error.message : error);
          return [];
        }),
    ]);

    if (delegation.findings) {
      console.info(`[chat] pedido dividido: ${delegation.reason}`);
    }

    const system = `${baseSystem}${voiceMode ? VOICE_MODE_RULES : ""}${delegationSystemBlock(delegation.findings)}`;
    const tools = makeMemoryTools(viewer.user.id);

    const streamDeadline = startedAt + STREAM_BUDGET_MS;
    /** Chaves que já falharam neste pedido: não são reaproveitadas na emenda. */
    const failed = new Set<string>();

    // Cada provedor tem seu próprio limite free. `resilientUiStream` lê o começo
    // do stream: se o provedor da vez já responder com erro (rate limit), a
    // tentativa é descartada e a próxima assume — o usuário não vê o 429.
    const openStream = (excludeIds: string[] = []) =>
      withAiFallback(
        async (model, provider) => {
          const result = streamText({
            model,
            system,
            messages: modelMessages,
            tools,
            stopWhen: stepCountIs(AGENT_MAX_STEPS),
            temperature: 0.6,
            // Teto com reserva de raciocínio: no gpt-oss parte dos tokens vai para o
            // "pensamento" antes do texto — sem a reserva a resposta cortava cedo.
            maxOutputTokens: outputTokenBudget(provider.id, "answer"),
            providerOptions: providerReasoningOptions(provider.id, "answer"),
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
            .then((usage) => addUsage(provider.id, usage))
            .catch(() => {});

          return { response, providerId: provider.id };
        },
        { preferredIds: delegation.preferredIds, excludeIds },
      );

    const guardStream = async (response: Response, providerId: string) =>
      resilientUiStream(response, {
        providerId,
        deadline: streamDeadline,
        maxContinuations: 2,
        onTrouble: (id, message) => {
          failed.add(id);
          noteProviderTrouble(id, new Error(message));
        },
        // PASSE DE ATIVIDADE NO FIM: se o stream bater no teto de tokens, a
        // próxima chave continua a resposta do último caractere em vez de
        // entregar texto cortado. A emenda entra no mesmo bloco de texto.
        continueText: async (partial) => {
          const continued = await continueFinalAnswer({
            partial,
            system,
            prompt: userPrompt,
            deadline: Math.min(streamDeadline - 1_500, Date.now() + 15_000),
            excludeIds: [...failed],
          });

          if (!continued) return null;
          console.info(`[chat] resposta continuada por ${continued.providers.join(", ")}`);
          return continued.text;
        },
        // A chave caiu antes de escrever qualquer coisa (o raciocínio do gpt-oss
        // consome o RPM antes do texto): outra chave escreve a resposta inteira,
        // em vez de o usuário ter de mandar a mesma mensagem de novo.
        restartText: async () => {
          const written = await continueFinalAnswer({
            partial: "",
            fromScratch: true,
            system,
            prompt: userPrompt,
            deadline: Math.min(streamDeadline - 1_500, Date.now() + 20_000),
            excludeIds: [...failed],
          });

          if (!written) return null;
          console.info(`[chat] resposta escrita por ${written.providers.join(", ")} depois de a chave cair`);
          return written.text;
        },
      });

    const first = await openStream();
    return await guardStream(first.response, first.providerId);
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
