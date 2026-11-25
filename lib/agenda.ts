/**
 * AGENDA — compromissos do usuário.
 *
 * Três coisas acontecem aqui:
 *
 * 1. **Detecção**: `parseAgendaText` lê a mensagem do usuário e reconhece
 *    compromissos escritos do jeito brasileiro ("reunião amanhã às 15h",
 *    "dentista dia 3 de dezembro", "entrega na sexta"). O agente também pode
 *    registrar compromissos pela ferramenta `create_agenda_event`, que entende
 *    melhor o contexto; a detecção é a rede de segurança para quando o modelo
 *    esquece de chamar a ferramenta.
 * 2. **Lembrete no dia**: `agendaRemindersForDay` devolve os compromissos de um
 *    dia (fuso de São Paulo) ainda sem aviso, e `markTelegramNotified` marca os
 *    que já foram avisados. Quem dispara é a rota `/api/agenda/notify`.
 * 3. **Notificação no app**: os mesmos eventos alimentam o sino do app web
 *    (`/api/agenda`), que mostra o que é de hoje e destaca o que ainda não foi
 *    visto.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import type { AgendaEvent } from "@/lib/types";

/** Fuso oficial da agenda: o Brasil não tem mais horário de verão (UTC-3). */
export const AGENDA_TIMEZONE = "America/Sao_Paulo";
export const AGENDA_UTC_OFFSET_HOURS = 3;

/** Regras de agenda que entram no system prompt do agente. */
export const AGENDA_RULES = `AGENDA E COMPROMISSOS:
- Sempre que o usuário mencionar um compromisso com data — reunião, consulta, entrevista, prova, entrega, prazo, pagamento, viagem, voo, aniversário, almoço, aula, treino — registre com create_agenda_event.
- O campo starts_at é ISO 8601 no fuso -03:00 (ex.: 2026-12-03T15:00:00-03:00). Converta "amanhã", "sexta", "dia 3" usando a data de hoje informada acima.
- Se o usuário não disser o horário, use 09:00 e diga que pode ajustar.
- Se ele mudar data/horário, use update_agenda_event; se cancelar, use cancel_agenda_event. Nunca crie um compromisso duplicado: quando estiver em dúvida, consulte list_agenda antes.
- Os lembretes do dia chegam pelo Telegram (quando a conta está vinculada) e pelo sino de notificações do app.`;

const SP_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: AGENDA_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function stripAccents(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/** Dia atual em São Paulo, no formato YYYY-MM-DD. */
export function saoPauloDay(date = new Date()): string {
  return SP_DAY.format(date);
}

type CalendarDay = { year: number; month: number; day: number };

function calendarDay(day = saoPauloDay()): CalendarDay {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month, day: date };
}

function addDays(day: CalendarDay, amount: number): CalendarDay {
  const value = new Date(Date.UTC(day.year, day.month - 1, day.day));
  value.setUTCDate(value.getUTCDate() + amount);
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
  };
}

/** Meia-noite e fim do dia em São Paulo, em ISO (para consultar `timestamptz`). */
export function dayWindow(day = saoPauloDay()) {
  return {
    from: `${day}T00:00:00-03:00`,
    to: `${day}T23:59:59.999-03:00`,
  };
}

/** Instante real de um horário de São Paulo. */
function spInstant(day: CalendarDay, hour: number, minute: number): Date {
  return new Date(
    Date.UTC(day.year, day.month - 1, day.day, hour + AGENDA_UTC_OFFSET_HOURS, minute),
  );
}

function weekdayOf(day: CalendarDay) {
  return new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
}

/* -------------------------------------------------------------------------- *
 * Detecção de compromissos na mensagem                                        *
 * -------------------------------------------------------------------------- */

const MONTHS: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6,
};

/** Palavras que indicam compromisso (a data sozinha não basta). */
const COMMITMENT_CUE =
  /\b(reuniao|reuniao|compromisso|consulta|dentista|medic[oa]|entrevista|prova|entrega|prazo|pagamento|pagar|aniversario|viagem|voo|almoco|jantar|encontro|liga(r|cao)|buscar|levar|aula|treino|apresentacao|evento|agendad[oa]|marcad[oa]|tenho|vou)\b/;

type DetectedAppointment = {
  title: string;
  startsAt: Date;
  /** `false` quando o horário foi assumido (09:00). */
  hasTime: boolean;
};

function findDay(raw: string, day: CalendarDay): { day: CalendarDay; hasDate: boolean } {
  const text = stripAccents(raw).toLowerCase();

  if (/\bdepois de amanha\b/.test(text)) return { day: addDays(day, 2), hasDate: true };
  if (/\bamanha\b/.test(text)) return { day: addDays(day, 1), hasDate: true };
  if (/\bhoje\b/.test(text)) return { day, hasDate: true };

  const relative = text.match(/\bdaqui a\s+(\d{1,2})\s+dias?\b/);
  if (relative) {
    return { day: addDays(day, Math.min(365, Number(relative[1]))), hasDate: true };
  }

  const numeric = text.match(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?\b/);
  if (numeric) {
    const date = Number(numeric[1]);
    const month = Number(numeric[2]);
    let year = numeric[3] ? Number(numeric[3]) : day.year;
    if (year < 100) year += 2000;
    if (date >= 1 && date <= 31 && month >= 1 && month <= 12) {
      const candidate: CalendarDay = { year, month, day: date };
      const time = spInstant(candidate, 23, 59).getTime();
      if (!numeric[3] && time < Date.now() - 86_400_000) {
        return { day: { ...candidate, year: year + 1 }, hasDate: true };
      }
      return { day: candidate, hasDate: true };
    }
  }

  const named = text.match(/\b(\d{1,2})\s+de\s+([a-z]+)(?:\s+de\s+(\d{4}))?\b/);
  if (named && MONTHS[named[2]]) {
    const date = Number(named[1]);
    const month = MONTHS[named[2]];
    let year = named[3] ? Number(named[3]) : day.year;
    if (date >= 1 && date <= 31) {
      const candidate: CalendarDay = { year, month, day: date };
      if (!named[3] && spInstant(candidate, 23, 59).getTime() < Date.now() - 86_400_000) {
        year += 1;
      }
      return { day: { year, month, day: date }, hasDate: true };
    }
  }

  const bareDay = text.match(/\bdia\s+(\d{1,2})\b/);
  if (bareDay) {
    const date = Number(bareDay[1]);
    if (date >= 1 && date <= 31) {
      const current: CalendarDay = { year: day.year, month: day.month, day: date };
      if (spInstant(current, 23, 59).getTime() < Date.now() - 86_400_000) {
        const nextMonth = new Date(Date.UTC(day.year, day.month, 1));
        return {
          day: { year: nextMonth.getUTCFullYear(), month: nextMonth.getUTCMonth() + 1, day: date },
          hasDate: true,
        };
      }
      return { day: current, hasDate: true };
    }
  }

  const weekday = text.match(
    /\b(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:\s*-?\s*feira)?\b/,
  );
  if (weekday && WEEKDAYS[weekday[1]] !== undefined) {
    const target = WEEKDAYS[weekday[1]];
    let delta = (target - weekdayOf(day) + 7) % 7;
    if (delta === 0) delta = 7;
    return { day: addDays(day, delta), hasDate: true };
  }

  return { day, hasDate: false };
}

function findTime(raw: string): { hour: number; minute: number; hasTime: boolean } {
  const text = stripAccents(raw).toLowerCase();

  if (/\bmeio[- ]?dia\b/.test(text)) return { hour: 12, minute: 0, hasTime: true };
  if (/\bmeia[- ]?noite\b/.test(text)) return { hour: 0, minute: 0, hasTime: true };

  const withMinutes = text.match(/\b(\d{1,2})\s*[:h]\s*(\d{2})\b/);
  if (withMinutes) {
    const hour = Number(withMinutes[1]);
    const minute = Number(withMinutes[2]);
    if (hour <= 23 && minute <= 59) return { hour, minute, hasTime: true };
  }

  const hourWithPeriod = text.match(/\b(\d{1,2})\s*(?:horas?|h)\b(?:\s*(?:da|de)\s*(manha|tarde|noite))?/);
  const asHour = text.match(/\bas\s+(\d{1,2})\b(?:\s*(?:e|:)\s*(\d{1,2}))?(?:\s*(?:da|de)\s*(manha|tarde|noite))?/);
  const match = hourWithPeriod ?? asHour;

  if (match) {
    let hour = Number(match[1]);
    const minute = match[2] && Number(match[2]) <= 59 ? Number(match[2]) : 0;
    const period = match[3] ?? (text.match(/\b(manha|tarde|noite)\b/)?.[1] ?? "");

    if (period === "tarde" || period === "noite") {
      if (hour < 12) hour += 12;
    } else if (hour < 8) {
      // "às 3" é mais provável que seja 15h do que 3h da manhã.
      hour += 12;
    }

    if (hour <= 23) return { hour, minute, hasTime: true };
  }

  const periodOnly = text.match(/\b(manha|tarde|noite)\b/);
  if (periodOnly) {
    const hour = periodOnly[1] === "manha" ? 9 : periodOnly[1] === "tarde" ? 15 : 20;
    return { hour, minute: 0, hasTime: false };
  }

  return { hour: 9, minute: 0, hasTime: false };
}

function cleanTitle(sentence: string) {
  const trimmed = sentence
    .replace(/^[\s\-–—•*>#]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);

  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Compromissos reconhecidos numa mensagem. Só devolve algo quando há data E
 * (horário OU palavra de compromisso) — assim "reunião amanhã" entra, mas
 * "amanhã eu te conto" não vira agenda.
 */
export function parseAgendaText(text: string, now = new Date()): DetectedAppointment[] {
  const today = calendarDay(saoPauloDay(now));
  const sentences = text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 8)
    .slice(0, 12);

  const found: DetectedAppointment[] = [];
  const seen = new Set<string>();

  for (const sentence of sentences) {
    const normalized = stripAccents(sentence).toLowerCase();

    // Pergunta não é compromisso: "o que eu tenho dia 3 às 15h?" é consulta à
    // agenda, não um evento novo.
    if (/\?\s*$/.test(sentence)) continue;
    if (/^(o que|que dia|quando|qual|quais|como|quem|quanto|tem algo|tenho algo)\b/.test(normalized.slice(0, 24))) {
      continue;
    }

    const { day, hasDate } = findDay(sentence, today);
    if (!hasDate) continue;

    const { hour, minute, hasTime } = findTime(sentence);
    if (!hasTime && !COMMITMENT_CUE.test(normalized)) continue;

    const title = cleanTitle(sentence);
    if (!title) continue;

    const startsAt = spInstant(day, hour, minute);
    if (startsAt.getTime() < now.getTime() - 86_400_000) continue;

    const key = `${title.toLowerCase()}@${startsAt.toISOString().slice(0, 16)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    found.push({ title, startsAt, hasTime });
  }

  return found.slice(0, 4);
}

/* -------------------------------------------------------------------------- *
 * Banco                                                                       *
 * -------------------------------------------------------------------------- */

export type AgendaInput = {
  title: string;
  details?: string | null;
  /** ISO 8601 (de preferência com fuso). */
  starts_at: string;
  source?: "chat" | "telegram" | "manual";
  remind_on_day?: boolean;
};

export type AgendaCreateResult = {
  event?: AgendaEvent;
  duplicate?: boolean;
  error?: string;
};

function normalizeTitle(title: string) {
  return stripAccents(title).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Cria o compromisso evitando duplicata no mesmo dia com o mesmo título. */
export async function createAgendaEvent(
  userId: string,
  input: AgendaInput,
): Promise<AgendaCreateResult> {
  const startsAt = new Date(input.starts_at);
  const title = input.title.replace(/\s+/g, " ").trim().slice(0, 160);

  if (!title) return { error: "title_required" };
  if (Number.isNaN(startsAt.getTime())) return { error: "invalid_date" };

  const admin = createAdminClient();
  const windowFrom = new Date(startsAt.getTime() - 86_400_000).toISOString();
  const windowTo = new Date(startsAt.getTime() + 86_400_000).toISOString();

  const { data: nearby } = await admin
    .from("agenda_events")
    .select("id, title, starts_at, status")
    .eq("user_id", userId)
    .neq("status", "cancelled")
    .gte("starts_at", windowFrom)
    .lte("starts_at", windowTo);

  const duplicate = (nearby ?? []).find(
    (row) =>
      normalizeTitle(String(row.title)) === normalizeTitle(title) &&
      Math.abs(new Date(String(row.starts_at)).getTime() - startsAt.getTime()) < 3_600_000,
  );

  if (duplicate) {
    return { event: duplicate as unknown as AgendaEvent, duplicate: true };
  }

  const { data, error } = await admin
    .from("agenda_events")
    .insert({
      user_id: userId,
      title,
      details: input.details?.trim() ? input.details.trim().slice(0, 2000) : null,
      starts_at: startsAt.toISOString(),
      source: input.source ?? "chat",
      remind_on_day: input.remind_on_day ?? true,
    })
    .select("*")
    .single();

  if (error || !data) return { error: error?.message ?? "insert_failed" };
  return { event: data as AgendaEvent };
}

export async function listAgendaEvents(
  userId: string,
  options: { from?: string; to?: string } = {},
): Promise<AgendaEvent[]> {
  const admin = createAdminClient();
  const from = options.from ?? new Date(Date.now() - 86_400_000).toISOString();
  const to = options.to ?? new Date(Date.now() + 30 * 86_400_000).toISOString();

  const { data } = await admin
    .from("agenda_events")
    .select("*")
    .eq("user_id", userId)
    .gte("starts_at", from)
    .lte("starts_at", to)
    .order("starts_at", { ascending: true })
    .limit(200);

  return (data ?? []) as AgendaEvent[];
}

export type AgendaPatch = {
  title?: string;
  details?: string | null;
  starts_at?: string;
  status?: "scheduled" | "done" | "cancelled";
  acknowledged_at?: string | null;
};

export async function updateAgendaEvent(
  userId: string,
  id: string,
  patch: AgendaPatch,
): Promise<{ event?: AgendaEvent; error?: string }> {
  const admin = createAdminClient();
  const update: Record<string, unknown> = {};

  if (patch.title) update.title = patch.title.trim().slice(0, 160);
  if (patch.details !== undefined) {
    update.details = patch.details?.trim() ? patch.details.trim().slice(0, 2000) : null;
  }
  if (patch.starts_at) {
    const startsAt = new Date(patch.starts_at);
    if (Number.isNaN(startsAt.getTime())) return { error: "invalid_date" };
    update.starts_at = startsAt.toISOString();
    // Mudou o horário: precisa de um novo lembrete no dia.
    update.telegram_notified_at = null;
  }
  if (patch.status) update.status = patch.status;
  if (patch.acknowledged_at !== undefined) update.acknowledged_at = patch.acknowledged_at;

  if (Object.keys(update).length === 0) return { error: "nothing_to_update" };

  const { data, error } = await admin
    .from("agenda_events")
    .update(update)
    .eq("id", id)
    .eq("user_id", userId)
    .select("*")
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "not_found" };
  return { event: data as AgendaEvent };
}

export async function cancelAgendaEvent(userId: string, id: string) {
  return updateAgendaEvent(userId, id, { status: "cancelled" });
}

/** Detecção + gravação: usada depois de cada mensagem do usuário. */
export async function detectAndStoreAgenda(
  userId: string,
  text: string,
  source: "chat" | "telegram" = "chat",
): Promise<AgendaEvent[]> {
  const detected = parseAgendaText(text);
  if (detected.length === 0) return [];

  const created: AgendaEvent[] = [];
  for (const item of detected) {
    const result = await createAgendaEvent(userId, {
      title: item.title,
      starts_at: item.startsAt.toISOString(),
      details: item.hasTime ? null : "Horário não informado — usei 09:00 como padrão.",
      source,
    });
    if (result.event && !result.duplicate) created.push(result.event);
  }
  return created;
}

/* -------------------------------------------------------------------------- *
 * Lembretes do dia (Telegram)                                                 *
 * -------------------------------------------------------------------------- */

export type AgendaReminder = AgendaEvent & { telegram_chat_id: number };

/** Compromissos de hoje que ainda não foram avisados no Telegram. */
export async function agendaRemindersForDay(day = saoPauloDay()): Promise<AgendaReminder[]> {
  const admin = createAdminClient();
  const { from, to } = dayWindow(day);

  const { data: events } = await admin
    .from("agenda_events")
    .select("*")
    .eq("status", "scheduled")
    .eq("remind_on_day", true)
    .is("telegram_notified_at", null)
    .gte("starts_at", from)
    .lte("starts_at", to)
    .order("starts_at", { ascending: true });

  const rows = (events ?? []) as AgendaEvent[];
  if (rows.length === 0) return [];

  const userIds = [...new Set(rows.map((event) => event.user_id))];
  const { data: links } = await admin
    .from("telegram_links")
    .select("user_id, telegram_user_id")
    .in("user_id", userIds);

  const chatByUser = new Map<string, number>();
  for (const link of links ?? []) {
    chatByUser.set(String(link.user_id), Number(link.telegram_user_id));
  }

  return rows
    .map((event) => {
      const chatId = chatByUser.get(event.user_id);
      return chatId ? { ...event, telegram_chat_id: chatId } : null;
    })
    .filter((event): event is AgendaReminder => event !== null);
}

export async function markTelegramNotified(ids: string[]) {
  if (ids.length === 0) return;
  const admin = createAdminClient();
  await admin
    .from("agenda_events")
    .update({ telegram_notified_at: new Date().toISOString() })
    .in("id", ids);
}

/** Texto do lembrete enviado pelo Telegram. */
export function reminderMessage(event: AgendaEvent, day = saoPauloDay()) {
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: AGENDA_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(event.starts_at));

  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: AGENDA_TIMEZONE,
    day: "2-digit",
    month: "long",
  }).format(new Date(event.starts_at));

  const today = saoPauloDay() === day;

  return [
    `Lembrete da agenda — ${today ? "hoje" : dateLabel}`,
    "",
    `${time} · ${event.title}`,
    event.details ? `\n${event.details}` : "",
    "",
    "Bom compromisso. O 6point está aqui se precisar preparar algo.",
  ]
    .filter(Boolean)
    .join("\n");
}
