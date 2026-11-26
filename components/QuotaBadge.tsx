"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SparkIcon } from "@/components/icons";

/**
 * Cota diária de mensagens do usuário, no cabeçalho do app.
 *
 * O admin já gerencia cotas pelo painel; aqui o usuário finalmente vê quanto
 * resta. Busca em GET /api/chat (a mesma rota do chat, que já calcula a cota)
 * e atualiza a cada 5 minutos — sem polling agressivo para não gastar a cota
 * do banco à toa.
 */

type Quota = {
  limit: number;
  used: number;
  unlimited: boolean;
  allowed: boolean;
};

export default function QuotaBadge() {
  const [quota, setQuota] = useState<Quota | null>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { quota?: Quota | null };
      if (data.quota) setQuota(data.quota);
    } catch {
      // sem conexão: mantém o último valor
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    void load();
    const timer = setInterval(() => void load(), 300_000);
    return () => clearInterval(timer);
  }, [load]);

  // Atualiza logo depois de cada mensagem enviada (o POST do chat consome cota).
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") void load();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!quota) return null;

  const remaining = quota.unlimited ? null : Math.max(0, quota.limit - quota.used);
  const percent = quota.unlimited ? 0 : Math.min(100, Math.round((quota.used / quota.limit) * 100));
  const low = !quota.unlimited && remaining !== null && remaining <= Math.max(2, quota.limit * 0.15);

  const panel = (
    <div
      className="sheet-backdrop fixed inset-0 z-[70] flex items-start justify-center bg-void/55 p-3 pt-[max(3.75rem,9vh)] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="sheet-panel w-[min(94vw,320px)] overflow-hidden rounded-2xl border border-line bg-panel/95 p-4 font-mono shadow-[0_28px_70px_-28px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <div className="mb-3 flex items-center gap-1.5 text-[9px] tracking-[0.2em] text-mist/55 uppercase">
          <SparkIcon className="h-2.5 w-2.5 text-accent-2" />
          cota do dia
          <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
        </div>

        {quota.unlimited ? (
          <p className="text-[11.5px] leading-relaxed text-ink">
            Mensagens ilimitadas. <span className="text-mist/60">Aproveite.</span>
          </p>
        ) : (
          <>
            <p className="text-[13px] font-bold text-ink">
              {remaining} restantes{" "}
              <span className="text-[10px] font-normal text-mist/60">
                de {quota.limit} mensagens hoje
              </span>
            </p>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all ${
                  low ? "bg-red-400" : "bg-accent-2"
                }`}
                style={{ width: `${Math.max(percent, 3)}%` }}
              />
            </div>
            <p className="mt-1 text-[9.5px] text-mist/50">
              {quota.used} usadas · zera à meia-noite (UTC)
            </p>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Sua cota de mensagens de hoje"
        aria-label={`Cota de mensagens: ${
          quota.unlimited ? "ilimitada" : `${remaining} restantes de ${quota.limit}`
        }`}
        aria-expanded={open}
        className={`flex h-8 items-center gap-1 rounded-lg border px-2 font-mono text-[10.5px] transition ${
          low
            ? "border-red-400/50 bg-red-400/10 text-red-300"
            : "border-line/70 bg-surface text-mist hover:border-line-bright hover:text-ink"
        } ${open ? "border-line-bright text-ink" : ""}`}
      >
        <SparkIcon className="h-3 w-3" />
        {quota.unlimited ? "∞" : `${remaining}/${quota.limit}`}
      </button>

      {open && mounted ? createPortal(panel, document.body) : null}
    </div>
  );
}
