"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/format";
import { Heart, Rainbow, Sparkle, Sprinkle } from "@/components/Doodles";
import { CloseIcon } from "@/components/icons";

type Props = {
  price: number;
  /** Quantos assuntos a pessoa já guardou: deixa o convite pessoal. */
  nodeCount: number;
  /** Abre as configurações, onde ficam as formas de assinatura. */
  onSupport: () => void;
};

/**
 * Convite de apoio para quem entrou e ainda não é assinante.
 * Aparece no máximo uma vez por dia em cada aparelho e some sozinho para
 * quem já assina (o Workspace nem renderiza nesse caso).
 */
const SEEN_KEY = "6point:apoio-visto";

function todayStamp() {
  return new Date().toISOString().slice(0, 10);
}

export default function SupportPrompt({ price, nodeCount, onSupport }: Props) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      setVisible(window.localStorage.getItem(SEEN_KEY) !== todayStamp());
    } catch {
      // localStorage bloqueado: mostra na visita e fecha só nesta sessão
      setVisible(true);
    }
  }, []);

  function dismiss() {
    try {
      window.localStorage.setItem(SEEN_KEY, todayStamp());
    } catch {
      // sem persistência: apenas fecha
    }
    setVisible(false);
  }

  function support() {
    dismiss();
    onSupport();
  }

  if (!visible) return null;

  const memories = nodeCount === 1 ? "1 memória" : `${nodeCount} memórias`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-3 sm:p-4">
      <button
        type="button"
        aria-label="Fechar convite de apoio"
        onClick={dismiss}
        className="absolute inset-0 cursor-default bg-void/60 backdrop-blur-[2px]"
      />

      <div className="toon-card rise-in relative max-h-full w-full max-w-sm overflow-y-auto overscroll-contain rounded-3xl border-2 border-line bg-panel/95 p-5 shadow-[0_30px_80px_-28px_rgba(0,0,0,0.8)] backdrop-blur-xl">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-16 -top-16 h-40 w-40 rounded-full bg-[#f472b6]/[0.18] blur-[70px] animate-aurora"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-20 -right-14 h-40 w-40 rounded-full bg-[#38bdf8]/[0.16] blur-[70px] animate-aurora-slow"
        />
        <Sprinkle />

        <button
          type="button"
          onClick={dismiss}
          aria-label="Fechar"
          className="absolute right-2 top-2 rounded-lg p-1.5 text-mist/60 transition hover:bg-panel-2 hover:text-ink"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>

        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-surface px-2.5 py-1 font-mono text-[9px] font-bold tracking-[0.16em] text-ink uppercase">
            <Heart className="heart-pop h-3 w-3 text-pink-400" />
            apoio · feito por uma pessoa
          </span>

          <div className="relative mt-2 flex items-start gap-2">
            <h2 className="text-balance text-[17px] font-bold leading-tight tracking-tight text-ink">
              ajude a manter o 6point online…
            </h2>
            <Rainbow className="animate-bob mt-0.5 hidden h-7 w-11 shrink-0 sm:block" />
          </div>

          <p className="mt-2 text-[11.5px] leading-relaxed text-mist">
            Sem anúncios, sem investidor e sem vender os seus assuntos: os servidores, o banco de
            dados e as IAs que dão vida à sua memória saem do bolso de uma pessoa só.
          </p>
          <p className="mt-2 text-[11.5px] leading-relaxed text-mist">
            Você já guardou <span className="font-semibold text-ink">{memories}</span> aqui. Se o
            6point está te ajudando a lembrar do que importa, uma assinatura é o que mantém esse
            mapa no ar — e o seu acesso também.
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {["servidor", "banco de dados", "chamadas de IA"].map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1 rounded-full border-2 border-line/70 bg-surface px-2 py-0.5 font-mono text-[9px] text-mist"
              >
                <Sparkle className="h-2 w-2 text-accent-2" />
                {item}
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={support}
            className="sheen group relative mt-4 flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-[#ec4899] to-[#7c3aed] px-4 py-2.5 text-[12px] font-bold text-white transition hover:-translate-y-px hover:brightness-110"
          >
            <Heart className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">Apoiar o 6point</span>
          </button>
          <p className="mt-1.5 text-center font-mono text-[9px] tracking-[0.12em] text-mist/55 uppercase">
            a partir de {formatPrice(price)}/mês · cancele quando quiser
          </p>
          <button
            type="button"
            onClick={dismiss}
            className="mt-1 w-full text-center text-[10.5px] text-mist/70 underline-offset-2 transition hover:text-ink hover:underline"
          >
            agora não — continuar no teste
          </button>
        </div>
      </div>
    </div>
  );
}
