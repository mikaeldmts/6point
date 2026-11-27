/**
 * PUSH — notificações do navegador (PWA), sem serviço externo.
 *
 * Usa a Push API padrão da web com `web-push` (VAPID). As assinaturas ficam
 * na tabela `push_subscriptions` (uma por navegador/dispositivo do usuário).
 * Sem as chaves VAPID configuradas, o push fica desligado e o resto do app
 * continua funcionando — os lembretes seguem pelo Telegram e pelo sino.
 */

import * as webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { notificationsEnabled } from "@/lib/notification-prefs";

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  /** "system" (padrão) ignora as preferências; os demais respeitam o menu. */
  kind?: "reminder" | "nudge" | "system";
};

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export function pushConfigured() {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim() &&
      process.env.VAPID_PRIVATE_KEY?.trim(),
  );
}

function ensureConfigured() {
  if (!pushConfigured()) {
    throw new Error("Push não configurado (defina VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).");
  }
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT?.trim() || "mailto:contato@6point.app",
    process.env.VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );
}

/** Chave pública para o navegador criar a assinatura (applicationServerKey). */
export function pushPublicKey() {
  return pushConfigured() ? process.env.VAPID_PUBLIC_KEY!.trim() : null;
}

/** Salva (ou atualiza) a assinatura de um dispositivo do usuário. */
export async function savePushSubscription(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
) {
  const admin = createAdminClient();

  // O endpoint é único por navegador; se já existia, atualiza as chaves.
  const { error } = await admin.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    { onConflict: "endpoint" },
  );

  if (error) throw new Error(`push_subscriptions: ${error.message}`);
}

export async function deletePushSubscription(endpoint: string) {
  const admin = createAdminClient();
  await admin.from("push_subscriptions").delete().eq("endpoint", endpoint);
}

/** Envia para todos os dispositivos do usuário; devolve quantos entregaram. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!pushConfigured()) return 0;

  // O usuário desligou este tipo de aviso no menu de configurações.
  const kind = payload.kind ?? "system";
  if (kind !== "system" && !(await notificationsEnabled(userId, kind))) return 0;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);

  if (error) {
    console.error("[push] falha ao buscar assinaturas:", error.message);
    return 0;
  }

  const rows = (data ?? []) as PushSubscriptionRow[];
  if (rows.length === 0) return 0;

  ensureConfigured();
  let delivered = 0;
  const stale: string[] = [];

  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          JSON.stringify(payload),
          { TTL: 3600 },
        );
        delivered += 1;
      } catch (error) {
        // 404/410: o usuário limpou o navegador ou revogou a permissão.
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          stale.push(row.endpoint);
        } else {
          console.error("[push] falha ao enviar:", error instanceof Error ? error.message : error);
        }
      }
    }),
  );

  if (stale.length > 0) {
    await admin.from("push_subscriptions").delete().in("endpoint", stale);
  }

  return delivered;
}

/** Envia para vários usuários (usado no disparo em lote dos lembretes). */
export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<number> {
  if (userIds.length === 0) return 0;
  let delivered = 0;
  for (const userId of new Set(userIds)) {
    delivered += await sendPushToUser(userId, payload);
  }
  return delivered;
}
