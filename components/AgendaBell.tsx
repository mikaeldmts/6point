"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { BellIcon, CalendarIcon, CheckIcon } from "@/components/icons";
import type { AgendaEvent } from "@/lib/types";

/**
 * Sino de agenda do app.
 *
 * Mostra os compromissos de hoje e os próximos, destaca os de hoje que ainda
 * não foram vistos, atualiza sozinho (Realtime + leitura periódica) e, se o
 * usuário permitir, dispara a notificação do navegador. O lembrete oficial do
 * dia continua sendo o do Telegram — este é o aviso dentro do próprio app.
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

const SEEN_KEY = "6point:agenda-web-notified";

function splitEvents(events: AgendaEvent[], today: string) {
  const scheduled = events
    .filter((event) => event.status === "scheduled")
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());

  return {
    today: scheduled.filter((event) => dayKey.format(new Date(event.starts_at)) === today),
    next: scheduled
      .filter((event) => dayKey.format(new Date(event.starts_at)) > today)
      .slice(0, 5),
  };
}

export default function AgendaBell({ userId }: { userId: string }) {
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const notifiedRef = useMemo(() => new Set<string>(), []);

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
      const stored = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "[]") as unknown;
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
  const { today: todays, next } = useMemo(() => splitEvents(events, today), [events, today]);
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
      window.localStorage.setItem(SEEN_KEY, JSON.stringify([...notifiedRef].slice(-80)));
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

  async function acknowledge(id: string) {
    setEvents((previous) =>
      previous.map((event) =>
        event.id === id ? { ...event, acknowledged_at: new Date().toISOString() } : event,
      ),
    );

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

  function renderEvent(event: AgendaEvent, isToday: boolean) {
    return (
      <div
        key={event.id}
        className="flex items-start gap-2 rounded-lg border border-line/60 bg-surface/60 px-2 py-1.5"
      >
        <span className="mt-0.5 w-9 shrink-0 font-mono text-[10px] tabular-nums text-mist/60">
          {timeLabel.format(new Date(event.starts_at))}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] leading-snug text-ink">{event.title}</p>
          {event.details && (
            <p className="mt-0.5 text-[9.5px] leading-relaxed text-mist/60">{event.details}</p>
          )}
          {!isToday && (
            <p className="mt-0.5 text-[9px] tracking-wide text-mist/45 uppercase">
              {dayLabel.format(new Date(event.starts_at))}
            </p>
          )}
        </div>
        {isToday && !event.acknowledged_at && (
          <button
            type="button"
            onClick={() => void acknowledge(event.id)}
            title="Marcar como visto"
            aria-label="Marcar como visto"
            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line/70 text-mist transition hover:border-line-bright hover:text-ink"
          >
            <CheckIcon className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  }

  const panel = (
    <div
      className="sheet-backdrop fixed inset-0 z-[70] flex items-start justify-center bg-void/55 p-3 pt-[max(3.75rem,9vh)] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="sheet-panel flex max-h-[75vh] w-[min(94vw,380px)] flex-col overflow-hidden rounded-2xl border border-line bg-panel/95 p-3 font-mono shadow-[0_28px_70px_-28px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <div className="mb-2 flex items-center gap-1.5 text-[9px] tracking-[0.2em] text-mist/55 uppercase">
          <CalendarIcon className="h-2.5 w-2.5 text-accent-2" />
          agenda
          <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
          <span className="text-mist/40">{todays.length} hoje</span>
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
          {todays.length === 0 && next.length === 0 && (
            <p className="rounded-lg border border-line/60 bg-surface/40 px-2.5 py-3 text-[10.5px] leading-relaxed text-mist/60">
              Nada marcado. Fale de um compromisso no chat — “reunião amanhã às 15h” — que eu
              registro e te aviso no dia.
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
          no dia do compromisso o lembrete também chega pelo Telegram, se sua conta estiver
          vinculada.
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
