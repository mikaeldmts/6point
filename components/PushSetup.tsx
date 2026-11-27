"use client";

import { useEffect, useState } from "react";
import { enablePush, pushState, pushSupported } from "@/lib/push-client";

/**
 * Push do navegador (PWA). Mostra um botão discreto no cabeçalho enquanto o
 * usuário não ativou as notificações; depois de ativado some. No iOS o pedido
 * de permissão só sai de um toque do usuário — por isso não pede sozinho.
 */

export default function PushSetup() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (!pushSupported()) return;

      const state = await pushState();
      if (cancelled) return;
      // Já assinado ou permissão já dada: o botão do cabeçalho não faz falta.
      if (state === "subscribed" || state === "denied") return;

      // Sem chaves VAPID no servidor a rota responde 503: esconde o botão.
      try {
        const response = await fetch("/api/push");
        if (cancelled) return;
        setVisible(response.ok);
      } catch {
        // silencioso — push é opcional
      }
    }

    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    setBusy(true);
    try {
      if (await enablePush()) setVisible(false);
    } catch {
      // silencioso — o usuário pode tentar de novo pelo menu de configurações
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => void enable()}
      disabled={busy}
      title="Receber lembretes e avisos mesmo com o app fechado"
      className="toon-btn flex h-8 items-center gap-1.5 rounded-xl bg-surface-2 px-2.5 text-[11px] font-semibold text-ink disabled:opacity-60"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.7 21a2 2 0 0 1-3.4 0" />
      </svg>
      <span className="hidden sm:inline">Ativar push</span>
    </button>
  );
}
