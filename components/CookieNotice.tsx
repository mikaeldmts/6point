"use client";

import { useEffect, useState } from "react";
import { Heart, Sparkle } from "@/components/Doodles";
import { CloseIcon } from "@/components/icons";

/**
 * Aviso de cookies da tela de boas-vindas, em versão de conversa: curto,
 * bonito e sem juridiquês. Guarda a resposta em localStorage (não em cookie,
 * para não pedir de novo a cada visita nem criar outro cookie no navegador).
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
      className="rise-in fixed inset-x-3 bottom-3 z-50 mx-auto max-w-md"
    >
      <div className="toon-card relative overflow-hidden rounded-3xl border-2 border-line bg-panel/95 p-4 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-14 -top-16 h-36 w-36 rounded-full bg-[#f472b6]/[0.16] blur-[60px] animate-aurora"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-16 -left-12 h-36 w-36 rounded-full bg-[#38bdf8]/[0.14] blur-[60px] animate-aurora-slow"
        />

        <button
          type="button"
          onClick={accept}
          aria-label="Fechar aviso de cookies"
          className="absolute right-2 top-2 rounded-lg p-1.5 text-mist/60 transition hover:bg-panel-2 hover:text-ink"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>

        <div className="relative flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl border-2 border-line bg-surface text-accent-2">
            <Sparkle className="h-5 w-5" />
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="flex items-center gap-1.5 text-[12.5px] font-bold tracking-tight text-ink">
              só o necessário, prometido
              <Heart className="heart-pop h-3 w-3 text-pink-400" />
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-mist">
              Um cookie para você continuar conectado e algumas preferências no aparelho — tema,
              voz, o que já leu. Nada de anúncios, rastreadores ou vender os seus assuntos: é só o
              mínimo para o 6point funcionar.
            </p>
          </div>
        </div>

        <div className="relative mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={accept}
            className="sheen toon-btn relative flex-1 overflow-hidden rounded-xl bg-gradient-to-r from-[#0ea5e9] to-[#7c3aed] px-4 py-2 text-[11.5px] font-bold text-white transition hover:brightness-110"
          >
            Tudo certo, pode guardar
          </button>
          <a
            href="/privacy"
            className="shrink-0 rounded-xl border-2 border-line bg-surface px-3 py-2 text-[10.5px] font-medium text-mist transition hover:border-line-bright hover:text-ink"
          >
            o que guardamos
          </a>
        </div>
      </div>
    </div>
  );
}
