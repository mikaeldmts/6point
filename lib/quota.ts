import { createAdminClient } from "@/lib/supabase/admin";
import { getSystemSettings } from "@/lib/settings";

export type DailyQuota = {
  /** Limite efetivo de mensagens por dia; 0 = sem limite. */
  limit: number;
  used: number;
  unlimited: boolean;
  allowed: boolean;
};

/** Início do dia em UTC (o servidor roda em UTC). */
export function todayStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Cota do usuário: a própria, se o admin definiu em `profiles.daily_message_limit`,
 * senão a global de `system_settings`. 0 = sem limite.
 */
export async function effectiveDailyLimit(userId: string): Promise<number> {
  const settings = await getSystemSettings();

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("daily_message_limit")
      .eq("id", userId)
      .maybeSingle();

    const own = (data as { daily_message_limit?: unknown } | null)?.daily_message_limit;
    // null/ausente = sem cota própria: vale a cota global do painel.
    // (`Number(null)` é 0 — tratar assim faria todo mundo virar "sem limite"
    // e ignoraria a cota definida no admin.)
    if (own !== null && own !== undefined && own !== "") {
      const value = Number(own);
      if (Number.isFinite(value) && value >= 0) return Math.floor(value);
    }
  } catch {
    // Coluna ainda não criada: vale só a cota global.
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

    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

/**
 * Consulta a cota antes de enviar uma mensagem ao agente.
 * `null` = tabela de consumo ausente: não bloqueia nada.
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
  try {
    const admin = createAdminClient();
    await admin.from("message_usage").insert({ user_id: userId, source });
  } catch {
    // Sem a tabela, a cota fica apenas informativa.
  }
}

/** Consumo de hoje por usuário (para o painel admin). */
export async function countTodayByUser(): Promise<Map<string, number>> {
  const counts = new Map<string, number>();

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("message_usage")
      .select("user_id")
      .gte("created_at", todayStart().toISOString());

    for (const row of (data ?? []) as { user_id: string }[]) {
      counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
    }
  } catch {
    // Sem a tabela, ninguém tem consumo medido.
  }

  return counts;
}
