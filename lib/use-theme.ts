"use client";

import { useEffect, useState } from "react";
import { readTheme, THEME_EVENT, type Theme } from "@/lib/theme";

/** Tema atual, reagindo a trocas feitas em qualquer canto do app. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    setTheme(readTheme());

    const sync = (event: Event) => {
      const detail = (event as CustomEvent<Theme>).detail;
      setTheme(detail === "light" || detail === "dark" ? detail : readTheme());
    };

    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return theme;
}
