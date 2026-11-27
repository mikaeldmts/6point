"use client";

import { useCallback, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  disablePush,
  enablePush,
  pushState as readPushState,
  pushSupported,
  type PushState,
} from "@/lib/push-client";

/**
 * Notificações no menu de configurações.
 *
 * Duas preferências (valem para todos os aparelhos, salvas em `profiles`):
 * - lembretes de compromissos da agenda;
 * - pergunta do dia ("gostaria de anotar algo hoje?"), 3x ao dia.
 *
 * E, por aparelho:
 * - web/PWA: liga/desliga o push do navegador (service worker);
 * - app Android: agenda notificações locais no próprio aparelho.
 */

export type NotificationPrefs = { reminders: boolean; nudges: boolean };

const EVENTS_URL = "/api/notifications";

function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition ${
        checked ? "border-cyan-400/50 bg-cyan-400/30" : "border-line bg-panel-2"
      } disabled:opacity-40`}
    >
      <span
        className={`absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all ${
          checked ? "left-[18px] bg-cyan-200" : "left-0.5 bg-mist/50"
        }`}
      />
    </button>
  );
}

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPrefs>({ reminders: true, nudges: true });
  const [devices, setDevices] = useState(0);
  const [configured, setConfigured] = useState(false);
  const [push, setPush] = useState<PushState>("default");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const native = Capacitor.isNativePlatform();

  const load = useCallback(async () => {
    try {
      const response = await fetch(EVENTS_URL, { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as {
          prefs?: NotificationPrefs;
          push?: { configured?: boolean; devices?: number };
        };
        if (data.prefs) setPrefs(data.prefs);
        setConfigured(Boolean(data.push?.configured));
        setDevices(data.push?.devices ?? 0);
      }
    } catch {
      // sem conexão: mantém o último estado conhecido
    }

    if (pushSupported()) setPush(await readPushState());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 2600);
  }

  async function save(patch: Partial<NotificationPrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setBusy("prefs");
    try {
      const response = await fetch(EVENTS_URL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        setPrefs(prefs);
        flash("Não deu para salvar agora.");
        return;
      }
      // O sino da agenda escuta isso e reagenda as notificações do aparelho.
      window.dispatchEvent(new CustomEvent("6point:notifications", { detail: next }));
    } catch {
      setPrefs(prefs);
      flash("Sem conexão. Tente de novo.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleDevicePush() {
    setBusy("push");
    try {
      if (push === "subscribed") {
        await disablePush();
        setPush(await readPushState());
        setDevices(0);
        flash("Notificações desativadas neste aparelho.");
      } else {
        const ok = await enablePush();
        setPush(await readPushState());
        flash(ok ? "Pronto: você vai receber avisos neste aparelho." : "O navegador não liberou a permissão.");
        if (ok) setDevices((current) => current + 1);
      }
    } finally {
      setBusy(null);
    }
  }

  const pushLabel = !pushSupported()
    ? "Este navegador não recebe push."
    : push === "denied"
      ? "Permissão bloqueada nas configurações do navegador."
      : push === "subscribed"
        ? `Ativo neste aparelho${devices > 1 ? ` (+${devices - 1} outro${devices > 2 ? "s" : ""})` : ""}.`
        : configured
          ? "Ainda não ativado neste aparelho."
          : "Push do servidor não configurado (VAPID).";

  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-ink">Notificações</p>
        <span className="text-[9.5px] tracking-widest text-mist/50 uppercase">
          {native ? "app android" : "neste aparelho"}
        </span>
      </div>

      <div className="mt-2 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] text-ink">Lembretes de compromissos</p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-mist/70">
              Resumo do dia e aviso 1 hora antes de cada compromisso.
            </p>
          </div>
          <Toggle
            label="Lembretes de compromissos"
            checked={prefs.reminders}
            disabled={busy === "prefs"}
            onChange={(value) => void save({ reminders: value })}
          />
        </div>

        <div className="flex items-start justify-between gap-3 border-t border-line/60 pt-2.5">
          <div>
            <p className="text-[11px] text-ink">Pergunta do dia</p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-mist/70">
              Três cutucões para anotar algo: 09:00, 15:00 e 20:30.
            </p>
          </div>
          <Toggle
            label="Pergunta do dia"
            checked={prefs.nudges}
            disabled={busy === "prefs"}
            onChange={(value) => void save({ nudges: value })}
          />
        </div>

        {!native && (
          <div className="border-t border-line/60 pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] leading-relaxed text-mist/70">{pushLabel}</p>
              <button
                type="button"
                onClick={() => void toggleDevicePush()}
                disabled={busy === "push" || !pushSupported() || push === "denied"}
                className="shrink-0 rounded-lg border border-line bg-panel px-2 py-1 text-[10px] font-medium text-ink transition hover:border-cyan-500/40 disabled:opacity-40"
              >
                {busy === "push" ? "…" : push === "subscribed" ? "Desativar" : "Ativar"}
              </button>
            </div>
          </div>
        )}

        {native && (
          <p className="border-t border-line/60 pt-2.5 text-[10px] leading-relaxed text-mist/70">
            No app Android os avisos são agendados no próprio aparelho — funcionam com o app fechado,
            sem depender do navegador.
          </p>
        )}
      </div>

      {notice && <p className="mt-2 text-[10px] text-cyan-200">{notice}</p>}
    </div>
  );
}
