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
 *    Ela é conservadora de propósito: só registra com hora dita pelo usuário e
 *    assunto de compromisso (ou pedido explícito). Pergunta, hipótese e frase
 *    sem hora nunca viram evento — na voz não existe "?", então a checagem olha
 *    o começo da frase e expressões como "algum"/"será que".
 * 2. **Lembretes no Telegram**: `dispatchDueReminders` envia o resumo do dia
 *    (a partir das 08:00 no fuso de São Paulo) e o aviso de "1 hora antes" de
 *    cada compromisso. Os gatilhos são as atividades do usuário (chat, sino do
 *    app, bot do Telegram) e o cron `/api/agenda/notify` (vercel.json).
 * 3. **Notificação no app**: os mesmos eventos alimentam o sino do app web
 *    (`/api/agenda`), que mostra o que é de hoje e destaca o que ainda não foi
 *    visto.
 */

import { createAdminClient } from "@/lib/supabase/admin";
import { sendTelegramMessage } from "@/lib/telegram";
import { sendPushToUser } from "@/lib/push";
import type { AgendaEvent } from "@/lib/types";

/** Fuso oficial da agenda: o Brasil não tem mais horário de verão (UTC-3). */
export const AGENDA_TIMEZONE = "America/Sao_Paulo";
export const AGENDA_UTC_OFFSET_HOURS = 3;

/** Regras de agenda que entram no system prompt do agente. */
export const AGENDA_RULES = `AGENDA E COMPROMISSOS (AGENDA SÓ SE O USUÁRIO PEDIR):
- Criar evento na agenda (e o nó correspondente no mapa neural) é uma AÇÃO, não uma anotação automática. Só use create_agenda_event quando o usuário pedir de forma direta — "marca", "agenda", "anota", "cria um lembrete", "me lembra" — ou declarar claramente um compromisso próprio com data e hora ("tenho reunião com o cliente amanhã às 15h").
- Pergunta sobre a agenda é CONSULTA, nunca criação: "tenho algum compromisso amanhã?", "o que tem pra sexta?", "tem algo marcado?", "qual meu próximo compromisso?". Responda com list_agenda e não crie nada.
- Nunca transforme hipótese, desejo, plano vago ou comentário de passagem em evento: "talvez eu vá ao dentista", "preciso marcar alguma coisa", "queria ver isso semana que vem". Nesses casos, no máximo ofereça registrar — sem chamar a ferramenta.
- Nunca invente horário. Se o usuário pediu para anotar mas não disse a hora, pergunte o horário em UMA frase curta. Use 09:00 só quando ele pedir explicitamente para anotar sem hora.
- O campo starts_at é ISO 8601 no fuso -03:00 (ex.: 2026-12-03T15:00:00-03:00). Converta "amanhã", "sexta", "dia 3" usando a data de hoje informada acima.
- Se ele mudar data/horário, use update_agenda_event; se cancelar, use cancel_agenda_event. Nunca crie um compromisso duplicado: quando estiver em dúvida, consulte list_agenda antes.
- Cada compromisso gera DOIS avisos no Telegram (conta vinculada): o resumo do dia (a partir das 08:00) e um lembrete 1 hora antes. O sino do app também avisa.`;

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

/**
 * Palavras que indicam compromisso (a data sozinha não basta).
 *
 * Verbos genéricos como "tenho", "vou", "pagar" e "ligar" ficavam de fora de
 * propósito: eles aparecem em pergunta ("eu tenho algum compromisso amanhã?") e
 * em conversa fiada, e era isso que enchia a agenda de eventos inventados.
 */
const COMMITMENT_CUE =
  /\b(reunia\w*|compromisso|consulta|dentista|medic[oa]|entrevista|prova|entregar|entrega|prazo|pagamento|aniversario|viagem|voo|almoc\w*|jant\w*|encontro|aula|treino|apresentacao|evento|cirurgia|exame)\b/;

/** Pedido explícito para registrar algo na agenda. */
const AGENDA_REQUEST =
  /\b(agenda|agendar|agende|marca|marcar|marque|anota|anotar|anote|adiciona|adicionar|adiciono|coloca|colocar|lembra|lembrar|lembrete|avisa|avisar|registra|registrar|nao esquece|nao esquecer)\b/;

/**
 * Pergunta não é compromisso — e na voz quase nunca existe "?", então o começo
 * da frase e algumas expressões entregam a intenção de consulta.
 */
const QUESTION_START =
  /^(o que|que dia|quando|qual|quais|como|quem|quanto|cade|sera que|voce|voces|tu |me diz|sabe se|existe|da pra|e possivel|posso|poderia|pode me|tem |tem como|teria como|gostaria de saber|queria saber)/;
const QUESTION_CUE =
  /\b(algum|alguma|algo|sera que|voce sabe|voce tem|voce pode|consegue ver|tem como|teria como|ne)\b/;

/** Hipótese, desejo ou plano vago: não vira evento sozinho. */
const HYPOTHETICAL_CUE =
  /\b(talvez|acho que|queria|gostaria|pretendo|pensando em|estou pensando|to pensando|se eu|caso eu|nao sei se|vou ver se)\b/;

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
    if (QUESTION_START.test(normalized.slice(0, 40)) || QUESTION_CUE.test(normalized)) continue;
    if (HYPOTHETICAL_CUE.test(normalized)) continue;

    const { day, hasDate } = findDay(sentence, today);
    if (!hasDate) continue;

    const { hour, minute, hasTime } = findTime(sentence);
    // Só anota o que dá para anotar direito: hora dita pelo usuário e assunto que
    // é de fato um compromisso (ou um pedido explícito de registro). Sem hora, o
    // agente pergunta em vez de inventar 09:00.
    if (!hasTime) continue;
    if (!COMMITMENT_CUE.test(normalized) && !AGENDA_REQUEST.test(normalized)) continue;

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
    // Mudou o horário: os dois lembretes precisam ser reenviados.
    update.telegram_notified_at = null;
    update.day_digest_sent_at = null;
    update.hour_before_sent_at = null;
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
 * Lembretes do Telegram — dois avisos por compromisso                         *
 *                                                                             *
 *   1. **Resumo do dia**: um resumo com todos os compromissos daquele dia,     *
 *      disparado a partir das 08:00 no fuso de São Paulo.                      *
 *   2. **1 hora antes**: aviso individual faltando 1 hora para o compromisso.  *
 *                                                                             *
 * Não dependemos de um cron dedicado (nem toda hospedagem free tem): qualquer  *
 * atividade do usuário — mensagem no chat, sino da agenda no app, mensagem no  *
 * Telegram — dispara `dispatchDueRemindersForUser`, que é barato (uma consulta *
 * indexada quando não há nada pendente). O cron da Vercel (vercel.json) cobre  *
 * os dias em que o usuário não abre nada, dentro dos limites do plano free.    *
 * -------------------------------------------------------------------------- */

export type AgendaReminder = AgendaEvent & { telegram_chat_id: number };
export type ReminderKind = "day" | "hour";

/** Quem ainda merece aviso (compromissos de hoje e da próxima hora). */
async function pendingReminderEvents(): Promise<AgendaEvent[]> {
  const admin = createAdminClient();
  const now = new Date();

  // Janela folgada: cobre o resumo do dia de hoje e o "1h antes" dos
  // compromissos que começam nas próximas ~26h (e não deixa lixo antigo).
  const from = new Date(now.getTime() - 6 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 26 * 60 * 60 * 1000);

  const { data } = await admin
    .from("agenda_events")
    .select("*")
    .eq("status", "scheduled")
    .eq("remind_on_day", true)
    .gte("starts_at", from.toISOString())
    .lte("starts_at", to.toISOString())
    .order("starts_at", { ascending: true });

  return (data ?? []) as AgendaEvent[];
}

async function chatIdsFor(userIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (userIds.length === 0) return map;

  const admin = createAdminClient();
  const { data: links } = await admin
    .from("telegram_links")
    .select("user_id, telegram_user_id")
    .in("user_id", userIds);

  for (const link of links ?? []) {
    map.set(String(link.user_id), Number(link.telegram_user_id));
  }
  return map;
}

/** Hora do dia (0–23) no fuso da agenda. */
function saoPauloHour(date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: AGENDA_TIMEZONE,
      hour: "2-digit",
      hour12: false,
    }).format(date),
  );
}

/**
 * Classifica os lembretes que vencem agora.
 * - resumo do dia: evento é de hoje (SP), já passou das 08:00 e não foi enviado;
 * - 1h antes: falta menos de 1 hora (e o compromisso ainda não começou, com
 *   10 minutos de tolerância para não perder por atraso de processamento).
 */
export function dueReminders(
  events: AgendaEvent[],
  now = new Date(),
): { day: AgendaEvent[]; hour: AgendaEvent[] } {
  const today = saoPauloDay(now);
  const hourOfDay = saoPauloHour(now);
  const due: { day: AgendaEvent[]; hour: AgendaEvent[] } = { day: [], hour: [] };

  for (const event of events) {
    const startsAt = new Date(event.starts_at);
    const sameDay = saoPauloDay(startsAt) === today;

    if (sameDay && hourOfDay >= 8 && !event.day_digest_sent_at && !event.telegram_notified_at) {
      due.day.push(event);
    }

    const oneHourBefore = startsAt.getTime() - 60 * 60 * 1000;
    if (
      !event.hour_before_sent_at &&
      now.getTime() >= oneHourBefore &&
      now.getTime() <= startsAt.getTime() + 10 * 60 * 1000
    ) {
      due.hour.push(event);
    }
  }

  return due;
}

export function dayDigestMessage(events: AgendaEvent[]): string {
  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: AGENDA_TIMEZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(new Date(events[0].starts_at));

  const lines = events.map((event) => {
    const time = new Intl.DateTimeFormat("pt-BR", {
      timeZone: AGENDA_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(event.starts_at));
    return `• ${time} — ${event.title}`;
  });

  return [
    `Bom dia! Sua agenda de ${dateLabel}:`,
    "",
    ...lines,
    "",
    "Avisarei 1 hora antes de cada um. Bom compromisso.",
  ].join("\n");
}

export function hourBeforeMessage(event: AgendaEvent): string {
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: AGENDA_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(event.starts_at));

  return [
    `Falta 1 hora: ${time} — ${event.title}`,
    event.details ? `\n${event.details}` : "",
    "",
    "Dá tempo de se preparar. O 6point está aqui se precisar.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Marca que o aviso foi enviado. Se as colunas novas ainda não existirem no
 * banco, cai para o aviso único antigo (melhor avisar duas vezes que nenhuma). */
async function markReminderSent(ids: string[], kind: ReminderKind) {
  if (ids.length === 0) return;
  const admin = createAdminClient();
  const column = kind === "day" ? "day_digest_sent_at" : "hour_before_sent_at";

  const { error } = await admin
    .from("agenda_events")
    .update({ [column]: new Date().toISOString() })
    .in("id", ids);

  if (error) {
    console.error(`[agenda] coluna ${column} indisponível: ${error.message}`);
    await markTelegramNotified(ids);
  }
}

type DispatchResult = { sent: number; failed: number };

/** Envia e marca um grupo de eventos; usada por dispatchDue* abaixo.
 * Manda pelo Telegram (se o usuário vinculou) e pelo push do navegador (PWA)
 * em paralelo — basta um dos dois entregar para marcar como enviado. */
async function sendReminderGroup(
  events: AgendaEvent[],
  chatId: number | undefined,
  kind: ReminderKind,
): Promise<DispatchResult> {
  const text =
    kind === "day"
      ? dayDigestMessage(events)
      : hourBeforeMessage(events[0]);

  const title = kind === "day" ? "Seus compromissos de hoje" : "Lembrete de compromisso";

  const [pushed, telegramOk] = await Promise.all([
    sendPushToUser(events[0].user_id, {
      title,
      body: text,
      url: "/app",
      tag: `agenda-${kind}`,
      // Respeita o "Lembretes de compromissos" do menu de configurações.
      kind: "reminder",
    }).catch((error) => {
      console.error(
        `[agenda] push (${kind}) falhou:`,
        error instanceof Error ? error.message : error,
      );
      return 0;
    }),
    chatId
      ? sendTelegramMessage(chatId, text)
          .then(() => true)
          .catch((error) => {
            console.error(
              `[agenda] lembrete (${kind}) não enviado para ${chatId}:`,
              error instanceof Error ? error.message : error,
            );
            return false;
          })
      : Promise.resolve(false),
  ]);

  if (pushed > 0 || telegramOk) {
    await markReminderSent(events.map((event) => event.id), kind);
    return { sent: 1, failed: 0 };
  }
  return { sent: 0, failed: 1 };
}

function groupByUser(events: AgendaEvent[], chatByUser: Map<string, number>) {
  const groups = new Map<string, AgendaEvent[]>();
  for (const event of events) {
    // Agrupa mesmo sem Telegram: o push do navegador cobre esses usuários.
    const chatId = chatByUser.get(event.user_id);
    const key = `${event.user_id}:${chatId ?? "push"}`;
    const list = groups.get(key) ?? [];
    list.push(event);
    groups.set(key, list);
  }
  return groups;
}

/** Rotina completa (todos os usuários): usada pelo cron `/api/agenda/notify`. */
export async function dispatchDueReminders(now = new Date()): Promise<DispatchResult> {
  const events = await pendingReminderEvents();
  if (events.length === 0) return { sent: 0, failed: 0 };

  const due = dueReminders(events, now);
  const chatByUser = await chatIdsFor([...new Set(events.map((event) => event.user_id))]);

  let sent = 0;
  let failed = 0;

  for (const list of groupByUser(due.day, chatByUser).values()) {
    const result = await sendReminderGroup(list, chatByUser.get(list[0].user_id), "day");
    sent += result.sent;
    failed += result.failed;
  }
  for (const list of groupByUser(due.hour, chatByUser).values()) {
    for (const event of list) {
      const result = await sendReminderGroup([event], chatByUser.get(event.user_id), "hour");
      sent += result.sent;
      failed += result.failed;
    }
  }

  return { sent, failed };
}

/** Apenas para um usuário: usada pelos gatilhos de atividade (chat, sino, bot). */
export async function dispatchDueRemindersForUser(
  userId: string,
  now = new Date(),
): Promise<DispatchResult> {
  const events = (await pendingReminderEvents()).filter((event) => event.user_id === userId);
  if (events.length === 0) return { sent: 0, failed: 0 };

  const due = dueReminders(events, now);
  const chatId = (await chatIdsFor([userId])).get(userId);

  let sent = 0;
  let failed = 0;

  if (due.day.length > 0) {
    const result = await sendReminderGroup(due.day, chatId, "day");
    sent += result.sent;
    failed += result.failed;
  }
  for (const event of due.hour) {
    const result = await sendReminderGroup([event], chatId, "hour");
    sent += result.sent;
    failed += result.failed;
  }

  return { sent, failed };
}

/** Evita disparar a checagem a cada poll do sino: no máximo 1x por minuto. */
const lastDispatchAt = new Map<string, number>();
export function shouldDispatchReminders(userId: string, now = Date.now()): boolean {
  const last = lastDispatchAt.get(userId) ?? 0;
  if (now - last < 60_000) return false;
  lastDispatchAt.set(userId, now);
  return true;
}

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

  const chatByUser = await chatIdsFor([...new Set(rows.map((event) => event.user_id))]);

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
