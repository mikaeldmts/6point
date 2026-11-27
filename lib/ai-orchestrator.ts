import { generateText } from "ai";
import { z } from "zod";
import {
  aiHealth,
  aiProviders,
  noteProviderTrouble,
  outputTokenBudget,
  providerReasoningOptions,
  withAiFallback,
  type AiProvider,
} from "./ai";
import { CALL_TOKEN_ESTIMATE, addUsage, canSpend, headroom, spend } from "./ai-budget";
import { beginAgent, endAgent, updateAgent } from "./agent-activity";

/**
 * Orquestração de agentes entre as chaves de IA.
 *
 * O trabalho de um pedido é dividido entre as chaves gratuitas:
 *
 *   1. planejador  — uma chave divide o pedido em atividades independentes;
 *   2. agentes     — cada atividade roda em paralelo numa chave diferente;
 *   3. síntese     — a resposta final é escrita por UMA chave (a que sobrou com
 *                    mais orçamento), já com o material dos agentes.
 *
 * Além disso, cada atividade tem um **estado de atividade** (`ActivityState`)
 * que sobrevive à troca de chave. A diferença é importante:
 *
 * - raciocínio é o que a IA pensou. Repassar só isso obriga a próxima chave a
 *   pensar tudo de novo (e depois executar), gastando o dobro de tokens;
 * - atividade é o RESULTADO já produzido (texto, estrutura, dados) mais o
 *   próximo passo declarado pela própria chave. A próxima chave recebe esse
 *   material e continua exatamente dali — sem repetir o que já está pronto.
 *
 * Quando uma chave percebe, com antecedência, que não vai terminar dentro do
 * seu limite de tokens, ela encerra com o checkpoint `[ATIVIDADE: EM ANDAMENTO]`
 * + `PRÓXIMA ETAPA: …`. O coordenador entrega esse checkpoint à próxima chave,
 * que continua a mesma atividade. Se a chave falhar no meio (429, rede, cota),
 * o que já tinha sido entregue por ela também é preservado e continua.
 *
 * Regras de segurança:
 * - pedido curto (ou `AI_DELEGATION=off`) usa o caminho antigo, de uma chave só;
 * - se o planejamento falhar, a resposta segue pelo caminho antigo;
 * - nenhuma atividade depende de outra: todas podem rodar em paralelo;
 * - sempre sobra pelo menos uma requisição livre para a resposta final;
 * - atividade que não terminou é entregue à síntese marcada como incompleta,
 *   com o ponto de continuação, para o texto final concluir o que faltou.
 */

export type DelegationTask = {
  title: string;
  instruction: string;
};

/**
 * Progresso da ATIVIDADE (não do raciocínio): o que já foi entregue, o que
 * falta e quais chaves trabalharam nela. É este objeto que passa de chave em
 * chave até a atividade terminar.
 */
export type ActivityState = {
  /** Objetivo da atividade (a subtarefa). */
  goal: string;
  /** Entregas parciais concatenadas, na ordem em que foram produzidas. */
  output: string;
  /** Próximo passo declarado pela chave que parou. */
  next: string | null;
  /** Chaves que já trabalharam nesta atividade. */
  providers: string[];
  /** `true` quando alguma chave declarou a atividade concluída. */
  done: boolean;
};

export type DelegationInput = {
  /** Último pedido do usuário (texto puro). */
  prompt: string;
  /** Contexto curto: turnos anteriores, títulos da memória, canal. */
  context?: string;
  /** Instante limite (ms) para planejar e executar as subtarefas. */
  deadline?: number;
  /** `false` força uma chave só (modo voz: resposta curta e imediata). */
  enabled?: boolean;
};

export type DelegationResult = {
  /** Material produzido pelos agentes, pronto para entrar no system prompt. */
  findings: string | null;
  tasks: DelegationTask[];
  /** Chaves que entregaram alguma atividade. */
  providers: string[];
  /** Atividades que ficaram sem conclusão (a síntese termina o que faltou). */
  incomplete: number;
  /** Ordem sugerida para a resposta final (mais orçamento primeiro). */
  preferredIds: string[];
  /** Por que dividiu (ou por que não dividiu) — vai para os logs. */
  reason: string;
};

const MIN_PROMPT_CHARS = 160;
const MAX_TASKS = 4;
/**
 * Os tetos de tokens agora vêm de `outputTokenBudget`, que reserva espaço para o
 * raciocínio do `gpt-oss`. Antes eram 500/700 fixos: sobrava pouca saída e a
 * atividade era passada adiante sem necessidade.
 */
const WORKER_OUTPUT_LIMIT = 4000;
/** Até duas chaves emendam a resposta final que bateu no teto. */
const MAX_ANSWER_HOPS = 2;
/** Tempo padrão para continuar a resposta final. */
const DEFAULT_CONTINUATION_BUDGET_MS = 18_000;
/** Quantas chaves diferentes uma mesma atividade pode percorrer. */
const MAX_ACTIVITY_HOPS = 4;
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
    `Divida o pedido do usuário em no máximo ${MAX_TASKS} atividades independentes.`,
    "Cada atividade deve ser autossuficiente: o agente que a recebe NÃO vê a conversa, só o enunciado dela, e pode ser continuado por outro agente.",
    "Prefira atividades de conteúdo/raciocínio (levantar pontos, montar estrutura, rascunhar uma parte, revisar) que possam rodar em paralelo.",
    "Nunca crie atividades que dependam do resultado de outra.",
    'Se o pedido for curto, simples, social ou uma pergunta direta, responda exatamente {"tasks":[]}.',
    'Responda APENAS com JSON válido no formato {"tasks":[{"title":"...","instruction":"..."}]} — sem explicação, sem Markdown.',
  ].join("\n");

  const user = [
    `Pedido do usuário:\n${prompt.slice(0, 4000)}`,
    context ? `\nContexto disponível:\n${context.slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const agentId = beginAgent({
    providerId: planner.id,
    label: planner.label,
    role: "planner",
    task: "dividindo o pedido em atividades",
  });

  try {
    const { text, usage } = await generateText({
      model: planner.model,
      system,
      prompt: user,
      temperature: 0.2,
      maxOutputTokens: outputTokenBudget(planner.id, "planner"),
      maxRetries: 0,
      providerOptions: providerReasoningOptions(planner.id, "planner"),
      abortSignal: signal,
    });

    spend(planner.id);
    addUsage(planner.id, usage);
    endAgent(agentId, "done");

    return parsePlan(text);
  } catch (error) {
    endAgent(agentId, "failed");
    throw error;
  }
}

/* -------------------------------------------------------------------------- *
 * Checkpoint de atividade                                                      *
 * -------------------------------------------------------------------------- */

const STATUS_MARKER = /\[\s*ATIVIDADE\s*:\s*([^\]]{1,40})\]/i;

type ParsedActivity = {
  /** Resultado da atividade, sem as linhas de controle. */
  body: string;
  status: "done" | "partial" | "unknown";
  next: string | null;
};

/** Lê o checkpoint que a chave escreveu no fim da resposta. */
function parseActivity(text: string): ParsedActivity {
  const marker = STATUS_MARKER.exec(text);
  const raw = marker?.[1]?.toLowerCase() ?? "";

  const status: ParsedActivity["status"] = /andamento|incomplet|parcial|pendente|continu/.test(
    raw,
  )
    ? "partial"
    : /conclu|complet|finaliz|pronta|done/.test(raw)
      ? "done"
      : "unknown";

  if (!marker) return { body: text.trim(), status, next: null };

  // Alguns modelos envolvem o marcador em negrito; sem isso sobra um `**`
  // solto no fim do resultado entregue à próxima chave.
  let body = text.slice(0, marker.index).trim();
  const strongOpens = (body.match(/\*\*/g) ?? []).length % 2 === 1;
  if (strongOpens && body.endsWith("**")) body = body.slice(0, -2).trimEnd();
  const tail = text.slice(marker.index);
  const nextMatch = tail.match(/PR[ÓO]XIMA\s+ETAPA\s*:\s*([^\n]{1,300})/i);

  return { body, status, next: nextMatch?.[1]?.trim() || null };
}

/**
 * Junta a entrega nova à anterior sem duplicar o trecho de emenda. A chave que
 * continua costuma repetir a última linha para se situar; isso não pode virar
 * conteúdo duplicado na atividade final.
 */
function mergeActivity(previous: string, addition: string): string {
  const base = previous.trim();
  const next = addition.trim();
  if (!base) return next;
  if (!next) return base;
  if (base.includes(next)) return base;

  const maxOverlap = Math.min(base.length, next.length, 600);
  for (let size = maxOverlap; size >= 24; size -= 1) {
    if (base.slice(-size) === next.slice(0, size)) return `${base}${next.slice(size)}`;
  }
  return `${base}\n\n${next}`;
}

function isAbortError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    /the operation was aborted|aborted/i.test(error.message)
  );
}

const ACTIVITY_FORMAT = [
  "FORMATO OBRIGATÓRIO — termine a resposta com UMA destas linhas, sozinha:",
  "[ATIVIDADE: CONCLUÍDA] → quando a atividade está inteira e pronta para ser usada;",
  "[ATIVIDADE: EM ANDAMENTO] → quando o limite de tamanho chegar antes do fim.",
  "Se marcar EM ANDAMENTO, escreva a linha seguinte exatamente assim:",
  "PRÓXIMA ETAPA: <o que falta fazer, em uma frase objetiva>",
  "O texto antes dessas linhas é o RESULTADO da atividade: é ele que a próxima chave vai continuar.",
  "Nunca coloque raciocínio, plano, dúvida ou comentário dentro do resultado.",
].join("\n");

type ActivityStep = { body: string; done: boolean; next: string | null };

/**
 * Uma chave executa (ou continua) uma atividade e devolve o checkpoint lido.
 * O limite de tokens é baixo de propósito: parar cedo e passar a atividade
 * adiante custa menos do que estourar o limite da chave no meio.
 */
async function runActivityStep(
  worker: AiProvider,
  task: DelegationTask,
  state: ActivityState,
  prompt: string,
  context: string | undefined,
  signal: AbortSignal,
): Promise<ActivityStep> {
  const continuing = Boolean(state.output.trim());
  // Teto do provedor: no gpt-oss parte dele é raciocínio, por isso é maior.
  const budget = outputTokenBudget(worker.id, "activity");

  const system = [
    "Você é um agente especialista de um time que responde em português do Brasil.",
    continuing
      ? "Você está CONTINUANDO uma atividade que outra chave de IA começou e não conseguiu terminar."
      : "Você é a primeira chave de IA a trabalhar nesta atividade.",
    "Execute a atividade recebida e entregue o RESULTADO bruto (dados, estrutura, rascunho, análise).",
    "Outro agente vai montar a resposta final: não cumprimente, não se apresente e não fale do time.",
    continuing
      ? "Continue exatamente do ponto de continuação. Não repita, não resuma e não recomece o que já foi entregue."
      : "",
    `Seu orçamento é de ~${budget} tokens. Se perceber que não vai terminar antes disso, pare com antecedência e entregue o checkpoint no formato pedido — nunca corte uma frase no meio.`,
    ACTIVITY_FORMAT,
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `Pedido original do usuário:\n${prompt.slice(0, 3000)}`,
    `\nAtividade desta chave:\n${task.instruction}`,
    continuing
      ? `\nRESULTADO JÁ ENTREGUE por outra chave (não repita):\n${state.output.slice(-6000)}`
      : "",
    continuing
      ? `\nPONTO DE CONTINUAÇÃO: ${state.next ?? "continue exatamente de onde o texto entregue termina"}`
      : "",
    context ? `\nContexto disponível:\n${context.slice(0, 2000)}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await generateText({
    model: worker.model,
    system,
    prompt: user,
    temperature: continuing ? 0.3 : 0.4,
    maxOutputTokens: budget,
    maxRetries: 0,
    providerOptions: providerReasoningOptions(worker.id, "activity"),
    abortSignal: signal,
  });

  spend(worker.id);
  addUsage(worker.id, result.usage);

  const truncated = result.finishReason === "length";
  const parsed = parseActivity(result.text ?? "");
  const done =
    parsed.status === "done" ? true : parsed.status === "partial" ? false : !truncated;
  const next = done
    ? null
    : (parsed.next ?? "continuar exatamente do ponto em que o texto entregue termina");

  return { body: parsed.body.slice(0, WORKER_OUTPUT_LIMIT), done, next };
}

/* -------------------------------------------------------------------------- *
 * Execução de uma atividade entre chaves                                       *
 * -------------------------------------------------------------------------- */

type ActivityRun = {
  task: DelegationTask;
  state: ActivityState;
};

/**
 * Executa uma atividade, trocando de chave quando necessário.
 *
 * O `state` é o que atravessa a troca: a próxima chave recebe o resultado já
 * entregue + o próximo passo, não o raciocínio da anterior. As chaves são
 * escolhidas em rodízio, preferindo as que ainda não trabalharam nesta
 * atividade, e o `busy` evita que duas atividades usem a mesma chave ao mesmo
 * tempo (o que furaria o RPM).
 */
async function runActivity(
  task: DelegationTask,
  prompt: string,
  context: string | undefined,
  pool: AiProvider[],
  offset: number,
  signal: AbortSignal,
  deadline: number,
  busy: Set<string>,
): Promise<ActivityRun> {
  const state: ActivityState = {
    goal: task.instruction,
    output: "",
    next: null,
    providers: [],
    done: false,
  };

  let cursor = offset;
  let hop = 0;

  while (hop < MAX_ACTIVITY_HOPS) {
    if (signal.aborted || Date.now() >= deadline) break;

    const rotated = [...pool.slice(cursor % pool.length), ...pool.slice(0, cursor % pool.length)];
    const fresh = rotated.filter((provider) => !state.providers.includes(provider.id));
    const ordered = [...fresh, ...rotated.filter((provider) => state.providers.includes(provider.id))];

    let progressed = false;
    let aborted = false;

    for (const worker of ordered) {
      if (signal.aborted) {
        aborted = true;
        break;
      }
      if (Date.now() >= deadline) break;

      // Deixa sempre uma requisição livre: a resposta final não pode ficar
      // sem nenhuma chave por causa dos agentes auxiliares.
      if (!canSpend(worker.id, 1, CALL_TOKEN_ESTIMATE)) continue;

      // Outra atividade já está usando esta chave e há uma livre: espera a livre.
      const free = ordered.find(
        (candidate) => !busy.has(candidate.id) && canSpend(candidate.id, 1, CALL_TOKEN_ESTIMATE),
      );
      if (busy.has(worker.id) && free && free.id !== worker.id) continue;

      busy.add(worker.id);

      // Cada chave que trabalha vira um agente visível no frontend.
      const agentId = beginAgent({
        providerId: worker.id,
        label: worker.label,
        role: "worker",
        task: task.title,
        hop: hop + 1,
      });

      try {
        updateAgent(agentId, { phase: state.output.trim() ? "continuing" : "working" });
        const step = await runActivityStep(worker, task, state, prompt, context, signal);
        state.providers.push(worker.id);
        cursor = pool.findIndex((item) => item.id === worker.id) + 1;

        if (!step.body && !step.done) {
          // Checkpoint vazio: não houve progresso, mas a chave não está com
          // defeito. Passa para a próxima sem marcar cooldown.
          endAgent(agentId, "failed");
          continue;
        }

        state.output = mergeActivity(state.output, step.body);
        state.done = step.done;
        state.next = step.next;
        progressed = true;
        // `handoff` = entregou parte e passou a atividade para a próxima chave.
        endAgent(agentId, step.done ? "done" : "handoff");
      } catch (error) {
        endAgent(agentId, "failed");
        state.providers.push(worker.id);
        if (signal.aborted || isAbortError(error)) {
          aborted = true;
          break;
        }

        const info = noteProviderTrouble(worker.id, error);
        console.warn(
          `[ai] atividade "${task.title}": ${worker.id} parou (${info.kind}, ${Math.round(
            info.cooldownMs / 1000,
          )}s) — a próxima chave continua de onde parou`,
        );
      } finally {
        busy.delete(worker.id);
      }

      if (progressed) break;
    }

    if (aborted) break;
    if (!progressed) break;
    if (state.done) break;
    hop += 1;
  }

  return { task, state };
}

/** Bloco que entra no system prompt do agente final. */
export function delegationSystemBlock(findings: string | null): string {
  if (!findings) return "";

  if (/\[ATIVIDADE INCOMPLETA\]/.test(findings)) {
    return [
      "",
      "",
      "TRABALHO PREPARADO POR AGENTES AUXILIARES",
      "Use este material como base da resposta: confira, complete e una tudo numa resposta única, na sua voz.",
      "Alguma etapa está marcada como [ATIVIDADE INCOMPLETA] e traz o ponto de continuação: conclua você mesmo o que falta nela antes de escrever a resposta. Nunca entregue trabalho pela metade.",
      "Não mencione agentes, chaves, APIs ou etapas — o usuário vê só a resposta final.",
      "",
      findings,
    ].join("\n");
  }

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
 * Divide o pedido e executa as atividades em chaves diferentes.
 *
 * Nunca lança: qualquer falha no planejamento/execução devolve `findings: null`
 * e o chamador segue com o caminho de uma chave só. O que já foi entregue pelos
 * agentes é aproveitado mesmo quando só parte das atividades terminou.
 */
export async function delegateForPrompt(input: DelegationInput): Promise<DelegationResult> {
  const skipped = (reason: string, ids: string[] = []): DelegationResult => ({
    findings: null,
    tasks: [],
    providers: [],
    incomplete: 0,
    preferredIds: ids,
    reason,
  });

  if (input.enabled === false) return skipped("desligado nesta conversa");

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
  // mais confortáveis para as atividades e para a resposta final.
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

  // Cada atividade começa numa chave diferente e pode continuar nas seguintes.
  const pool = candidates.filter((provider) => provider.id !== planner.id);
  const workers = pool.length > 0 ? pool : candidates;
  const assigned = tasks.slice(0, workers.length);

  if (assigned.length === 0) {
    return skipped("sem chave para as atividades", candidates.map((provider) => provider.id));
  }

  const busy = new Set<string>();
  const runs = await Promise.all(
    assigned.map((task, index) =>
      runActivity(
        task,
        prompt,
        input.context,
        workers,
        index % workers.length,
        signal,
        deadline,
        busy,
      ),
    ),
  );

  const delivered = runs.filter((run) => Boolean(run.state.output.trim()));

  // Depois do trabalho, a chave com mais orçamento restante escreve a resposta.
  const remainingProviders = readyProviders();
  const preferredIds = (remainingProviders.length > 0 ? remainingProviders : candidates).map(
    (provider) => provider.id,
  );

  if (delivered.length === 0) {
    return skipped("agentes não entregaram", preferredIds);
  }

  const incomplete = delivered.filter((run) => !run.state.done).length;

  const findings = delivered
    .map((run, index) => {
      const pending = run.state.done
        ? ""
        : `\n\n[ATIVIDADE INCOMPLETA] Continuação pendente: ${
            run.state.next ?? "concluir o restante do resultado"
          }`;
      return `### Etapa ${index + 1} — ${run.task.title}\n${run.state.output}${pending}`;
    })
    .join("\n\n")
    .slice(0, 14_000);

  const providerIds = [...new Set(delivered.flatMap((run) => run.state.providers))];

  return {
    findings,
    tasks: delivered.map((run) => run.task),
    providers: providerIds,
    incomplete,
    preferredIds,
    reason: `${delivered.length}/${assigned.length} atividades em ${providerIds.join(", ")}${
      incomplete > 0 ? ` (${incomplete} continuada na síntese)` : ""
    }`,
  };
}

/* -------------------------------------------------------------------------- *
 * Continuação da resposta final (a passagem de atividade vale até o fim)       *
 * -------------------------------------------------------------------------- */

export type ContinueAnswerInput = {
  /** Texto que já apareceu no chat (a resposta que bateu no teto de tokens). */
  partial: string;
  /**
   * Nada foi exibido ainda (a chave caiu antes de escrever): a próxima escreve
   * a resposta inteira do zero, em vez de emendar um trecho.
   */
  fromScratch?: boolean;
  /** System prompt da resposta original (memória do usuário ajuda a emendar). */
  system?: string;
  /** Pedido original do usuário. */
  prompt?: string;
  /** Instante limite (ms) para continuar. */
  deadline?: number;
  /** Chaves que NÃO devem continuar (ex.: a que acabou de cortar a resposta). */
  excludeIds?: string[];
};

export type ContinueAnswerResult = {
  /** Só o trecho novo — o que o chat deve emendar no fim da resposta. */
  text: string;
  /** Chaves que emendaram a resposta, na ordem. */
  providers: string[];
};

/**
 * Continua a resposta final que estourou o teto de tokens.
 *
 * Funciona como a passagem de atividade entre agentes, mas para o texto que o
 * usuário está lendo: a próxima chave recebe o trecho já escrito e o pedido
 * original, e devolve apenas o que falta — no mesmo tom e no mesmo bloco. Se a
 * própria continuação truncar, outra chave emenda de novo (até dois hops).
 */
export async function continueFinalAnswer(
  input: ContinueAnswerInput,
): Promise<ContinueAnswerResult | null> {
  const seedText = input.partial.trimEnd();
  // Sem trecho escrito (ou pedido explícito): escreve a resposta complete.
  const fromScratch = input.fromScratch === true || seedText.trim().length === 0;
  if (!fromScratch && seedText.length < 40) return null;

  let seed = seedText;

  const deadline = input.deadline ?? Date.now() + DEFAULT_CONTINUATION_BUDGET_MS;
  const excluded = new Set(input.excludeIds ?? []);
  let added = "";
  const providers: string[] = [];

  for (let hop = 0; hop < MAX_ANSWER_HOPS; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 4_000) break;

    const agentId = beginAgent({
      providerId: "continuidade",
      label: "continuidade da resposta",
      role: "continuity",
      task: `emendando a resposta (parte ${hop + 2})`,
      hop: hop + 2,
    });

    try {
      const result = await withAiFallback(
        async (model, provider) => {
          const response = await generateText({
            model,
            system: [
              fromScratch
                ? "Outra chave de IA começou a resposta mas caiu antes de escrever qualquer coisa."
                : "Você está continuando uma resposta que outra chave de IA começou e o limite de tokens cortou no meio.",
              fromScratch
                ? "Escreva a resposta final completa ao pedido do usuário, no mesmo idioma e tom do app."
                : "Continue exatamente do ponto onde o texto termina: não repita nada do que já foi escrito, não resuma, não cumprimente e não recomece.",
              fromScratch
                ? "Responda só com a resposta — não mencione chaves, limites, agentes nem este aviso."
                : "Se o corte aconteceu no meio de uma palavra ou frase, termine essa palavra/frase primeiro.",
              fromScratch
                ? "Mantenha o formato Markdown habitual das respostas do app."
                : "Mantenha o mesmo idioma, tom e formato Markdown do texto original. Responda só com a continuação.",
              input.system ? `Contexto do agente (não repita):\n${input.system.slice(0, 6000)}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            prompt: [
              input.prompt ? `PEDIDO ORIGINAL DO USUÁRIO:\n${input.prompt.slice(0, 2000)}` : "",
              fromScratch
                ? "Escreva a resposta completa a esse pedido."
                : `TRECHO FINAL JÁ ESCRITO (a resposta para aqui):\n${seed.slice(-3_000)}`,
              fromScratch ? "" : "Continue a resposta a partir do fim desse trecho.",
            ]
              .filter(Boolean)
              .join("\n\n"),
            temperature: 0.5,
            maxOutputTokens: outputTokenBudget(provider.id, "answer"),
            maxRetries: 0,
            providerOptions: providerReasoningOptions(provider.id, "answer"),
            abortSignal: AbortSignal.timeout(Math.max(3_000, remaining)),
          });

          return {
            text: response.text ?? "",
            providerId: provider.id,
            providerLabel: provider.label,
            finishReason: response.finishReason,
            usage: response.usage,
          };
        },
        {
          preferredIds: readyProviders().map((provider) => provider.id),
          excludeIds: [...excluded],
        },
      );

      addUsage(result.providerId, result.usage);
      providers.push(result.providerId);
      updateAgent(agentId, { providerId: result.providerId, label: result.providerLabel });

      if (!result.text.trim()) {
        endAgent(agentId, "failed");
        break;
      }

      // Emenda sem duplicar o trecho que a chave repetiu para se situar.
      const merged = mergeActivity(seed, result.text);
      added += merged.slice(seed.length);
      seed = merged;

      const truncated = result.finishReason === "length";
      endAgent(agentId, truncated ? "handoff" : "done");

      excluded.add(result.providerId);
      if (!truncated) break;
    } catch (error) {
      endAgent(agentId, "failed");
      console.warn(
        "[ai] não foi possível continuar a resposta:",
        error instanceof Error ? error.message.slice(0, 200) : error,
      );
      break;
    }
  }

  if (!added.trim()) return null;
  return { text: added, providers };
}
