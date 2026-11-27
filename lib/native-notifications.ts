"use client";

/**
 * NOTIFICAÇÕES LOCAIS (app Android) — o equivalente nativo do push.
 *
 * O WebView do Android não recebe web push (isso exigiria FCM com credenciais
 * do Firebase). Em vez disso, o próprio aparelho agenda os avisos:
 *
 * - lembretes de compromisso: 1 hora antes e na hora, a partir dos eventos da
 *   agenda (reagendados a cada carga da agenda);
 * - pergunta do dia: três horários repetidos por dia (09:00, 15:00, 20:30),
 *   ligados/desligados pelo menu de configurações.
 *
 * Tudo local: sem servidor, sem serviço pago e funcionando com o app fechado.
 * Na web essas funções não fazem nada — lá quem entrega é o push do navegador.
 */

import { Capacitor } from "@capacitor/core";
import type { AgendaEvent } from "@/lib/types";
import { NUDGE_SLOTS } from "@/lib/nudge-slots";

const CHANNEL_ID = "6point";

type NativePrefs = { reminders: boolean; nudges: boolean };

function native() {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

/** Id numérico estável (o plugin exige inteiro de 32 bits). */
function idOf(key: string) {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) % 2_147_483_647;
  }
  return hash || 1;
}

function timeLabel(startsAt: number) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(startsAt));
}

async function prepare() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");

  let status = await LocalNotifications.checkPermissions();
  if (status.display !== "granted") {
    status = await LocalNotifications.requestPermissions();
  }
  if (status.display !== "granted") return null;

  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: "Lembretes do 6point",
      description: "Compromissos da agenda e a pergunta do dia.",
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // canal já existe
  }

  return LocalNotifications;
}

async function cancelOurs(LocalNotifications: Awaited<ReturnType<typeof prepare>>) {
  if (!LocalNotifications) return;
  const pending = await LocalNotifications.getPending();
  const ours = pending.notifications
    .filter((notification) => (notification.extra as { app?: string } | undefined)?.app === "6point")
    .map((notification) => ({ id: notification.id }));

  if (ours.length > 0) await LocalNotifications.cancel({ notifications: ours });
}

/**
 * Refaz o agendamento completo a partir da agenda + preferências.
 * Chamado quando o usuário abre a agenda e quando muda o menu de notificações.
 */
export async function syncNativeNotifications(events: AgendaEvent[], prefs: NativePrefs) {
  if (!native()) return;

  try {
    const LocalNotifications = await prepare();
    if (!LocalNotifications) return;

    await cancelOurs(LocalNotifications);

    const notifications = [];
    const now = Date.now();
    const limit = now + 30 * 86_400_000;

    if (prefs.reminders) {
      for (const event of events) {
        if (event.status !== "scheduled") continue;
        const startsAt = new Date(event.starts_at).getTime();
        if (Number.isNaN(startsAt) || startsAt > limit) continue;

        const time = timeLabel(startsAt);
        const hourBefore = startsAt - 60 * 60 * 1000;

        if (hourBefore > now) {
          notifications.push({
            id: idOf(`${event.id}:hour`),
            title: "Falta 1 hora",
            body: `${time} — ${event.title}`,
            schedule: { at: new Date(hourBefore), allowWhileIdle: true },
            channelId: CHANNEL_ID,
            extra: { app: "6point", kind: "reminder", url: "/app" },
          });
        }

        if (startsAt > now) {
          notifications.push({
            id: idOf(`${event.id}:start`),
            title: `Agora: ${event.title}`,
            body: event.details?.trim() ? event.details.slice(0, 160) : `Marcado para ${time}.`,
            schedule: { at: new Date(startsAt), allowWhileIdle: true },
            channelId: CHANNEL_ID,
            extra: { app: "6point", kind: "reminder", url: "/app" },
          });
        }
      }
    }

    if (prefs.nudges) {
      for (const slot of NUDGE_SLOTS) {
        const [hour, minute] = slot.split(":").map(Number);
        notifications.push({
          id: idOf(`nudge:${slot}`),
          title: "6point",
          body: "Gostaria de anotar algo hoje?",
          schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
          channelId: CHANNEL_ID,
          extra: { app: "6point", kind: "nudge", url: "/app" },
        });
      }
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
  } catch (error) {
    console.warn(
      "[native] não deu para agendar as notificações:",
      error instanceof Error ? error.message : error,
    );
  }
}
