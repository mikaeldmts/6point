"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { syncNativeNotifications } from "@/lib/native-notifications";
import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  PencilIcon,
  PlusIcon,
} from "@/components/icons";
import type { AgendaEvent } from "@/lib/types";

/**
 * Agenda do app — sino + painel de gestão.
 *
 * O usuário administra de verdade os compromissos: cria à mão, edita título e
 * horário, conclui ou cancela, e vê tudo separado por dia. O lembrete oficial
 * continua sendo o do Telegram (resumo do dia + 1 hora antes); este painel é o
 * aviso dentro do próprio app. O poll de 1 minuto também dispara os lembretes
 * que venceram (a rota GET cuida disso no servidor).
 *
 * O painel é desenhado num portal para o `body`: o mapa tem `overflow-hidden` e
 * um painel ancorado no cabeçalho seria cortado.
 */

const TIME_ZONE = "America/Sao_Paulo";

const dayKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeLabel = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const dayLabel = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "2-digit",
  month: "short",
});

/** localStorage dos compromissos já avisados pelo navegador. */
const SEEN_STORAGE = "6point:agenda-web-notified";

/** "YYYY-MM-DDTHH:mm" para o input datetime-local, no fuso da agenda. */
function localInputValue(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
}

type Draft = { title: string; when: string; details: string };

const emptyDraft: Draft = { title: "", when: "", details: "" };

function splitEvents(events: AgendaEvent[], today: string) {
  const sorted = [...events].sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );

  const dayOf = (event: AgendaEvent) => dayKey.format(new Date(event.starts_at));

  return {
    today: sorted.filter((event) => event.status === "scheduled" && dayOf(event) === today),
    closed: sorted.filter((event) => event.status !== "scheduled" && dayOf(event) === today),
    next: sorted
      .filter((event) => event.status === "scheduled" && dayOf(event) > today)
      .slice(0, 30),
  };
}

export default function AgendaBell({ userId }: { userId: string }) {
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);
  const [formError, setFormError] = useState<string | null>(null);
  const notifiedRef = useMemo(() => new Set<string>(), []);
  /** Preferências de notificação (usadas pelo agendador nativo do Android). */
  const [notifyPrefs, setNotifyPrefs] = useState({ reminders: true, nudges: true });

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/agenda?days=21", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { events?: AgendaEvent[] };
      setEvents(data.events ?? []);
    } catch {
      // sem conexão: mantém a última lista
    }
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  // No app Android quem entrega os avisos é o próprio aparelho: a cada carga
  // da agenda o agendamento local é refeito com estes eventos.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void syncNativeNotifications(events, notifyPrefs);
  }, [events, notifyPrefs]);

  // Preferências salvas no menu de configurações (e mudanças em tempo real).
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    void fetch("/api/notifications", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { prefs?: { reminders: boolean; nudges: boolean } } | null) => {
        if (!cancelled && data?.prefs) setNotifyPrefs(data.prefs);
      })
      .catch(() => {});

    function onChange(event: Event) {
      const detail = (event as CustomEvent<{ reminders: boolean; nudges: boolean }>).detail;
      if (detail) setNotifyPrefs(detail);
    }

    window.addEventListener("6point:notifications", onChange);
    return () => {
      cancelled = true;
      window.removeEventListener("6point:notifications", onChange);
    };
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  // Compromisso novo aparece na hora, sem esperar o intervalo.
  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof createSupabaseBrowserClient>["channel"]> | null = null;
    try {
      const supabase = createSupabaseBrowserClient();
      channel = supabase
        .channel(`agenda-${userId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "agenda_events", filter: `user_id=eq.${userId}` },
          () => void load(),
        )
        .subscribe();
    } catch {
      // Realtime indisponível: a leitura periódica continua.
    }

    return () => {
      if (!channel) return;
      try {
        createSupabaseBrowserClient().removeChannel(channel);
      } catch {
        // ignore
      }
    };
  }, [load, userId]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }

    setPermission(Notification.permission);
    try {
      const stored = JSON.parse(window.localStorage.getItem(SEEN_STORAGE) ?? "[]") as unknown;
      if (Array.isArray(stored)) {
        for (const id of stored) notifiedRef.add(String(id));
      }
    } catch {
      // localStorage bloqueado: sem histórico de avisos
    }
  }, [notifiedRef]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const today = dayKey.format(new Date());
  const { today: todays, closed, next } = useMemo(() => splitEvents(events, today), [events, today]);
  const pending = todays.filter((event) => !event.acknowledged_at).length;

  // Notificação do próprio navegador para os compromissos de hoje.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }

    const fresh = todays.filter(
      (event) => !event.acknowledged_at && !notifiedRef.has(event.id),
    );
    if (fresh.length === 0) return;

    for (const event of fresh.slice(0, 3)) {
      try {
        new Notification("Compromisso hoje", {
          body: `${timeLabel.format(new Date(event.starts_at))} · ${event.title}`,
          tag: event.id,
          icon: "/icons/icon-192.png",
        });
        notifiedRef.add(event.id);
      } catch {
        // navegador bloqueou: o sino continua mostrando
      }
    }

    try {
      window.localStorage.setItem(SEEN_STORAGE, JSON.stringify([...notifiedRef].slice(-80)));
    } catch {
      // sem localStorage: avisa uma vez por sessão
    }
  }, [notifiedRef, todays]);

  async function enableNotifications() {
    if (!("Notification" in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      setPermission("unsupported");
    }
  }

  function patchLocal(id: string, patch: Partial<AgendaEvent>) {
    setEvents((previous) =>
      previous.map((event) => (event.id === id ? { ...event, ...patch } : event)),
    );
  }

  async function acknowledge(id: string) {
    patchLocal(id, { acknowledged_at: new Date().toISOString() });
    try {
      await fetch(`/api/agenda/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acknowledged: true }),
      });
    } catch {
      // a próxima leitura corrige o estado
    }
  }

  async function setStatus(id: string, status: "done" | "cancelled" | "scheduled") {
    patchLocal(id, { status });
    try {
      await fetch(`/api/agenda/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
    } catch {
      // a próxima leitura corrige o estado
    }
  }

  async function createEvent() {
    if (!draft.title.trim() || !draft.when) {
      setFormError("Preencha o título e o horário.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const response = await fetch("/api/agenda", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title.trim(),
          starts_at: new Date(draft.when).toISOString(),
          ...(draft.details.trim() ? { details: draft.details.trim() } : {}),
        }),
      });
      const data = (await response.json()) as { event?: AgendaEvent; error?: string };
      if (!response.ok || !data.event) {
        setFormError(data.error === "duplicate" ? "Compromisso parecido já registrado." : "Não deu para salvar.");
        return;
      }
      setDraft(emptyDraft);
      setCreating(false);
      await load();
    } catch {
      setFormError("Sem conexão. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(event: AgendaEvent) {
    setCreating(false);
    setEditingId(event.id);
    setEditDraft({
      title: event.title,
      when: localInputValue(new Date(event.starts_at)),
      details: event.details ?? "",
    });
  }

  async function saveEdit(id: string) {
    if (!editDraft.title.trim() || !editDraft.when) {
      setFormError("Preencha o título e o horário.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const response = await fetch(`/api/agenda/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editDraft.title.trim(),
          starts_at: new Date(editDraft.when).toISOString(),
          details: editDraft.details.trim() || null,
        }),
      });
      const data = (await response.json()) as { event?: AgendaEvent };
      if (response.ok && data.event) {
        setEditingId(null);
        await load();
      } else {
        setFormError("Não deu para salvar a edição.");
      }
    } catch {
      setFormError("Sem conexão. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  function draftFields() {
    const draftState = editingId ? editDraft : draft;
    const setDraftState = (next: Draft) => (editingId ? setEditDraft(next) : setDraft(next));
    const isEdit = Boolean(editingId);

    return (
      <div className="space-y-1.5 rounded-lg border border-line/70 bg-surface/70 p-2">
        <input
          value={draftState.title}
          onChange={(change) => setDraftState({ ...draftState, title: change.target.value })}
          placeholder="O que é? (ex.: reunião com o cliente)"
          maxLength={160}
          className="w-full rounded-md border border-line/70 bg-panel px-2 py-1.5 text-[11px] text-ink outline-none placeholder:text-mist/40 focus:border-line-bright"
        />
        <input
          type="datetime-local"
          value={draftState.when}
          onChange={(change) => setDraftState({ ...draftState, when: change.target.value })}
          className="w-full rounded-md border border-line/70 bg-panel px-2 py-1.5 text-[11px] text-ink outline-none focus:border-line-bright"
        />
        <textarea
          value={draftState.details}
          onChange={(change) => setDraftState({ ...draftState, details: change.target.value })}
          placeholder="Detalhes (opcional: endereço, link, pauta…)"
          rows={2}
          maxLength={2000}
          className="w-full resize-none rounded-md border border-line/70 bg-panel px-2 py-1.5 text-[10.5px] leading-relaxed text-ink outline-none placeholder:text-mist/40 focus:border-line-bright"
        />
        {formError && <p className="text-[9.5px] text-red-300">{formError}</p>}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setCreating(false);
              setEditingId(null);
              setFormError(null);
            }}
            className="flex h-6 items-center gap-1 rounded-md border border-line/70 px-2 text-[9.5px] text-mist transition hover:text-ink"
          >
            cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => (isEdit ? void saveEdit(editingId!) : void createEvent())}
            className="flex h-6 items-center gap-1 rounded-md border border-accent-2/40 bg-accent-2/10 px-2 text-[9.5px] text-ink transition hover:bg-accent-2/20 disabled:opacity-50"
          >
            <CheckIcon className="h-2.5 w-2.5" />
            {saving ? "salvando…" : "salvar"}
          </button>
        </div>
      </div>
    );
  }

  function renderEvent(event: AgendaEvent, isToday: boolean) {
    const isEditing = editingId === event.id;
    const done = event.status === "done";
    const cancelled = event.status === "cancelled";

    if (isEditing) return <div key={event.id}>{draftFields()}</div>;

    return (
      <div
        key={event.id}
        className={`rounded-lg border px-2 py-1.5 transition ${
          cancelled ? "border-line/40 bg-surface/30 opacity-55" : "border-line/60 bg-surface/60"
        }`}
      >
        <div className="flex items-start gap-2">
          <span
            className={`mt-0.5 w-9 shrink-0 font-mono text-[10px] tabular-nums text-mist/60 ${
              done || cancelled ? "line-through" : ""
            }`}
          >
            {timeLabel.format(new Date(event.starts_at))}
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={`truncate text-[11px] leading-snug text-ink ${
                done || cancelled ? "line-through opacity-70" : ""
              }`}
            >
              {event.title}
            </p>
            {event.details && (
              <p className="mt-0.5 text-[9.5px] leading-relaxed text-mist/60">{event.details}</p>
            )}
            {!isToday && (
              <p className="mt-0.5 text-[9px] tracking-wide text-mist/45 uppercase">
                {dayLabel.format(new Date(event.starts_at))}
              </p>
            )}
            {cancelled && (
              <p className="mt-0.5 text-[9px] tracking-wide text-mist/45 uppercase">cancelado</p>
            )}
          </div>

          {event.status === "scheduled" ? (
            <div className="flex shrink-0 items-center gap-1">
              {isToday && !event.acknowledged_at && (
                <button
                  type="button"
                  onClick={() => void acknowledge(event.id)}
                  title="Marcar como visto"
                  aria-label="Marcar como visto"
                  className="flex h-5 w-5 items-center justify-center rounded-md border border-line/70 text-mist transition hover:border-line-bright hover:text-ink"
                >
                  <BellIcon className="h-2.5 w-2.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => startEdit(event)}
                title="Editar compromisso"
                aria-label="Editar compromisso"
                className="flex h-5 w-5 items-center justify-center rounded-md border border-line/70 text-mist transition hover:border-line-bright hover:text-ink"
              >
                <PencilIcon className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                onClick={() => void setStatus(event.id, "done")}
                title="Concluir"
                aria-label="Concluir"
                className="flex h-5 w-5 items-center justify-center rounded-md border border-line/70 text-mist transition hover:border-accent-2 hover:text-ink"
              >
                <CheckIcon className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                onClick={() => void setStatus(event.id, "cancelled")}
                title="Cancelar compromisso"
                aria-label="Cancelar compromisso"
                className="flex h-5 w-5 items-center justify-center rounded-md border border-line/70 text-mist transition hover:border-red-400 hover:text-red-300"
              >
                <CloseIcon className="h-2.5 w-2.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void setStatus(event.id, "scheduled")}
              title="Reativar"
              aria-label="Reativar"
              className="shrink-0 rounded-md border border-line/70 px-1.5 text-[8.5px] text-mist transition hover:text-ink"
            >
              reativar
            </button>
          )}
        </div>
      </div>
    );
  }

  const panel = (
    <div
      className="sheet-backdrop fixed inset-0 z-[70] flex items-start justify-center bg-void/55 p-3 pt-[max(3.75rem,9vh)] backdrop-blur-[2px]"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) setOpen(false);
      }}
    >
      <div className="sheet-panel flex max-h-[80vh] w-[min(94vw,380px)] flex-col overflow-hidden rounded-2xl border border-line bg-panel/95 p-3 font-mono shadow-[0_28px_70px_-28px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <div className="mb-2 flex items-center gap-1.5 text-[9px] tracking-[0.2em] text-mist/55 uppercase">
          <CalendarIcon className="h-2.5 w-2.5 text-accent-2" />
          agenda
          <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
          <span className="text-mist/40">{todays.length} hoje</span>
          <button
            type="button"
            onClick={() => {
              setCreating((value) => !value);
              setEditingId(null);
              setFormError(null);
              if (!creating) setDraft(emptyDraft);
            }}
            title="Novo compromisso"
            aria-label="Novo compromisso"
            className={`flex h-5 w-5 items-center justify-center rounded-md border transition ${
              creating
                ? "border-line-bright bg-surface-2 text-ink"
                : "border-line/70 text-mist hover:border-line-bright hover:text-ink"
            }`}
          >
            <PlusIcon className="h-2.5 w-2.5" />
          </button>
        </div>

        {permission === "default" && (
          <button
            type="button"
            onClick={() => void enableNotifications()}
            className="mb-2 flex w-full items-center justify-between gap-2 rounded-lg border border-accent-2/30 bg-accent-2/[0.07] px-2 py-1.5 text-left text-[10px] text-mist transition hover:text-ink"
          >
            ativar avisos do navegador
            <span className="text-accent-2">→</span>
          </button>
        )}

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
          {(creating || editingId) && draftFields()}

          {todays.length === 0 && next.length === 0 && !creating && (
            <p className="rounded-lg border border-line/60 bg-surface/40 px-2.5 py-3 text-[10.5px] leading-relaxed text-mist/60">
              Nada marcado. Toque em + para criar, ou fale de um compromisso no chat — “reunião
              amanhã às 15h” — que eu registro, crio o nó no mapa e te aviso no dia e 1 hora antes.
            </p>
          )}

          {todays.length > 0 && (
            <>
              <p className="px-0.5 pt-0.5 text-[8.5px] tracking-[0.18em] text-mist/40 uppercase">
                hoje
              </p>
              {todays.map((event) => renderEvent(event, true))}
            </>
          )}

          {closed.length > 0 && (
            <>
              <p className="px-0.5 pt-1.5 text-[8.5px] tracking-[0.18em] text-mist/40 uppercase">
                encerrados
              </p>
              {closed.map((event) => renderEvent(event, true))}
            </>
          )}

          {next.length > 0 && (
            <>
              <p className="px-0.5 pt-1.5 text-[8.5px] tracking-[0.18em] text-mist/40 uppercase">
                próximos
              </p>
              {next.map((event) => renderEvent(event, false))}
            </>
          )}
        </div>

        <p className="mt-2 border-t border-line/50 pt-1.5 text-[8.5px] leading-relaxed text-mist/40">
          cada compromisso gera dois avisos no Telegram: o resumo do dia (a partir das 08:00) e um
          lembrete 1 hora antes — se sua conta estiver vinculada.
        </p>
      </div>
    </div>
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Agenda e lembretes"
        aria-label={`Agenda${pending > 0 ? `: ${pending} compromisso(s) hoje` : ""}`}
        aria-expanded={open}
        className={`relative flex h-8 w-8 items-center justify-center rounded-lg border transition ${
          open
            ? "border-line-bright bg-surface-2 text-ink"
            : "border-line/70 bg-surface text-mist hover:border-line-bright hover:text-ink"
        }`}
      >
        <BellIcon className="h-3.5 w-3.5" />
        {pending > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-2 px-1 font-mono text-[8.5px] font-bold text-void">
            {pending}
          </span>
        )}
      </button>

      {open && mounted ? createPortal(panel, document.body) : null}
    </div>
  );
}
