"use client";

import { useEffect, useState } from "react";

/**
 * Push do navegador (PWA). Mostra um botão discreto no cabeçalho enquanto o
 * usuário não ativou as notificações; depois de ativado some. No iOS o pedido
 * de permissão só sai de um toque do usuário — por isso não pede sozinho.
 */

const urlBase64ToUint8Array = (base64: string) => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = window.atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
};

export default function PushSetup() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      if (Notification.permission === "denied") return;
      if (Notification.permission === "granted") return;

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
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return;

      const response = await fetch("/api/push");
      if (!response.ok) return;
      const { publicKey } = (await response.json()) as { publicKey: string };

      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      const saved = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (saved.ok) setVisible(false);
    } catch {
      // silencioso — o usuário pode tentar de novo depois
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
