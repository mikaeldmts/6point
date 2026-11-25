/** Logo padrão do site, usada enquanto o admin não configura outra. */
export const DEFAULT_LOGO_URL = "/logo.jpg";

/**
 * Só aceita link absoluto https ou caminho público do próprio site.
 * Isso evita `javascript:` no `src` e imagem mista (http em página https).
 */
export function isValidLogoUrl(value: string) {
  const url = value.trim();
  if (!url) return true;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** Valor salvo no banco → URL segura para `<img src>`. */
export function resolveLogoUrl(value?: string | null) {
  const url = typeof value === "string" ? value.trim() : "";
  return url && isValidLogoUrl(url) ? url : DEFAULT_LOGO_URL;
}
