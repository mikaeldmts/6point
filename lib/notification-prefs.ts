/**
 * Preferências de notificação do usuário.
 *
 * Ficam em `profiles.notify_reminders` e `profiles.notify_nudges` — assim valem
 * para todos os dispositivos (web, PWA e app Android) sem sincronização extra.
 * Colunas ausentes (banco antigo) significam "ligado": o padrão é avisar.
 */

import { createAdminClient } from "@/lib/supabase/admin";

/** "reminder" = compromissos da agenda; "nudge" = pergunta do dia. */
export type NotificationKind = "reminder" | "nudge";

export type NotificationPrefs = {
  reminders: boolean;
  nudges: boolean;
};

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  reminders: true,
  nudges: true,
};

function normalize(row: { notify_reminders?: unknown; notify_nudges?: unknown } | null): NotificationPrefs {
  return {
    reminders: row?.notify_reminders === false ? false : true,
    nudges: row?.notify_nudges === false ? false : true,
  };
}

export async function getNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("notify_reminders, notify_nudges")
      .eq("id", userId)
      .maybeSingle();

    // Colunas ainda não criadas no banco: mantém tudo ligado.
    if (error) return DEFAULT_NOTIFICATION_PREFS;
    return normalize(data);
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export async function setNotificationPrefs(
  userId: string,
  patch: Partial<NotificationPrefs>,
): Promise<NotificationPrefs> {
  const update: Record<string, unknown> = {};
  if (patch.reminders !== undefined) update.notify_reminders = Boolean(patch.reminders);
  if (patch.nudges !== undefined) update.notify_nudges = Boolean(patch.nudges);

  if (Object.keys(update).length === 0) return getNotificationPrefs(userId);

  const admin = createAdminClient();
  const { error } = await admin
    .from("profiles")
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq("id", userId);

  if (error) throw new Error(error.message);
  return getNotificationPrefs(userId);
}

/** Checagem usada antes de enviar qualquer push. */
export async function notificationsEnabled(userId: string, kind: NotificationKind): Promise<boolean> {
  const prefs = await getNotificationPrefs(userId);
  return kind === "reminder" ? prefs.reminders : prefs.nudges;
}
