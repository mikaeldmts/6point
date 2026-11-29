import { createAdminClient } from "@/lib/supabase/admin";
import { getSystemSettings } from "@/lib/settings";

export type DailyQuota = {
  /** Limite efetivo de mensagens por dia; 0 = sem limite. */
  limit: number;
  used: number;
  unlimited: boolean;
  allowed: boolean;
};

/**
 * Resultado de consumir uma mensagem.
 *
 * `recorded: false` = a mensagem NÃO foi contabilizada (tabela ausente, falha
 * do banco, RPC indisponível). Antes isso era engolido em silêncio: o contador
 * ficava em 0 para sempre e a cota definida no painel simplesmente não valia.
 * Agora quem chama precisa decidir o que fazer — a rota do chat recusa quando
 * existe limite configurado, porque sem contador não há como cumpri-lo.
 */
export type QuotaDecision = DailyQuota & {
  recorded: boolean;
  /** De onde veio a decisão: função atômica no banco ou o caminho em JS. */
  via: "rpc" | "js";
};

/** Início do dia em UTC (o servidor roda em UTC). */
export function todayStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Log único para não inundar os logs a cada requisição. */
function warnOnce(key: string, message: string, detail: unknown) {
  const seen = warnOnceSeen;
  if (seen.has(key)) return;
  seen.add(key);
  console.error(`[quota] ${message}`, detail instanceof Error ? detail.message : detail);
}

const warnOnceSeen = new Set<string>();

function describe(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return "";
  return [error.code, error.message].filter(Boolean).join(" · ");
}

/** Falha do PostgREST por ausência da função/tabela: dá para seguir sem ela. */
function isMissing(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  const code = error.code ?? "";
  return (
    code === "42883" || // função inexistente
    code === "42P01" || // tabela inexistente
    code === "PGRST202" || // função fora do cache do schema
    /does not exist|schema cache/i.test(error.message ?? "")
  );
}

/**
 * Cota do usuário: a própria, se o admin definiu em `profiles.daily_message_limit`,
 * senão a global de `system_settings`. 0 = sem limite.
 */
export async function effectiveDailyLimit(userId: string): Promise<number> {
  const settings = await getSystemSettings();

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("daily_message_limit")
      .eq("id", userId)
      .maybeSingle();

    if (error) warnOnce("profile-limit", "não consegui ler a cota do perfil", describe(error));

    const own = (data as { daily_message_limit?: unknown } | null)?.daily_message_limit;
    // null/ausente = sem cota própria: vale a cota global do painel.
    // (`Number(null)` é 0 — tratar assim faria todo mundo virar "sem limite"
    // e ignoraria a cota definida no admin.)
    if (own !== null && own !== undefined && own !== "") {
      const value = Number(own);
      if (Number.isFinite(value) && value >= 0) return Math.floor(value);
    }
  } catch (error) {
    warnOnce("profile-client", "cliente admin indisponível ao ler a cota do perfil", error);
  }

  return settings.daily_message_limit;
}

/** Quantas mensagens o usuário já gastou hoje. `null` = não foi possível medir. */
export async function countTodayMessages(userId: string): Promise<number | null> {
  try {
    const admin = createAdminClient();
    const { count, error } = await admin
      .from("message_usage")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", todayStart().toISOString());

    if (error) {
      warnOnce(
        "usage-count",
        "não consegui contar as mensagens do dia (a tabela message_usage existe? veja supabase/schema.sql)",
        describe(error),
      );
      return null;
    }
    return count ?? 0;
  } catch (error) {
    warnOnce("usage-client", "cliente admin indisponível ao contar mensagens", error);
    return null;
  }
}

/**
 * Consulta a cota antes de enviar uma mensagem ao agente (usada pelo badge).
 * `null` = não foi possível medir o consumo hoje.
 */
export async function checkDailyQuota(userId: string): Promise<DailyQuota | null> {
  const used = await countTodayMessages(userId);
  if (used === null) return null;

  const limit = await effectiveDailyLimit(userId);
  if (limit <= 0) return { limit: 0, used, unlimited: true, allowed: true };

  return { limit, used, unlimited: false, allowed: used < limit };
}

/** Registra uma mensagem enviada (app ou Telegram). */
export async function recordMessage(userId: string, source: "app" | "telegram") {
  return insertUsage(userId, source);
}

async function insertUsage(userId: string, source: "app" | "telegram") {
  try {
    const admin = createAdminClient();
    // `.select()` devolve o erro de verdade em vez de "deu certo, confia".
    const { error } = await admin.from("message_usage").insert({ user_id: userId, source }).select("id");
    if (error) {
      warnOnce("usage-insert", "não consegui gravar o consumo da mensagem", describe(error));
      return false;
    }
    return true;
  } catch (error) {
    warnOnce("usage-insert-client", "cliente admin indisponível ao gravar consumo", error);
    return false;
  }
}

/**
 * COTA ATÔMICA — uma chamada que decide e registra.
 *
 * Primeiro tenta `consume_message_quota` no banco: contar e inserir na mesma
 * transação, com trava na linha do perfil, então dois envios simultâneos não
 * furam o limite. Se a função ainda não foi criada (banco antigo), cai para o
 * caminho em JS — o mesmo que já existia, agora com erro visível.
 */
export async function consumeDailyQuota(
  userId: string,
  source: "app" | "telegram" = "app",
): Promise<QuotaDecision | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("consume_message_quota", {
      p_user_id: userId,
      p_source: source,
    });

    if (!error && data) {
      const payload = data as {
        allowed?: unknown;
        limit?: unknown;
        used?: unknown;
        unlimited?: unknown;
      };
      const limit = Number(payload.limit ?? 0) || 0;
      const unlimited = payload.unlimited === true || limit <= 0;
      return {
        limit: unlimited ? 0 : limit,
        used: Number(payload.used ?? 0) || 0,
        unlimited,
        allowed: payload.allowed !== false,
        recorded: true,
        via: "rpc",
      };
    }

    if (error && !isMissing(error)) {
      warnOnce("rpc", "consume_message_quota falhou; usando o caminho alternativo", describe(error));
    }
    if (error && isMissing(error)) {
      warnOnce(
        "rpc-missing",
        "função consume_message_quota ausente: rode o SQL novo de supabase/schema.sql para a cota ficar atômica",
        describe(error),
      );
    }
  } catch (error) {
    warnOnce("rpc-client", "cliente admin indisponível para consumir cota", error);
  }

  // Caminho alternativo (sem a função no banco).
  const used = await countTodayMessages(userId);
  if (used === null) {
    // Sem contador não há como cumprir a cota: quem chama decide (a rota recusa
    // quando existe limite configurado).
    const limit = await effectiveDailyLimit(userId);
    return {
      limit: limit > 0 ? limit : 0,
      used: 0,
      unlimited: limit <= 0,
      allowed: true,
      recorded: false,
      via: "js",
    };
  }

  const limit = await effectiveDailyLimit(userId);
  if (limit <= 0) {
    const recorded = await insertUsage(userId, source);
    return { limit: 0, used, unlimited: true, allowed: true, recorded, via: "js" };
  }

  if (used >= limit) {
    return { limit, used, unlimited: false, allowed: false, recorded: true, via: "js" };
  }

  const recorded = await insertUsage(userId, source);
  return {
    limit,
    used: recorded ? used + 1 : used,
    unlimited: false,
    allowed: true,
    recorded,
    via: "js",
  };
}

/** Consumo de hoje por usuário (para o painel admin). */
export async function countTodayByUser(): Promise<Map<string, number>> {
  const counts = new Map<string, number>();

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("message_usage")
      .select("user_id")
      .gte("created_at", todayStart().toISOString());

    if (error) {
      warnOnce("usage-admin", "não consegui ler o consumo do dia no painel", describe(error));
      return counts;
    }

    for (const row of (data ?? []) as { user_id: string }[]) {
      counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
    }
  } catch (error) {
    warnOnce("usage-admin-client", "cliente admin indisponível ao ler o consumo", error);
  }

  return counts;
}

/**
 * A cota está sendo medida de verdade? O painel admin mostra um aviso quando
 * não está — sem isso, "limite definido e ninguém bloqueado" era invisível.
 */
export async function quotaHealth(): Promise<{
  measured: boolean;
  atomic: boolean;
  detail: string | null;
}> {
  let measured = false;
  let detail: string | null = null;

  try {
    const admin = createAdminClient();
    const { error } = await admin
      .from("message_usage")
      .select("id", { count: "exact", head: true })
      .limit(1);

    measured = !error;
    if (error) detail = describe(error);
  } catch (error) {
    detail = error instanceof Error ? error.message : String(error);
  }

  let atomic = false;
  try {
    const admin = createAdminClient();
    // Uma chamada com usuário inexistente: só verifica se a função existe.
    const { error } = await admin.rpc("consume_message_quota", {
      p_user_id: "00000000-0000-0000-0000-000000000000",
      p_source: "app",
    });
    atomic = !(error && isMissing(error));
  } catch {
    atomic = false;
  }

  return { measured, atomic, detail };
}
