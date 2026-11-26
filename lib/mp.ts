import { createHmac, timingSafeEqual } from "node:crypto";

const MP_API = "https://api.mercadopago.com";

/** Token do app de assinatura recorrente (débito automático). */
function recurringToken() {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado.");
  return token;
}

/** Token do app de pagamento único (checkout transparente: Pix, boleto, cartão…). */
export function checkoutProToken() {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN2;
  if (!token) throw new Error("MERCADOPAGO_ACCESS_TOKEN2 não configurado.");
  return token;
}

export async function mpRequest<T>(path: string, init?: RequestInit, token?: string): Promise<T> {
  const response = await fetch(`${MP_API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token ?? recurringToken()}`,
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }

  if (!response.ok) {
    const detail = typeof payload === "string" ? payload : JSON.stringify(payload);
    throw new Error(`Mercado Pago ${response.status}: ${detail.slice(0, 400)}`);
  }

  return payload as T;
}

export type PreapprovalResponse = {
  id: string;
  status: string;
  init_point?: string;
  sandbox_init_point?: string;
  external_reference?: string;
};

export type MpPayment = {
  id: number;
  status: string;
  status_detail?: string | null;
  external_reference?: string | null;
  preapproval_id?: string | null;
  payer?: { email?: string | null };
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string | null;
      qr_code_base64?: string | null;
      ticket_url?: string | null;
    } | null;
  } | null;
  transaction_details?: {
    external_resource_url?: string | null;
    barcode?: { content?: string | null } | null;
  } | null;
  three_ds_info?: {
    external_resource_url?: string | null;
    creq?: string | null;
  } | null;
};

/**
 * Cria um pagamento no Checkout Transparente (app do TOKEN2): Pix, boleto ou
 * cartão já tokenizado no navegador pelo MercadoPago.js.
 */
export async function createTransparentPayment(payload: Record<string, unknown>, idempotencyKey: string) {
  return mpRequest<MpPayment>(
    "/v1/payments",
    {
      method: "POST",
      headers: { "X-Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    },
    checkoutProToken(),
  );
}

export async function createPreapproval(params: {
  userId: string;
  email: string;
  amount: number;
  backUrl: string;
}) {
  return mpRequest<PreapprovalResponse>("/preapproval", {
    method: "POST",
    body: JSON.stringify({
      reason: "6point — Assinatura mensal",
      external_reference: params.userId,
      payer_email: params.email,
      back_url: params.backUrl,
      status: "pending",
      auto_recurring: {
        frequency: 1,
        frequency_type: "months",
        transaction_amount: Number(params.amount.toFixed(2)),
        currency_id: "BRL",
      },
    }),
  });
}

export type MpPreapproval = {
  id: string;
  status: string;
  external_reference?: string | null;
  payer_email?: string | null;
};

/**
 * Busca um pagamento tentando os dois apps: o pagamento pode ter sido criado
 * na assinatura recorrente (TOKEN) ou no checkout transparente (TOKEN2).
 */
export async function fetchPaymentFromAnyApp(paymentId: string): Promise<MpPayment> {
  const tokens: Array<{ label: string; token: string }> = [
    { label: "recurring", token: recurringToken() },
  ];
  try {
    tokens.push({ label: "one_time", token: checkoutProToken() });
  } catch {
    // TOKEN2 ausente: só o app recorrente é consultado.
  }

  let lastError: unknown = null;
  for (const entry of tokens) {
    try {
      return await mpRequest<MpPayment>(`/v1/payments/${paymentId}`, undefined, entry.token);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("Nenhum token do Mercado Pago configurado.");
}

/**
 * Valida o header x-signature do Mercado Pago.
 * Manifest: id:<data.id>;request-id:<x-request-id>;ts:<ts>;
 */
export function verifyWebhookSignature(params: {
  signature: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
}) {
  const { signature, requestId, dataId, secret } = params;
  if (!signature || !secret) return false;

  const parts = Object.fromEntries(
    signature
      .split(",")
      .map((part) => part.trim().split("="))
      .filter((pair): pair is [string, string] => pair.length === 2)
      .map(([key, value]) => [key.trim(), value.trim()]),
  );

  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  let manifest = "";
  if (dataId) manifest += `id:${dataId.toLowerCase()};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${ts};`;

  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");
  const receivedBuffer = Buffer.from(v1, "utf8");

  if (expectedBuffer.length !== receivedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, receivedBuffer);
}

/** Mapeia o status do Mercado Pago para o status interno. */
export function mapPreapprovalStatus(status: string): "active" | "paused" | "cancelled" | "pending" | null {
  switch (status) {
    case "authorized":
      return "active";
    case "paused":
      return "paused";
    case "cancelled":
      return "cancelled";
    case "pending":
      return "pending";
    default:
      return null;
  }
}
