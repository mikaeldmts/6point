import { generateText } from "ai";
import { z } from "zod";
import { aiHealth, aiProviders, type AiProvider } from "./ai";
import { addTokens, canSpend, headroom, spend } from "./ai-budget";

/**
 * Orquestração de agentes entre as chaves de IA.
 *
 * Antes, um prompt era atendido por uma única chave e só trocava de chave quando
 * essa chave devolvia 429. Agora o trabalho é dividido:
 *
 *   1. planejador  — uma chave menor divide o pedido em subtarefas;
 *   2. agentes     — cada subtarefa roda em paralelo numa chave diferente,
 *                    aproveitando o limite de todas ao mesmo tempo;
 *   3. síntese     — a resposta final é escrita por UMA chave (a que sobrou com
 *                    mais orçamento), já com o material dos agentes.
 *
 * O orçamento de `lib/ai-budget.ts` é conferido antes de cada chamada, então a
 * divisão nunca leva uma chave ao 429: quando o RPM ou a cota diária de uma
 * chave está no limite, ela simplesmente não recebe trabalho.
 *
 * Regras de segurança:
 * - pedido curto (ou `AI_DELEGATION=off`) usa o caminho antigo, de uma chave só:
 *   dividir não compensa para "oi" nem para pergunta de uma linha;
 * - se o planejamento falhar, a resposta segue pelo caminho antigo — o usuário
 *   nunca fica sem resposta por causa do coordenador;
 * - o material dos agentes é entregue à síntese como contexto. A memória neural
 *   continua sendo escrita apenas pelo agente final, com as ferramentas normais.
 */

export type DelegationTask = {
  title: string;
  instruction: string;
};

export type DelegationInput = {
  /** Último pedido do usuário (texto puro). */
  prompt: string;
  /** Contexto curto: turnos anteriores, títulos da memória, canal. */
  context?: string;
  /** Instante limite (ms) para planejar e executar as subtarefas. */
  deadline?: number;
};

export type DelegationResult = {
  /** Material produzido pelos agentes, pronto para entrar no system prompt. */
  findings: string | null;
  tasks: DelegationTask[];
  /** Chaves que entregaram alguma subtarefa. */
  providers: string[];
  /** Ordem sugerida para a resposta final (mais orçamento primeiro). */
  preferredIds: string[];
  /** Por que dividiu (ou por que não dividiu) — vai para os logs. */
  reason: string;
};

const MIN_PROMPT_CHARS = 160;
const MAX_TASKS = 3;
const PLANNER_MAX_TOKENS = 500;
const WORKER_MAX_TOKENS = 700;
const WORKER_OUTPUT_LIMIT = 1600;
const DEFAULT_BUDGET_MS = 20_000;
/** Abaixo disso não vale a pena começar: não dá tempo de planejar e responder. */
const MIN_BUDGET_MS = 5_000;

const PLAN_SCHEMA = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        instruction: z.string().trim().min(1).max(600),
      }),
    )
    .max(MAX_TASKS),
});

/** `off` desliga, `always` divide até pedidos curtos, `auto` é o padrão. */
export function delegationMode(): "off" | "auto" | "always" {
  const raw = process.env.AI_DELEGATION?.trim().toLowerCase();
  if (raw === "off" || raw === "0" || raw === "false") return "off";
  if (raw === "always" || raw === "1" || raw === "true") return "always";
  return "auto";
}

/** Chaves fora de cooldown e com orçamento livre, da mais folgada para a mais gasta. */
function readyProviders(): AiProvider[] {
  const cooling = new Set(
    aiHealth()
      .filter((health) => health.cooldownMs > 0)
      .map((health) => health.id),
  );

  return aiProviders()
    .filter((provider) => !cooling.has(provider.id) && canSpend(provider.id))
    .sort((a, b) => headroom(b.id) - headroom(a.id));
}

function parsePlan(text: string): DelegationTask[] {
  const cleaned = text.replace(/```json/gi, "```").split("```").join("").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return [];

  try {
    const parsed = PLAN_SCHEMA.safeParse(JSON.parse(cleaned.slice(start, end + 1)));
    if (!parsed.success) return [];
    return parsed.data.tasks.slice(0, MAX_TASKS);
  } catch {
    return [];
  }
}

async function planTasks(
  planner: AiProvider,
  prompt: string,
  context: string | undefined,
  signal: AbortSignal,
): Promise<DelegationTask[]> {
  const system = [
    "Você coordena um time de agentes de IA que responde em português.",
    `Divida o pedido do usuário em no máximo ${MAX_TASKS} subtarefas independentes.`,
    "Cada subtarefa deve ser autossuficiente: o agente que a recebe NÃO vê a conversa, só o enunciado dela.",
    "Prefira subtarefas de conteúdo/raciocínio (levantar pontos, montar estrutura, rascunhar uma parte, revisar) que possam rodar em paralelo.",
    "Nunca crie subtarefas que dependam do resultado de outra.",
    'Se o pedido for curto, simples, social ou uma pergunta direta, responda exatamente {"tasks":[]}.',
    'Responda APENAS com JSON válido no formato {"tasks":[{"title":"...","instruction":"..."}]} — sem explicação, sem Markdown.',
  ].join("\n");

  const user = [
    `Pedido do usuário:\n${prompt.slice(0, 4000)}`,
    context ? `\nContexto disponível:\n${context.slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { text, usage } = await generateText({
    model: planner.model,
    system,
    prompt: user,
    temperature: 0.2,
    maxOutputTokens: PLANNER_MAX_TOKENS,
    maxRetries: 0,
    abortSignal: signal,
  });

  spend(planner.id);
  addTokens(planner.id, usage?.totalTokens ?? 0);

  return parsePlan(text);
}

async function runWorker(
  worker: AiProvider,
  task: DelegationTask,
  prompt: string,
  context: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  const system = [
    "Você é um agente especialista de um time que responde em português do Brasil.",
    "Execute apenas a subtarefa recebida e entregue o resultado bruto (dados, estrutura, rascunho, análise).",
    "Outro agente vai montar a resposta final, então não cumprimente, não explique o que vai fazer e não fale do time.",
    "Texto simples, direto, no máximo 350 palavras.",
  ].join("\n");

  const user = [
    `Pedido original do usuário:\n${prompt.slice(0, 4000)}`,
    `\nSua subtarefa:\n${task.instruction}`,
    context ? `\nContexto disponível:\n${context.slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const { text, usage } = await generateText({
    model: worker.model,
    system,
    prompt: user,
    temperature: 0.4,
    maxOutputTokens: WORKER_MAX_TOKENS,
    maxRetries: 0,
    abortSignal: signal,
  });

  spend(worker.id);
  addTokens(worker.id, usage?.totalTokens ?? 0);

  return text.trim().slice(0, WORKER_OUTPUT_LIMIT);
}

/** Bloco que entra no system prompt do agente final. */
export function delegationSystemBlock(findings: string | null): string {
  if (!findings) return "";
  return [
    "",
    "",
    "TRABALHO PREPARADO POR AGENTES AUXILIARES",
    "Use este material como base da resposta: confira, complete e una tudo numa resposta única, na sua voz.",
    "Não mencione agentes, chaves, APIs ou etapas — o usuário vê só a resposta final.",
    "",
    findings,
  ].join("\n");
}

/**
 * Divide o pedido e executa as subtarefas em chaves diferentes.
 *
 * Nunca lança: qualquer falha no planejamento/execução devolve `findings: null`
 * e o chamador segue com o caminho de uma chave só. O que já foi entregue pelos
 * agentes é aproveitado mesmo quando só parte das subtarefas terminou.
 */
export async function delegateForPrompt(input: DelegationInput): Promise<DelegationResult> {
  const skipped = (reason: string, ids: string[] = []): DelegationResult => ({
    findings: null,
    tasks: [],
    providers: [],
    preferredIds: ids,
    reason,
  });

  const mode = delegationMode();
  if (mode === "off") return skipped("desativado");

  const prompt = input.prompt.trim();
  if (!prompt) return skipped("sem pedido");
  if (mode === "auto" && prompt.length < MIN_PROMPT_CHARS) return skipped("pedido curto");

  const candidates = readyProviders();
  if (candidates.length < 2) {
    return skipped("menos de duas chaves disponíveis", candidates.map((provider) => provider.id));
  }

  const deadline = input.deadline ?? Date.now() + DEFAULT_BUDGET_MS;
  const remaining = deadline - Date.now();
  if (remaining < MIN_BUDGET_MS) {
    return skipped("sem tempo para dividir", candidates.map((provider) => provider.id));
  }

  const signal = AbortSignal.timeout(remaining);

  // O planejador é uma chamada curta: usa a chave com MENOS folga, guardando as
  // mais confortáveis para as subtarefas e para a resposta final.
  const planner = candidates[candidates.length - 1];

  let tasks: DelegationTask[];
  try {
    tasks = await planTasks(planner, prompt, input.context, signal);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn("[ai] planejamento indisponível, seguindo com uma chave:", reason.slice(0, 200));
    return skipped("planejamento falhou", candidates.map((provider) => provider.id));
  }

  if (tasks.length < 2) {
    return skipped("pedido em uma etapa só", candidates.map((provider) => provider.id));
  }

  // Subtarefas rodam nas chaves que sobraram do planejador; se só houver uma,
  // ela mesma executa em sequência. Nunca mais subtarefas do que chaves, para
  // não empilhar chamadas na mesma chave e furar o RPM.
  const pool = candidates.filter((provider) => provider.id !== planner.id);
  const workers = pool.length > 0 ? pool : candidates;
  const assigned = tasks.slice(0, workers.length);

  if (assigned.length === 0) {
    return skipped("sem chave para as subtarefas", candidates.map((provider) => provider.id));
  }

  const results = await Promise.all(
    assigned.map(async (task, index) => {
      const ordered = [
        ...workers.slice(index % workers.length),
        ...workers.slice(0, index % workers.length),
      ];

      for (const worker of ordered) {
        // Deixa sempre uma requisição livre: a resposta final não pode ficar
        // sem nenhuma chave por causa dos agentes auxiliares.
        if (!canSpend(worker.id, 1)) continue;

        try {
          const text = await runWorker(worker, task, prompt, input.context, signal);
          if (text) return { task, provider: worker.id, text };
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          console.warn(
            `[ai] agente ${worker.id} falhou na subtarefa "${task.title}":`,
            reason.slice(0, 160),
          );
        }
      }

      return { task, provider: null as string | null, text: null as string | null };
    }),
  );

  const delivered = results.filter(
    (result): result is { task: DelegationTask; provider: string; text: string } =>
      Boolean(result.text) && Boolean(result.provider),
  );

  // Depois do trabalho, a chave com mais orçamento restante escreve a resposta.
  const remainingProviders = readyProviders();
  const preferredIds = (remainingProviders.length > 0 ? remainingProviders : candidates).map(
    (provider) => provider.id,
  );

  if (delivered.length === 0) {
    return skipped("agentes não entregaram", preferredIds);
  }

  const findings = delivered
    .map((result, index) => `### Etapa ${index + 1} — ${result.task.title}\n${result.text}`)
    .join("\n\n")
    .slice(0, 12_000);

  return {
    findings,
    tasks: delivered.map((result) => result.task),
    providers: delivered.map((result) => result.provider),
    preferredIds,
    reason: `${delivered.length}/${assigned.length} subtarefas em ${delivered
      .map((result) => result.provider)
      .join(", ")}`,
  };
}
