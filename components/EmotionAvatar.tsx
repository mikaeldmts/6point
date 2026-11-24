"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { renderAvatarSvg } from "open-bot-avatar";
import { mountAvatar, type AvatarOptions, type MountedAvatar } from "open-bot-avatar/dom";
import { avatarForRegion } from "@/lib/avatar";

export type AvatarState = NonNullable<AvatarOptions["state"]>;
export type AvatarMood = "neutral" | "happy";

type Props = {
  /** Região emocional que define personagem e cor. */
  region?: string | null;
  size?: number;
  state?: AvatarState;
  mood?: AvatarMood;
  followPointer?: boolean;
  /** Só monta a animação quando o avatar entra na tela. */
  lazy?: boolean;
  /** SVG parado, sem animação (miniaturas em listas). */
  still?: boolean;
  /** Halo colorido atrás do personagem. */
  glow?: boolean;
  label?: string;
  className?: string;
};

/**
 * Avatar animado de uma emoção.
 *
 * O renderer desenha o volume, o olhar e a respiração quadro a quadro; aqui só
 * controlamos qual personagem, qual cor e o que o agente está fazendo.
 */
export default function EmotionAvatar({
  region,
  size = 32,
  state = "idle",
  mood = "neutral",
  followPointer = false,
  lazy = false,
  still = false,
  glow = false,
  label,
  className = "",
}: Props) {
  const avatar = useMemo(() => avatarForRegion(region), [region]);
  const { definition, color, label: regionLabel } = avatar;
  const hostRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<MountedAvatar | null>(null);
  const [inView, setInView] = useState(!lazy);

  useEffect(() => {
    if (!lazy || inView) return;
    const host = hostRef.current;
    if (!host || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "140px" },
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [inView, lazy]);

  useEffect(() => {
    if (still || !inView) return;
    const host = hostRef.current;
    if (!host) return;

    const avatar = mountAvatar(host, {
      definition,
      color,
      state,
      mood,
      followPointer,
      depth: 6,
      label: label ?? regionLabel,
    });
    avatarRef.current = avatar;

    return () => {
      avatar.destroy();
      avatarRef.current = null;
    };
    // state/mood são atualizados no efeito abaixo, sem remontar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color, definition, followPointer, inView, label, regionLabel, still]);

  useEffect(() => {
    avatarRef.current?.update({ state, mood });
  }, [mood, state]);

  // Listas (explorador, filtros) redesenham muito: o SVG parado é memoizado.
  const staticSvg = useMemo(
    () =>
      still && inView
        ? renderAvatarSvg(definition, { color, state, mood, size, time: 0 })
        : null,
    [color, definition, inView, mood, size, state, still],
  );

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {glow && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full opacity-60 blur-xl"
          style={{ backgroundColor: color }}
        />
      )}
      {staticSvg ? (
        <span
          aria-hidden={label === "" ? true : undefined}
          role={label === "" ? undefined : "img"}
          aria-label={label === "" ? undefined : (label ?? regionLabel)}
          className="relative block h-full w-full"
          dangerouslySetInnerHTML={{ __html: staticSvg }}
        />
      ) : (
        <span
          ref={hostRef}
          className="relative block h-full w-full"
          style={{ opacity: inView ? 1 : 0, transition: "opacity 300ms ease" }}
        />
      )}
    </span>
  );
}
