import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { canSpend, headroom, spend } from "./ai-budget";

/**
 * Cadeia de provedores de IA. Todos os planos abaixo são gratuitos, então o
 * limite de um provedor (rate limit / cota diária) não derruba o chat: a
 * requisição segue para o próximo da lista.
 *
 * Ordem base: Groq (GROQ_API_KEY → GROQ_API2 … → GROQ_API7) →
 * Gemini → Cloudflare Workers AI.
 *
 * Além da ordem, existe um "saúde" por chave: quando um provedor responde 429
 * (ou cota diária, chave inválida, sobrecarga), ele entra em cooldown e deixa
 * de ser tentado por um tempo. Isso é o que evita queimar todas as chaves em
 * poucos minutos — antes, cada mensagem recomeçava pela primeira chave e
 * consumia uma tentativa inútil em todas as chaves já esgotadas.
 */

/** Modelo principal da Groq (o mesmo já usado pelo app). */
export const GROQ_MODEL = "openai/gpt-oss-120b";

/**
 * Gemini free tier: `gemini-3.5-flash-lite` é a versão com mais folga no plano
 * gratuito (na ordem de 15 RPM / 500 requisições por dia). Pode ser trocado
 * por outro modelo free (ex.: `gemini-3.8-flash`) via `GEMINI_MODEL`.
 */
export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

/**
 * Workers AI free tier: 10.000 neurons por dia. O `gpt-oss-120b` é o mesmo
 * modelo da Groq e suporta function calling, necessário para as ferramentas
 * de memória do agente.
 */
export const CLOUDFLARE_MODEL = process.env.CLOUDFLARE_MODEL?.trim() || "@cf/openai/gpt-oss-120b";

/** Conta do Workers AI usada quando `CLOUDFLARE_ACCOUNT_ID` não está definido. */
const CLOUDFLARE_ACCOUNT_FALLBACK = "18659fae769c90993c4cdff11c9ff8c3";

/* -------------------------------------------------------------------------- *
 * Orçamento de saída por provedor                                              *
 * -------------------------------------------------------------------------- */

/**
 * Modelos de raciocínio (o `gpt-oss` da Groq e do Workers AI) gastam parte do
 * `maxOutputTokens` PENSANDO antes de escrever. O teto é dividido entre
 * raciocínio e texto — com teto de 700 tokens sobravam ~350 para a resposta, o
 * agente batia em `finishReason: "length"` e passava a atividade adiante sem
 * necessidade. Era isso que forçava a troca de chave cedo demais.
 *
 * Estes tetos já incluem a reserva de raciocínio; os provedores sem raciocínio
 * continuam com tetos enxutos (cada token a mais é cota diária a menos).
 */
export type AiOutputKind = "planner" | "activity" | "answer";

const OUTPUT_BUDGET: Record<"reasoning" | "plain", Record<AiOutputKind, number>> = {
  reasoning: { planner: 900, activity: 1_800, answer: 2_600 },
  plain: { planner: 600, activity: 1_000, answer: 1_400 },
};

/** `true` para modelos que reservam parte do teto para raciocínio. */
export function usesReasoningTokens(providerId: string): boolean {
  return providerId.startsWith("groq") || providerId.startsWith("cloudflare");
}

/** Teto de tokens de saída adequado ao provedor e ao tipo de trabalho. */
export function outputTokenBudget(providerId: string, kind: AiOutputKind): number {
  return OUTPUT_BUDGET[usesReasoningTokens(providerId) ? "reasoning" : "plain"][kind];
}

/**
 * Opções de raciocínio do provedor: tarefas curtas (dividir o pedido, executar
 * uma atividade) pensam pouco, a resposta final pensa um pouco mais. Menos
 * raciocínio = menos tokens gastos antes de começar a escrever.
 */
export function providerReasoningOptions(providerId: string, kind: AiOutputKind) {
  if (!providerId.startsWith("groq") || !usesReasoningTokens(providerId)) return undefined;
  return { groq: { reasoningEffort: kind === "answer" ? "medium" : "low" } } as const;
}

export type AiProvider = {
  /** Identificador curto, usado nos logs e no controle de cooldown. */
  id: string;
  /** Nome legível do provedor + modelo. */
  label: string;
  model: LanguageModel;
};

function groqApiKeys() {
  const keys = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API2,
    process.env.GROQ_API3,
    process.env.GROQ_API4,
    process.env.GROQ_API5,
    process.env.GROQ_API6,
    process.env.GROQ_API7,
  ]
    .map((key) => key?.trim())
    .filter((key): key is string => Boolean(key));

  // Chaves repetidas não ajudam: seriam só mais um 429 igual.
  return [...new Set(keys)];
}

/** Provedores configurados, na ordem em que devem ser tentados. */
export function aiProviders(): AiProvider[] {
  const providers: AiProvider[] = [];

  groqApiKeys().forEach((apiKey, index) => {
    providers.push({
      id: index === 0 ? "groq" : `groq-${index + 1}`,
      label: `Groq (${GROQ_MODEL})`,
      model: createGroq({ apiKey })(GROQ_MODEL),
    });
  });

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    providers.push({
      id: "gemini",
      label: `Gemini (${GEMINI_MODEL})`,
      model: createGoogleGenerativeAI({ apiKey: geminiKey })(GEMINI_MODEL),
    });
  }

  const cloudflareKey = process.env.CLOUDFLARE_API_KEY?.trim();
  const cloudflareAccount =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || CLOUDFLARE_ACCOUNT_FALLBACK;
  if (cloudflareKey && cloudflareAccount) {
    providers.push({
      id: "cloudflare",
      label: `Cloudflare Workers AI (${CLOUDFLARE_MODEL})`,
      model: createOpenAICompatible({
        name: "cloudflare",
        baseURL: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount}/ai/v1`,
        apiKey: cloudflareKey,
      })(CLOUDFLARE_MODEL),
    });
  }

  return providers;
}

/* -------------------------------------------------------------------------- *
 * Saúde das chaves: cooldown, provedor preferido e rotação                     *
 * -------------------------------------------------------------------------- */

export type AiErrorKind = "rate_limit" | "quota" | "auth" | "overloaded" | "transient" | "unknown";

export type AiErrorInfo = {
  kind: AiErrorKind;
  /** Quanto tempo esta chave deve ficar fora da fila. */
  cooldownMs: number;
  message: string;
};

const COOLDOWN_MS: Record<AiErrorKind, number> = {
  rate_limit: 45_000,
  quota: 12 * 60_000,
  auth: 10 * 60_000,
  overloaded: 15_000,
  transient: 8_000,
  unknown: 6_000,
};

type ProviderHealth = {
  cooldownUntil: number;
  failures: number;
  reason: string | null;
};

type AiRuntime = {
  health: Map<string, ProviderHealth>;
  /** Último provedor que respondeu bem: começa por ele na próxima mensagem. */
  preferred: string | null;
  rotation: number;
};

const RUNTIME_KEY = "__sixpoint_ai_runtime__";
const runtime: AiRuntime = ((
  globalThis as typeof globalThis & { [RUNTIME_KEY]?: AiRuntime }
)[RUNTIME_KEY] ??= {
  health: new Map(),
  preferred: null,
  // Começa num ponto aleatório do rodízio: sem isso, toda instância nova
  // (serverless) escolhia a mesma primeira chave e as outras ficavam paradas.
  rotation: Math.floor(Math.random() * 997),
});

/** Erro final quando nenhuma chave conseguiu responder. */
export class AiExhaustedError extends Error {
  /** Sugestão de espera para o cliente tentar de novo. */
  readonly retryAfterMs: number;
  readonly details: string[];

  constructor(message: string, retryAfterMs: number, details: string[]) {
    super(message);
    this.name = "AiExhaustedError";
    this.retryAfterMs = retryAfterMs;
    this.details = details;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    const causeText =
      cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
    return [error.message, causeText].filter(Boolean).join(" · ").slice(0, 600);
  }
  if (typeof error === "string") return error.slice(0, 600);
  try {
    return JSON.stringify(error).slice(0, 600);
  } catch {
    return String(error);
  }
}

function statusOf(error: unknown): number | null {
  const candidate = error as
    | { statusCode?: unknown; status?: unknown; cause?: { statusCode?: unknown } }
    | null;
  const raw = candidate?.statusCode ?? candidate?.status ?? candidate?.cause?.statusCode;
  return typeof raw === "number" ? raw : null;
}

function parseDurationMs(value: string, unit?: string): number {
  const amount = Number.parseFloat(value.replace(",", "."));
  if (!Number.isFinite(amount)) return 0;
  const normalized = (unit ?? "s").toLowerCase();
  if (normalized.startsWith("ms")) return amount;
  if (normalized.startsWith("m") && !normalized.startsWith("ms")) return amount * 60_000;
  return amount * 1000;
}

/** Extrai `retry-after` / `retryDelay` que o provedor mandou no corpo do erro. */
function retryAfterFromMessage(message: string): number | null {
  const patterns: RegExp[] = [
    /"retryDelay"\s*:\s*"(\d+(?:[.,]\d+)?)(ms|s)"/i,
    /retry[\s_-]?after["'\s:=]+(\d+(?:[.,]\d+)?)\s*(ms|s|seconds?|segundos?|m|minutes?)?/i,
    /(?:try again|tente novamente|retry)[^\d]{0,24}(\d+(?:[.,]\d+)?)\s*(ms|s|segundos?|minutes?)/i,
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) {
      const ms = parseDurationMs(match[1], match[2]);
      if (ms > 0) return Math.min(ms, 30 * 60_000);
    }
  }
  return null;
}

/** Classifica a falha e decide por quanto tempo a chave sai da fila. */
export function classifyAiError(error: unknown): AiErrorInfo {
  const message = errorMessage(error);
  const status = statusOf(error);
  const lower = message.toLowerCase();

  const isQuota =
    /per day|daily|por dia|di[áa]ri|quota|insufficient_quota|exceeded your current quota|billing/.test(
      lower,
    );
  const isRate =
    status === 429 ||
    /rate.?limit|too many requests|resource_exhausted|tokens per|requests per|slow down/.test(
      lower,
    );
  const isAuth =
    status === 401 ||
    status === 403 ||
    /invalid api key|api key not valid|unauthorized|invalid_api_key|permission denied/.test(lower);
  const isOverloaded =
    status === 503 ||
    status === 529 ||
    /overloaded|server is busy|temporarily unavailable|capacity/.test(lower);
  const isTransient =
    /fetch failed|network|econnreset|etimedout|socket hang up|timeout|timed out|aborted/.test(lower) ||
    (status !== null && status >= 500 && status < 600);

  if (isRate || isQuota) {
    const kind: AiErrorKind = isQuota ? "quota" : "rate_limit";
    const retryAfter = retryAfterFromMessage(message);
    return {
      kind,
      cooldownMs: Math.max(retryAfter ?? 0, isQuota ? COOLDOWN_MS.quota : COOLDOWN_MS.rate_limit),
      message,
    };
  }
  if (isAuth) return { kind: "auth", cooldownMs: COOLDOWN_MS.auth, message };
  if (isOverloaded) {
    const retryAfter = retryAfterFromMessage(message);
    return {
      kind: "overloaded",
      cooldownMs: Math.max(retryAfter ?? 0, COOLDOWN_MS.overloaded),
      message,
    };
  }
  if (isTransient) return { kind: "transient", cooldownMs: COOLDOWN_MS.transient, message };
  return { kind: "unknown", cooldownMs: COOLDOWN_MS.unknown, message };
}

function healthOf(id: string): ProviderHealth {
  return runtime.health.get(id) ?? { cooldownUntil: 0, failures: 0, reason: null };
}

function markSuccess(id: string) {
  runtime.health.delete(id);
  runtime.preferred = id;
}

function markFailure(id: string, info: AiErrorInfo) {
  const previous = healthOf(id);
  runtime.health.set(id, {
    cooldownUntil: Date.now() + info.cooldownMs,
    failures: previous.failures + 1,
    reason: info.kind,
  });
}

/** Marca uma chave como problemática de fora do `withAiFallback` (ex.: stream). */
export function noteProviderTrouble(id: string, error: unknown) {
  const info = classifyAiError(error);
  markFailure(id, info);
  console.warn(
    `[ai] ${id} em cooldown por ${Math.round(info.cooldownMs / 1000)}s (${info.kind}) — ${info.message.slice(0, 160)}`,
  );
  return info;
}

function cooldownRemaining(id: string): number {
  return Math.max(0, healthOf(id).cooldownUntil - Date.now());
}

/**
 * Ordem da tentativa.
 *
 * A ordem é decidida pelo ORÇAMENTO de cada chave, não por preferência fixa.
 * Antes, a chave que tinha respondido por último era sempre a primeira: uma
 * única chave atendia tudo até estourar (e as outras sete ficavam paradas — era
 * exatamente isso que aparecia nos painéis dos provedores como "chave nunca
 * usada"). Agora:
 *
 * 1. primeiro as chaves fora de cooldown, da que tem MAIS folga (RPM, cota do
 *    dia e tokens) para a mais gasta — na prática vira um rodízio entre as
 *    sete chaves da Groq, que era o desenho desde o começo;
 * 2. empate de folga desempata pelo rodízio e pela ordem pedida por quem
 *    chamou (`preferredIds`), para não repetir sempre a mesma chave;
 * 3. por último as que estão em cooldown, da que volta mais cedo para a mais
 *    tarde.
 */
function orderedProviders(providers: AiProvider[], preferredIds: string[] = []): AiProvider[] {
  const now = Date.now();
  const ready: AiProvider[] = [];
  const cooling: { provider: AiProvider; until: number }[] = [];

  for (const provider of providers) {
    const health = runtime.health.get(provider.id);
    if (health && health.cooldownUntil > now) cooling.push({ provider, until: health.cooldownUntil });
    else ready.push(provider);
  }

  if (ready.length > 1) {
    const offset = runtime.rotation % ready.length;
    runtime.rotation += 1;
    if (offset > 0) ready.push(...ready.splice(0, offset));

    // Folga arredondada: diferenças de décimos de por cento não podem ficar
    // alternando a ordem a cada mensagem.
    const slack = new Map(
      ready.map((provider) => [provider.id, Math.round(headroom(provider.id) * 1_000)]),
    );
    const rank = new Map(preferredIds.map((id, index) => [id, index]));

    ready.sort((a, b) => {
      const diff = (slack.get(b.id) ?? 0) - (slack.get(a.id) ?? 0);
      if (diff !== 0) return diff;

      const rankA = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const rankB = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;

      if (a.id === runtime.preferred) return -1;
      if (b.id === runtime.preferred) return 1;
      return 0;
    });
  }

  cooling.sort((a, b) => a.until - b.until);
  return [...ready, ...cooling.map((item) => item.provider)];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type AiFallbackOptions = {
  /** Uma nova tentativa curta quando o erro foi de rede/5xx (não de cota). */
  retryTransient?: boolean;
  /** Chaves a tentar primeiro (ex.: a que ainda tem mais orçamento). */
  preferredIds?: string[];
  /** Chaves que NÃO podem ser usadas nesta chamada (ex.: a que acabou de cortar). */
  excludeIds?: string[];
};

/**
 * Executa `run` no primeiro provedor que responder. Quem chama deve usar
 * `maxRetries: 0` na chamada do AI SDK: as tentativas extras são feitas aqui,
 * trocando de chave/modelo em vez de repetir o mesmo provedor esgotado.
 */
export async function withAiFallback<T>(
  run: (model: LanguageModel, provider: AiProvider) => Promise<T>,
  options: AiFallbackOptions = {},
): Promise<T> {
  const providers = aiProviders();

  if (providers.length === 0) {
    throw new AiExhaustedError(
      "nenhum provedor de IA configurado: defina GROQ_API_KEY, GEMINI_API_KEY ou CLOUDFLARE_API_KEY",
      0,
      [],
    );
  }

  const failures: string[] = [];
  const excluded = new Set(options.excludeIds ?? []);
  const order = orderedProviders(providers, options.preferredIds).filter(
    (provider) => !excluded.has(provider.id),
  );

  if (order.length === 0) {
    throw new AiExhaustedError(
      "nenhuma chave de IA disponível para continuar agora",
      8_000,
      ["todas as chaves foram excluídas ou estão esgotadas"],
    );
  }

  for (const provider of order) {
    const remaining = cooldownRemaining(provider.id);
    if (remaining > 0) {
      // Todas as opções já falharam há pouco: nem tenta, economiza chamada.
      failures.push(`${provider.id}: em cooldown por mais ${Math.ceil(remaining / 1000)}s`);
      continue;
    }

    // Orçamento local (RPM/cota diária) esgotado: chama a próxima chave em vez
    // de bater no rate limit do provedor.
    if (!canSpend(provider.id)) {
      failures.push(`${provider.id}: orçamento de requisições esgotado`);
      continue;
    }

    try {
      const result = await run(provider.model, provider);
      spend(provider.id);
      markSuccess(provider.id);
      return result;
    } catch (error) {
      const info = classifyAiError(error);
      markFailure(provider.id, info);
      failures.push(`${provider.id} (${info.kind}): ${info.message.slice(0, 160)}`);
      console.warn(
        `[ai] ${provider.id} falhou (${info.kind}, cooldown ${Math.round(info.cooldownMs / 1000)}s) — ${info.message.slice(0, 160)}`,
      );

      if (options.retryTransient && info.kind === "transient") {
        await sleep(220 + Math.random() * 320);
        try {
          const retried = await run(provider.model, provider);
          spend(provider.id);
          markSuccess(provider.id);
          return retried;
        } catch (retryError) {
          const retryInfo = classifyAiError(retryError);
          markFailure(provider.id, retryInfo);
          failures.push(`${provider.id} (nova tentativa): ${retryInfo.message.slice(0, 160)}`);
        }
      }
    }
  }

  const waitMs = Math.min(
    ...promptCooldowns(providers).filter((value) => value > 0),
    60_000,
  );

  throw new AiExhaustedError(
    `todos os provedores de IA falharam — ${failures.join(" | ")}`,
    Number.isFinite(waitMs) ? Math.max(waitMs, 5_000) : 15_000,
    failures,
  );
}

function promptCooldowns(providers: AiProvider[]) {
  return providers.map((provider) => cooldownRemaining(provider.id));
}

/** Estado atual das chaves — útil para logs e para a página de diagnóstico. */
export function aiHealth() {
  return aiProviders().map((provider) => {
    const health = runtime.health.get(provider.id);
    return {
      id: provider.id,
      label: provider.label,
      cooldownMs: Math.max(0, (health?.cooldownUntil ?? 0) - Date.now()),
      failures: health?.failures ?? 0,
      reason: health?.reason ?? null,
    };
  });
}

/* -------------------------------------------------------------------------- *
 * Stream resiliente                                                            *
 * -------------------------------------------------------------------------- */

/** Chunk de erro do protocolo de UI do AI SDK (`{"type":"error", ...}`). */
const UI_ERROR_CHUNK = /"type"\s*:\s*"error"/;
/** Primeiro chunk que já é conteúdo de verdade — a partir dele não dá mais para trocar. */
const UI_CONTENT_CHUNK =
  /"type"\s*:\s*"(?:text-delta|reasoning-delta|tool-input-start|tool-input-delta|tool-output-available|file|source-url|source-document|data-[a-z])/;
const UI_FINISH_CHUNK = /"type"\s*:\s*"finish"/;

const SSE_SEPARATOR = "\n\n";

/** Monta um final educado no próprio protocolo de UI (texto + finish). */
function gracefulTail(text: string) {
  const id = `grace-${Math.random().toString(36).slice(2, 10)}`;
  const chunks = [
    { type: "text-start", id },
    { type: "text-delta", id, delta: `\n\n${text}` },
    { type: "text-end", id },
    { type: "finish" },
  ];
  return chunks.map((chunk) => `data: ${JSON.stringify(chunk)}${SSE_SEPARATOR}`).join("");
}

export const STREAM_INTERRUPTED_TEXT =
  "…precisei parar por aqui: o limite das chaves de IA estourou no meio da resposta. Já reorganizei a fila — me manda a mesma mensagem de novo que eu continuo de onde paramos.";

export const STREAM_TIMEOUT_TEXT =
  "…vou encerrar por aqui para não estourar o tempo da resposta. Me chama de novo que eu sigo de onde paramos.";

export type ResilientStreamOptions = {
  providerId?: string;
  /** Marca um provedor como em cooldown quando ele falha no meio do stream. */
  onTrouble?: (providerId: string, message: string) => void;
  /** Instante (ms) em que o stream deve terminar sozinho, antes do limite da função. */
  deadline?: number;
  interruptedText?: string;
  timeoutText?: string;
  /**
   * Continua a resposta quando o provedor bate no teto de tokens
   * (`finishReason: "length"`). Recebe o texto já escrito e devolve o restante —
   * que é emendado no MESMO bloco de texto, sem parágrafo novo.
   */
  continueText?: (partial: string) => Promise<string | null>;
  /** Quantas continuações no máximo (padrão 2). */
  maxContinuations?: number;
  /**
   * A chave morreu ANTES de aparecer qualquer texto (o `gpt-oss` pensa antes de
   * escrever, então o 429 de tokens por minuto costuma cair justamente aí).
   * Como não existe trecho para emendar, a próxima chave escreve a resposta
   * inteira, num bloco novo — em vez de pedir para o usuário mandar a mensagem
   * de novo.
   */
  restartText?: () => Promise<string | null>;
  /** Quantas vezes vale recomeçar quando não há texto (padrão 1). */
  maxRestarts?: number;
};

/** Reserva de tempo: não vale começar uma continuação que não vai terminar. */
const CONTINUATION_RESERVE_MS = 6_000;

type UiEvent = {
  type?: string;
  id?: string;
  delta?: string;
  finishReason?: string;
};

function parseUiEvent(event: string): UiEvent | null {
  const line = event.trim();
  if (!line.startsWith("data:")) return null;
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return null;

  try {
    const parsed = JSON.parse(payload) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as UiEvent;
  } catch {
    return null;
  }
}

function uiEventChunk(chunk: Record<string, unknown>) {
  return `data: ${JSON.stringify(chunk)}${SSE_SEPARATOR}`;
}

/** Divide a continuação em pedaços: o texto aparece "digitando", não de uma vez. */
function continuationPieces(text: string, size = 160) {
  const pieces: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    pieces.push(text.slice(index, index + size));
  }
  return pieces;
}

/**
 * Lê o começo do stream antes de devolver ao navegador. Se o provedor estourou
 * o limite justamente agora, o AI SDK emite um chunk de erro antes de qualquer
 * conteúdo — nesse caso lançamos o erro para que `withAiFallback` tente o
 * próximo provedor.
 *
 * Depois disso o stream segue normal, mas cada evento é inspecionado:
 *
 * - erro no meio (ou tempo da função acabando) → fecha com uma mensagem amigável;
 * - `finish` com `finishReason: "length"` → a resposta bateria no teto. Em vez de
 *   entregar texto cortado, o `text-end` é segurado, a próxima chave continua a
 *   resposta a partir do último caractere (`continueText`) e o restante é
 *   emendado no mesmo bloco — o usuário vê uma resposta única e inteira.
 */
export async function resilientUiStream(
  response: Response,
  options: ResilientStreamOptions = {},
): Promise<Response> {
  const reader = response.body?.getReader();
  if (!reader) return response;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const buffered: Uint8Array[] = [];
  let seen = "";

  // fase 1: garante que o provedor começou a responder de verdade
  while (buffered.length < 24) {
    const { value, done } = await reader.read();
    if (done) break;

    if (value) {
      buffered.push(value);
      seen += decoder.decode(value, { stream: true });
    }

    if (UI_ERROR_CHUNK.test(seen)) {
      await reader.cancel().catch(() => {});
      throw new Error(`provedor retornou erro no início do stream: ${seen.slice(0, 300)}`);
    }

    if (UI_CONTENT_CHUNK.test(seen) || UI_FINISH_CHUNK.test(seen)) break;
  }

  let finished = false;
  // só encaminha eventos SSE completos: um erro cortado entre dois pacotes
  // ainda pode ser detectado (e a resposta nunca sai pela metade)
  const firstBreak = seen.lastIndexOf(SSE_SEPARATOR);
  const completeStart = firstBreak === -1 ? "" : seen.slice(0, firstBreak + SSE_SEPARATOR.length);
  let pending = seen.slice(completeStart.length);
  /** Eventos completos lidos na fase 1: passam pela mesma análise do resto. */
  let queued = completeStart;

  /** Texto acumulado por bloco (`text-start` → `text-end`). */
  const textParts = new Map<string, string>();
  /** Último bloco de texto: é nele que a continuação é emendada. */
  let lastTextId: string | null = null;
  /** `text-end` segurados: permitem continuar no MESMO bloco. */
  const heldEnds: string[] = [];
  /** Blocos que o provedor já fechou: evita `text-end` duplicado. */
  const endedIds = new Set<string>();
  let continuations = 0;
  const maxContinuations = options.maxContinuations ?? 2;
  let restarts = 0;
  const maxRestarts = options.maxRestarts ?? 1;

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (finished) return;

      const flushEnds = () => {
        while (heldEnds.length > 0) {
          controller.enqueue(encoder.encode(heldEnds.shift() as string));
        }
      };

      const finishWith = async (text: string) => {
        finished = true;
        // Fecha o bloco aberto antes de abrir o bloco da frase final.
        flushEnds();
        controller.enqueue(encoder.encode(gracefulTail(text)));
        await reader.cancel().catch(() => {});
        controller.close();
      };

      /** Emenda um trecho novo no bloco de texto que estava aberto. */
      const appendContinuation = async (id: string, text: string) => {
        for (const piece of continuationPieces(text)) {
          controller.enqueue(encoder.encode(uiEventChunk({ type: "text-delta", id, delta: piece })));
          textParts.set(id, (textParts.get(id) ?? "") + piece);
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      };

      /** Fecha o bloco aberto e o stream quando o provedor não manda `finish`. */
      const closeAfterContinuation = (id: string) => {
        finished = true;
        // Na interrupção o provedor não manda `text-end`: quem fecha o bloco
        // somos nós, senão o chat fica com o texto em "digitando" para sempre.
        if (!endedIds.has(id)) controller.enqueue(encoder.encode(uiEventChunk({ type: "text-end", id })));
        flushEnds();
        controller.enqueue(encoder.encode(uiEventChunk({ type: "finish" })));
        controller.close();
      };

      // O que já foi lido na fase 1 (inclusive um `finish` no primeiro pacote)
      // passa pela mesma análise — é justamente aí que a resposta pode ter
      // batido no teto e precisa de continuação.
      if (queued) {
        pending = queued + pending;
        queued = "";
      }

      let forwarded = false;

      while (!finished) {
        // tempo da função acabando: fecha com uma frase em vez de ser cortado
        if (options.deadline && Date.now() > options.deadline) {
          await finishWith(options.timeoutText ?? STREAM_TIMEOUT_TEXT);
          return;
        }

        // 1) processa um evento completo que já está no buffer
        const separator = pending.indexOf(SSE_SEPARATOR);

        if (separator === -1) {
          const { value, done } = await reader.read();

          if (done) {
            if (pending) {
              controller.enqueue(encoder.encode(pending));
              pending = "";
            }
            flushEnds();
            finished = true;
            controller.close();
            return;
          }

          if (!value) continue;
          pending += decoder.decode(value, { stream: true });
          continue;
        }

        const event = pending.slice(0, separator + SSE_SEPARATOR.length);
        pending = pending.slice(separator + SSE_SEPARATOR.length);

        if (UI_ERROR_CHUNK.test(event)) {
          // A chave caiu NO MEIO do texto (429 de tokens por minuto, cota,
          // sobrecarga, rede). Antes isso encerrava a resposta pedindo para o
          // usuário mandar a mensagem de novo, mesmo com outras chaves livres.
          // Agora é a mesma passagem de atividade do teto de tokens: a próxima
          // chave recebe o trecho já escrito e continua do último caractere, no
          // mesmo bloco — o usuário vê uma resposta única e inteira.
          if (options.providerId) options.onTrouble?.(options.providerId, event.slice(0, 300));

          // Nada de texto apareceu ainda: a chave caiu durante o raciocínio, então
          // não existe trecho para emendar. A próxima chave escreve a resposta
          // inteira num bloco novo. Antes este era o caso que mais terminava em
          // "me manda a mensagem de novo", mesmo com outras chaves livres.
          while (
            !lastTextId &&
            options.restartText &&
            restarts < maxRestarts &&
            (options.deadline ? options.deadline - Date.now() : Infinity) > CONTINUATION_RESERVE_MS
          ) {
            restarts += 1;
            let full: string | null = null;

            try {
              full = await options.restartText();
            } catch (error) {
              console.warn(
                "[ai] recomeçar a resposta em outra chave falhou:",
                error instanceof Error ? error.message.slice(0, 200) : error,
              );
            }

            if (full && full.trim()) {
              await reader.cancel().catch(() => {});
              const id = `restart-${Math.random().toString(36).slice(2, 10)}`;
              controller.enqueue(encoder.encode(uiEventChunk({ type: "text-start", id })));
              textParts.set(id, "");
              await appendContinuation(id, full);
              closeAfterContinuation(id);
              return;
            }
          }

          const timeLeft = options.deadline ? options.deadline - Date.now() : Infinity;
          const canContinue =
            Boolean(options.continueText) &&
            Boolean(lastTextId) &&
            continuations < maxContinuations &&
            timeLeft > CONTINUATION_RESERVE_MS;

          if (canContinue && lastTextId && options.continueText) {
            continuations += 1;
            let extra: string | null = null;

            try {
              extra = await options.continueText(textParts.get(lastTextId) ?? "");
            } catch (error) {
              console.warn(
                "[ai] continuação depois da interrupção falhou:",
                error instanceof Error ? error.message.slice(0, 200) : error,
              );
            }

            // Quem falhou não vai fechar o stream: quem fecha somos nós.
            await reader.cancel().catch(() => {});

            if (extra && extra.trim()) {
              await appendContinuation(lastTextId, extra);
              closeAfterContinuation(lastTextId);
              return;
            }
          }

          await finishWith(options.interruptedText ?? STREAM_INTERRUPTED_TEXT);
          return;
        }

        const chunk = parseUiEvent(event);
        const type = chunk?.type;
        const id = typeof chunk?.id === "string" ? chunk.id : null;

        if (type === "text-start" && id) {
          lastTextId = id;
          textParts.set(id, "");
          controller.enqueue(encoder.encode(event));
          forwarded = true;
        } else if (type === "text-delta") {
          if (id) {
            lastTextId = id;
            textParts.set(
              id,
              (textParts.get(id) ?? "") + (typeof chunk?.delta === "string" ? chunk.delta : ""),
            );
          }
          controller.enqueue(encoder.encode(event));
          forwarded = true;
        } else if (type === "text-end") {
          // Segura o fim até saber se a resposta foi cortada.
          if (id) endedIds.add(id);
          heldEnds.push(event);
        } else if (type === "finish") {
          const timeLeft = options.deadline ? options.deadline - Date.now() : Infinity;
          const canContinue =
            chunk?.finishReason === "length" &&
            Boolean(options.continueText) &&
            Boolean(lastTextId) &&
            continuations < maxContinuations &&
            timeLeft > CONTINUATION_RESERVE_MS;

          if (canContinue && lastTextId && options.continueText) {
            continuations += 1;
            const partial = textParts.get(lastTextId) ?? "";
            let extra: string | null = null;

            try {
              extra = await options.continueText(partial);
            } catch (error) {
              console.warn(
                "[ai] continuação da resposta falhou:",
                error instanceof Error ? error.message.slice(0, 200) : error,
              );
            }

            if (extra && extra.trim()) {
              await appendContinuation(lastTextId, extra);
              forwarded = true;
            }
          }

          flushEnds();
          controller.enqueue(encoder.encode(event));
          finished = true;
          controller.close();
          return;
        } else {
          controller.enqueue(encoder.encode(event));
          forwarded = true;
        }

        // Devolve o controle ao cliente antes de continuar (streaming de verdade).
        if (forwarded) return;
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
