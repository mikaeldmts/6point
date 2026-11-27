/**
 * PERGUNTA DO DIA — "gostaria de anotar algo hoje?"
 *
 * Até três cutucões por dia (09:00, 15:00 e 20:30 em São Paulo), cada um com
 * uma pergunta diferente, para lembrar o usuário de registrar o que importa.
 * É o empurrãozinho que transforma o 6point em hábito — e cada resposta vira
 * nó no mapa neural.
 *
 * Como sai:
 * - web/PWA: push do navegador (service worker), entregue mesmo com o app fechado
 *   quando `/api/agenda/notify` (cron) dispara;
 * - app Android: notificação local agendada pelo próprio aparelho (`lib/native-notifications`),
 *   que não depende de servidor no ar;
 * - o cron da Vercel também chama isto, então quem não abriu o app no horário
 *   ainda recebe (dentro dos limites do plano free).
 *
 * Idempotência: `nudge_log` guarda (usuário, dia, horário). A mesma pergunta
 * nunca sai duas vezes, mesmo que cron e atividade do app coincidam.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUser } from "@/lib/push";
import { getNotificationPrefs } from "@/lib/notification-prefs";
import { AGENDA_TIMEZONE, saoPauloDay } from "@/lib/agenda";
import { NUDGE_SLOTS } from "@/lib/nudge-slots";

export { NUDGE_SLOTS };

/** Tolerância: um horário ainda vale por até 3h (o app pode ficar fechado). */
const DUE_WINDOW_MINUTES = 180;

const NUDGE_MESSAGES = [
  "Gostaria de anotar algo hoje? Pode falar por voz — eu registro no seu mapa.",
  "Tem algo na cabeça que vale guardar? Um assunto, uma ideia, um sentimento.",
  "Um minuto para registrar o que importa hoje. O que aconteceu?",
  "Como você está agora? Isso também vira memória.",
  "Alguma coisa que você não quer esquecer desta semana?",
  "Quer despejar o dia aqui? Eu organizo em nós e conexões.",
];

function clockInSaoPaulo(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: AGENDA_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function minutesOf(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

/** Horário devido agora (o mais recente dentro da janela) ou null. */
export function dueNudgeSlot(now = new Date()): string | null {
  const current = minutesOf(clockInSaoPaulo(now));
  let due: string | null = null;
  for (const slot of NUDGE_SLOTS) {
    const elapsed = current - minutesOf(slot);
    if (elapsed >= 0 && elapsed <= DUE_WINDOW_MINUTES) due = slot;
  }
  return due;
}

/** Mensagem do dia/horário — estável para o mesmo par (dia, slot). */
export function nudgeMessage(day: string, slot: string) {
  const seed = [...`${day}:${slot}`].reduce((total, char) => total + char.charCodeAt(0), 0);
  return NUDGE_MESSAGES[seed % NUDGE_MESSAGES.length];
}

/**
 * Envia a pergunta do dia para um usuário, se for a hora e se ainda não saiu.
 * Devolve `true` quando uma notificação foi entregue.
 */
export async function dispatchNudgeForUser(userId: string, now = new Date()): Promise<boolean> {
  const slot = dueNudgeSlot(now);
  if (!slot) return false;
  if (!(await getNotificationPrefs(userId)).nudges) return false;

  const day = saoPauloDay(now);
  const admin = createAdminClient();

  const { data: already } = await admin
    .from("nudge_log")
    .select("slot")
    .eq("user_id", userId)
    .eq("day", day)
    .eq("slot", slot)
    .maybeSingle();

  if (already) return false;

  const delivered = await sendPushToUser(userId, {
    title: "6point",
    body: nudgeMessage(day, slot),
    url: "/app",
    tag: `nudge-${slot}`,
    kind: "nudge",
  }).catch((error) => {
    console.error("[nudge] push falhou:", error instanceof Error ? error.message : error);
    return 0;
  });

  if (delivered === 0) return false;

  await admin
    .from("nudge_log")
    .upsert({ user_id: userId, day, slot }, { onConflict: "user_id,day,slot", ignoreDuplicates: true });

  return true;
}

/**
 * Rotina do cron: percorre quem tem a pergunta ligada e um dispositivo
 * registrado. É barato — uma consulta por lista + o envio em si.
 */
export async function dispatchDueNudges(
  now = new Date(),
): Promise<{ sent: number; skipped: number }> {
  const slot = dueNudgeSlot(now);
  if (!slot) return { sent: 0, skipped: 0 };

  const admin = createAdminClient();
  const day = saoPauloDay(now);

  const { data: profiles, error } = await admin
    .from("profiles")
    .select("id")
    .eq("notify_nudges", true)
    .limit(500);

  // Coluna ainda não criada (banco antigo): não inventa destinatários.
  if (error || !profiles) return { sent: 0, skipped: 0 };

  const { data: subscriptions } = await admin.from("push_subscriptions").select("user_id");
  const withPush = new Set((subscriptions ?? []).map((row) => String(row.user_id)));

  const { data: sentToday } = await admin
    .from("nudge_log")
    .select("user_id")
    .eq("day", day)
    .eq("slot", slot);
  const alreadySent = new Set((sentToday ?? []).map((row) => String(row.user_id)));

  let sent = 0;
  for (const profile of profiles) {
    const userId = String(profile.id);
    if (!withPush.has(userId) || alreadySent.has(userId)) continue;
    if (await dispatchNudgeForUser(userId, now)) sent += 1;
  }

  return { sent, skipped: profiles.length - sent };
}
