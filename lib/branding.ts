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

/** Extensão do arquivo → MIME aceito em `<link rel="icon">` e no manifest. */
export function logoMimeType(value?: string | null) {
  const path = (value ?? "").split(/[?#]/)[0].toLowerCase();
  if (path.endsWith(".svg")) return "image/svg+xml";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".gif")) return "image/gif";
  if (path.endsWith(".ico")) return "image/x-icon";
  if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
  return undefined;
}

/**
 * Navegador guarda favicon por muito tempo: muda a URL junto com a logo para
 * o ícone novo aparecer assim que o admin salva. Só em caminhos do próprio
 * site — links externos podem ser assinados e não aceitar query extra.
 */
export function versionedLogoUrl(value: string) {
  if (!value.startsWith("/") || value.startsWith("//")) return value;
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return `${value}${value.includes("?") ? "&" : "?"}v=${hash.toString(36)}`;
}

/** PNG/SVG são os únicos formatos que o iOS aceita em apple-touch-icon. */
export function isAppleIconFriendly(value?: string | null) {
  return logoMimeType(value) === "image/png" || logoMimeType(value) === "image/svg+xml";
}
