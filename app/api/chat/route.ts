import { groq } from "@ai-sdk/groq";
import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { getApiViewer } from "@/lib/auth";
import { AGENT_MAX_STEPS, AGENT_MODEL, agentToday, makeMemoryTools } from "@/lib/agent";
import { buildSystemPrompt, loadGraph } from "@/lib/memory";

export const maxDuration = 60;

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

  try {
    const graph = await loadGraph(viewer.user.id);

    const result = streamText({
      model: groq(AGENT_MODEL),
      system: buildSystemPrompt(graph.nodes, graph.edges, agentToday()),
      messages: await convertToModelMessages(messages.slice(-30)),
      tools: makeMemoryTools(viewer.user.id),
      stopWhen: stepCountIs(AGENT_MAX_STEPS),
      temperature: 0.6,
    });

    return result.toUIMessageStreamResponse({
      onError: (error) => {
        console.error("[chat] stream error", error);
        return "Não consegui concluir a resposta agora. Tente novamente em instantes.";
      },
    });
  } catch (error) {
    console.error("[chat]", error);
    return Response.json({ error: "chat_failed" }, { status: 500 });
  }
}
