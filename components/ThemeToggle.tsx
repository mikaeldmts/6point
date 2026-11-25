"use client";

import { useEffect, useState } from "react";
import { setTheme, THEME_EVENT, readTheme, type Theme } from "@/lib/theme";
import { Sparkle } from "@/components/Doodles";

function SunIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className={className} aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

/**
 * Interruptor do tema: pílula de cartoon com sol e lua.
 * A escolha fica salva no navegador e vale para todo o app.
 */
export default function ThemeToggle({
  className = "",
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const [theme, setThemeState] = useState<Theme>("dark");

  useEffect(() => {
    setThemeState(readTheme());
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<Theme>).detail;
      setThemeState(detail === "light" || detail === "dark" ? detail : readTheme());
    };
    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const light = theme === "light";

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <button
        type="button"
        role="switch"
        aria-checked={light}
        aria-label={light ? "Usar tema escuro" : "Usar tema claro"}
        title={light ? "Voltar para o modo escuro dramático 🌙" : "Acender o modo claro divo ✨"}
        onClick={() => {
          const next = light ? "dark" : "light";
          setTheme(next);
          setThemeState(next);
        }}
        className="toon-switch shrink-0"
      >
        <span aria-hidden className="toon-switch-thumb" />
        <span aria-hidden className="relative z-10 flex w-full items-center justify-between px-[3px] text-ink/70">
          <MoonIcon className="h-3 w-3 opacity-70" />
          <SunIcon className="h-3 w-3 opacity-70" />
        </span>
      </button>
      {showLabel && (
        <span className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-mist">
          {light ? "claro" : "escuro"}
          <Sparkle className="h-2.5 w-2.5 text-accent-2" />
        </span>
      )}
    </span>
  );
}
