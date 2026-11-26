"use client";

import { useEffect, useState } from "react";

/**
 * Aviso de cookies ("este site usa cookies") para a tela de boas-vindas.
 * Guarda a resposta em localStorage (não em cookie, para não pedir de novo
 * a cada visita nem adicionar outro cookie no navegador).
 */

const ACK_ITEM = ["6point", "cookies-ok"].join(":");

export default function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(ACK_ITEM)) setVisible(true);
    } catch {
      // localStorage bloqueado: mostra o aviso e não guarda a resposta
      setVisible(true);
    }
  }, []);

  function accept() {
    try {
      window.localStorage.setItem(ACK_ITEM, new Date().toISOString());
    } catch {
      // sem persistência, apenas fecha
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-lg flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xl sm:flex-row sm:items-center"
    >
      <p className="text-xs leading-relaxed text-ink">
        Este site usa cookies e armazenamento local para manter você autenticado
        e lembrar suas preferências. Não usamos cookies de publicidade.{" "}
        <a href="/privacy" className="font-semibold text-accent hover:underline">
          Saiba mais
        </a>
        .
      </p>
      <button
        type="button"
        onClick={accept}
        className="toon-btn shrink-0 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white"
      >
        Ok, entendi
      </button>
    </div>
  );
}
