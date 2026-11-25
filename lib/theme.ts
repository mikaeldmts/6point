export type Theme = "dark" | "light";

export const THEME_KEY = "6point:theme";
export const THEME_EVENT = "6point:theme";
export const DEFAULT_THEME: Theme = "dark";

/** Lê a preferência salva; sem preferência, fica no escuro (o visual original). */
export function readTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // localStorage bloqueado: segue o padrão
  }
  return DEFAULT_THEME;
}

/** Aplica o tema no <html> sem gravar nada (usado no boot e no toggle). */
export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  root.classList.toggle("theme-light", theme === "light");

  // barra do navegador/PWA acompanha o tema
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "light" ? "#e8eff5" : "#050505");
}

/** Troca o tema, salva a escolha e avisa os componentes que dependem das cores. */
export function setTheme(theme: Theme) {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // sem localStorage o tema vale só para esta aba
  }
  applyTheme(theme);
  window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

/**
 * Script inline do <head>: aplica o tema antes da primeira pintura para a
 * página não piscar no escuro quando o usuário escolheu o claro.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k="${THEME_KEY}";var s=localStorage.getItem(k);var t=(s==="light"||s==="dark")?s:"${DEFAULT_THEME}";var d=document.documentElement;d.dataset.theme=t;d.style.colorScheme=t;if(t==="light"){d.classList.add("theme-light");}}catch(e){}})();`;
