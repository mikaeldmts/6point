/**
 * Rabiscos e adesivos decorativos do visual cartoon.
 * Todos são SVGs leves, decorativos (aria-hidden) e sem dependências.
 */

type DoodleProps = { className?: string; style?: React.CSSProperties };

/** Estrela de quatro pontas com brilho. */
export function Sparkle({ className = "h-4 w-4", style }: DoodleProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} style={style} fill="currentColor">
      <path d="M12 1.6c.5 4.7 2.1 6.9 7.4 7.4-5.3.5-6.9 2.7-7.4 7.4-.5-4.7-2.1-6.9-7.4-7.4 5.3-.5 6.9-2.7 7.4-7.4Z" />
      <path
        d="M19.4 13.9c.3 2.6 1.2 3.8 4.1 4.1-2.9.3-3.8 1.5-4.1 4.1-.3-2.6-1.2-3.8-4.1-4.1 2.9-.3 3.8-1.5 4.1-4.1Z"
        opacity=".6"
      />
    </svg>
  );
}

/** Coração gordinho de adesivo. */
export function Heart({ className = "h-4 w-4", style }: DoodleProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} style={style} fill="currentColor">
      <path d="M12 21s-8.5-5.2-8.5-11A4.9 4.9 0 0 1 12 6.6 4.9 4.9 0 0 1 20.5 10c0 5.8-8.5 11-8.5 11Z" />
    </svg>
  );
}

/** Estrelinha de circo. */
export function Star({ className = "h-4 w-4", style }: DoodleProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} style={style} fill="currentColor">
      <path d="m12 2.4 2.7 6.1 6.6.6-5 4.3 1.5 6.5L12 16.5 6.2 19.9l1.5-6.5-5-4.3 6.6-.6L12 2.4Z" />
    </svg>
  );
}

/** Traço ondulado tipo caneta hidrográfica. */
export function Squiggle({ className = "h-3 w-16", style }: DoodleProps) {
  return (
    <svg viewBox="0 0 64 10" aria-hidden className={className} style={style} fill="none">
      <path
        d="M2 6c6-7 12 4 18-1s12 3 18-2 12 4 22 1"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Arco-íris com nuvenzinhas — o adesivo oficial do modo claro. */
export function Rainbow({ className = "h-16 w-24" }: DoodleProps) {
  return (
    <svg viewBox="0 0 120 70" aria-hidden className={className} fill="none">
      {[
        { r: 46, color: "#ff5f8f" },
        { r: 39, color: "#ffa45f" },
        { r: 32, color: "#ffe066" },
        { r: 25, color: "#8bdc9a" },
        { r: 18, color: "#7dd3fc" },
      ].map(({ r, color }) => (
        <path
          key={r}
          d={`M${60 - r} 56a${r} ${r} 0 0 1 ${r * 2} 0`}
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
        />
      ))}
      <g fill="#ffffff" stroke="#341a45" strokeWidth="2">
        <ellipse cx="24" cy="58" rx="17" ry="9" />
        <ellipse cx="96" cy="58" rx="17" ry="9" />
      </g>
    </svg>
  );
}

const confetti = [
  { left: "4%", top: "14%", size: "h-3 w-3", delay: "0s", kind: "sparkle", color: "text-pink-400" },
  { left: "88%", top: "8%", size: "h-4 w-4", delay: "0.8s", kind: "heart", color: "text-fuchsia-400" },
  { left: "14%", top: "74%", size: "h-3.5 w-3.5", delay: "1.4s", kind: "star", color: "text-amber-400" },
  { left: "78%", top: "68%", size: "h-3 w-3", delay: "0.4s", kind: "sparkle", color: "text-sky-400" },
  { left: "48%", top: "6%", size: "h-2.5 w-2.5", delay: "1.1s", kind: "star", color: "text-violet-400" },
  { left: "62%", top: "88%", size: "h-3 w-3", delay: "1.7s", kind: "heart", color: "text-rose-400" },
] as const;

/** Campo de confete piscando — puramente decorativo. */
export function Sprinkle({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {confetti.map((item) => {
        const Icon = item.kind === "heart" ? Heart : item.kind === "star" ? Star : Sparkle;
        return (
          <Icon
            key={`${item.left}-${item.top}`}
            className={`animate-twinkle absolute ${item.size} ${item.color}`}
            style={{ left: item.left, top: item.top, animationDelay: item.delay }}
          />
        );
      })}
    </div>
  );
}

/** Etiqueta adesivo, com contorno e inclinação. */
export function Sticker({
  children,
  className = "",
  alt = false,
}: {
  children: React.ReactNode;
  className?: string;
  alt?: boolean;
}) {
  return (
    <span
      className={`${alt ? "toon-sticker-alt" : "toon-sticker"} inline-flex items-center gap-1.5 rounded-full bg-panel px-2.5 py-1 text-[10px] font-semibold tracking-wide text-ink ${className}`}
    >
      {children}
    </span>
  );
}
