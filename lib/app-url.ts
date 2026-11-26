const DEFAULT_APP_URL = "https://6point.vercel.app";

/** Origem pública do app, usada em webhooks, retornos e links de pagamento. */
export function appOrigin(request: Request) {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null) ||
    (new URL(request.url).host.includes("localhost") ? null : DEFAULT_APP_URL);

  return (configured || new URL(request.url).origin).replace(/\/$/, "");
}
