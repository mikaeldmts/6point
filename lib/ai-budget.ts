/**
 * Orçamento de requisições por provedor de IA.
 *
 * Cada chave free (Groq, Gemini, Workers AI) tem dois limites que precisam ser
 * respeitados antes de a chave ser chamada: requisições por minuto (janela
 * deslizante de 60 s) e requisições/tokens por dia (reset 00:00 UTC).
 *
 * O estado vive no processo (mesmo lugar em que `lib/ai.ts` guarda o cooldown).
 * Em serverless cada instância tem o seu, mas o cooldown/limite do provedor
 * continua valendo: a instância que erra coloca a chave em cooldown, e a
 * contagem local evita que uma única instância estoure o RPM sozinha — que é
 * justamente o caso de um prompt dividido em vários agentes em paralelo.
 */

const MINUTE_MS = 60_000;

export type AiBudgetLimits = {
  /** Requisições por minuto. */
  rpm: number;
  /** Requisições por dia (UTC). */
  dailyRequests: number;
  /** Tokens por dia (UTC); estimativa, não é o número oficial do provedor. */
  dailyTokens: number;
};

/**
 * Limites conservadores (um pouco abaixo do free tier oficial) para deixar
 * margem para chamadas feitas fora deste processo.
 *
 * Groq: ~30 RPM e ~200K tokens/dia por chave. O `gpt-oss` é um modelo de
 * raciocínio: os tokens que ele pensa entram na conta do dia, então o teto de
 * tokens é o que mais pesa — é ele que decide a troca de chave.
 * Gemini flash-lite: ~15 RPM e ~500 requisições/dia.
 * Workers AI: ~10K neurons/dia (≈120K tokens) e ~20 RPM.
 */
const LIMITS: Record<"groq" | "gemini" | "cloudflare", AiBudgetLimits> = {
  groq: { rpm: 28, dailyRequests: 900, dailyTokens: 195_000 },
  gemini: { rpm: 14, dailyRequests: 450, dailyTokens: 300_000 },
  cloudflare: { rpm: 18, dailyRequests: 250, dailyTokens: 120_000 },
};

/**
 * Estimativa de tokens de uma chamada (entrada + raciocínio + saída). Serve para
 * não começar um trabalho numa chave que já está quase no teto diário: melhor
 * passar para outra chave ANTES de a chamada falhar no meio.
 */
export const CALL_TOKEN_ESTIMATE = 2_600;

export function budgetLimits(providerId: string): AiBudgetLimits {
  if (providerId.startsWith("groq")) return LIMITS.groq;
  if (providerId.startsWith("gemini")) return LIMITS.gemini;
  return LIMITS.cloudflare;
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

type DayUsage = { requests: number; tokens: number; reasoning: number };

type BudgetRuntime = {
  day: string;
  /** Timestamps das requisições da última janela (podados ao ler). */
  windows: Map<string, number[]>;
  /** Consumo do dia por provedor. */
  days: Map<string, DayUsage>;
};

const RUNTIME_KEY = "__sixpoint_ai_budget__";
const runtime: BudgetRuntime = ((
  globalThis as typeof globalThis & { [RUNTIME_KEY]?: BudgetRuntime }
)[RUNTIME_KEY] ??= { day: utcDay(), windows: new Map(), days: new Map() });

/** Zera as contagens quando o dia UTC virou. */
function syncDay() {
  const today = utcDay();
  if (runtime.day !== today) {
    runtime.day = today;
    runtime.windows.clear();
    runtime.days.clear();
  }
}

export function requestsLastMinute(providerId: string): number {
  syncDay();
  const now = Date.now();
  const hits = runtime.windows.get(providerId) ?? [];
  const recent = hits.filter((timestamp) => now - timestamp < MINUTE_MS);
  runtime.windows.set(providerId, recent);
  return recent.length;
}

export function dayUsage(providerId: string): DayUsage {
  syncDay();
  return runtime.days.get(providerId) ?? { requests: 0, tokens: 0, reasoning: 0 };
}

/** Registra uma requisição feita ao provedor. */
export function spend(providerId: string) {
  syncDay();
  const hits = runtime.windows.get(providerId) ?? [];
  hits.push(Date.now());
  runtime.windows.set(providerId, hits);

  const day = dayUsage(providerId);
  const reasoning = day.reasoning ?? 0;
  runtime.days.set(providerId, { requests: day.requests + 1, tokens: day.tokens, reasoning });
}

/**
 * Soma os tokens que o provedor informou ter gastado. `reasoningTokens` é só
 * informativo (já está dentro de `tokens`): serve para ver no diagnóstico
 * quanto da cota do `gpt-oss` foi consumido pensando.
 */
export function addTokens(providerId: string, tokens: number, reasoningTokens = 0) {
  const amount = Math.max(0, Math.round(tokens));
  const reasoning = Math.max(0, Math.round(reasoningTokens));
  if (amount === 0 && reasoning === 0) return;
  syncDay();
  const day = dayUsage(providerId);
  runtime.days.set(providerId, {
    requests: day.requests,
    tokens: day.tokens + amount,
    reasoning: (day.reasoning ?? 0) + reasoning,
  });
}

type UsageLike = {
  totalTokens?: number;
  reasoningTokens?: number;
  outputTokenDetails?: { reasoningTokens?: number };
} | null;

/** Registra o `usage` do AI SDK, separando os tokens de raciocínio. */
export function addUsage(providerId: string, usage: unknown) {
  const record = usage as UsageLike;
  const total = Math.max(0, Math.round(record?.totalTokens ?? 0));
  const reasoning = Math.max(
    0,
    Math.round(record?.outputTokenDetails?.reasoningTokens ?? record?.reasoningTokens ?? 0),
  );
  addTokens(providerId, total, reasoning);
}

/**
 * Dá para chamar esta chave agora?
 *
 * `reserveRequests` mantém algumas requisições livres para chamadas futuras
 * (por exemplo: o agente final não pode ficar sem nenhuma chave porque os
 * agentes auxiliares consumiram todas).
 */
export function canSpend(
  providerId: string,
  reserveRequests = 0,
  expectedTokens = 0,
): boolean {
  const limits = budgetLimits(providerId);
  const day = dayUsage(providerId);
  return (
    requestsLastMinute(providerId) < Math.max(1, limits.rpm - reserveRequests) &&
    day.requests < Math.max(1, limits.dailyRequests - reserveRequests) &&
    // Uma chave quase no teto de tokens não começa trabalho que não vai caber.
    day.tokens + Math.max(0, expectedTokens) <= limits.dailyTokens
  );
}

/** 0 = esgotado, 1 = intacto. Usado para escolher quem trabalha primeiro. */
export function headroom(providerId: string): number {
  const limits = budgetLimits(providerId);
  const day = dayUsage(providerId);
  const rpmLeft = (limits.rpm - requestsLastMinute(providerId)) / limits.rpm;
  const dayLeft = (limits.dailyRequests - day.requests) / limits.dailyRequests;
  const tokenLeft = (limits.dailyTokens - day.tokens) / limits.dailyTokens;
  return Math.max(0, Math.min(rpmLeft, dayLeft, tokenLeft));
}

/** Estado atual do orçamento — usado nos logs e na página de diagnóstico. */
export function budgetSnapshot(providerIds: string[]) {
  return providerIds.map((id) => {
    const limits = budgetLimits(id);
    const day = dayUsage(id);
    return {
      id,
      rpmUsed: requestsLastMinute(id),
      rpmLimit: limits.rpm,
      requestsToday: day.requests,
      requestsLimit: limits.dailyRequests,
      tokensToday: day.tokens,
      reasoningToday: day.reasoning ?? 0,
      tokensLimit: limits.dailyTokens,
      headroom: Number(headroom(id).toFixed(3)),
    };
  });
}
