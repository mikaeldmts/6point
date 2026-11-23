import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  mapPreapprovalStatus,
  mpRequest,
  verifyWebhookSignature,
  type MpPayment,
  type MpPreapproval,
} from "@/lib/mp";

export const dynamic = "force-dynamic";

async function syncPreapproval(preapprovalId: string) {
  const preapproval = await mpRequest<MpPreapproval>(`/preapproval/${preapprovalId}`);
  const userId = preapproval.external_reference;
  const status = mapPreapprovalStatus(preapproval.status);

  if (userId && status) {
    const admin = createAdminClient();
    await admin
      .from("profiles")
      .update({
        subscription_status: status,
        mp_preapproval_id: preapproval.id,
      })
      .eq("id", userId);
  }

  return { userId, status: preapproval.status };
}

async function syncPayment(paymentId: string) {
  const payment = await mpRequest<MpPayment>(`/v1/payments/${paymentId}`);
  const admin = createAdminClient();

  let userId = payment.external_reference ?? null;
  let subscriptionStatus: string | null = null;

  if (payment.preapproval_id) {
    try {
      const preapproval = await mpRequest<MpPreapproval>(`/preapproval/${payment.preapproval_id}`);
      userId = preapproval.external_reference ?? userId;
      subscriptionStatus = mapPreapprovalStatus(preapproval.status);
    } catch (error) {
      console.error("[webhooks/mercadopago] preapproval lookup failed", error);
    }
  }

  if (payment.status === "approved" && !subscriptionStatus) {
    subscriptionStatus = "active";
  }

  if (userId && subscriptionStatus) {
    await admin
      .from("profiles")
      .update({
        subscription_status: subscriptionStatus,
        ...(payment.preapproval_id ? { mp_preapproval_id: payment.preapproval_id } : {}),
      })
      .eq("id", userId);
  }

  return { userId, paymentStatus: payment.status, subscriptionStatus };
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const body = (await request.json().catch(() => null)) as
    | { type?: string; topic?: string; action?: string; data?: { id?: string | number } }
    | null;

  const topic = url.searchParams.get("type") || url.searchParams.get("topic") || body?.type || body?.topic || "";
  const dataId =
    url.searchParams.get("data.id") ||
    (body?.data?.id !== undefined ? String(body.data.id) : null);

  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (secret) {
    const valid = verifyWebhookSignature({
      signature: request.headers.get("x-signature"),
      requestId: request.headers.get("x-request-id"),
      dataId,
      secret,
    });

    if (!valid) {
      console.warn("[webhooks/mercadopago] assinatura inválida", { topic, dataId });
      return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
    }
  } else {
    console.warn("[webhooks/mercadopago] MERCADOPAGO_WEBHOOK_SECRET ausente — assinatura não validada.");
  }

  if (!dataId) {
    return NextResponse.json({ ok: true, ignored: "missing_data_id" });
  }

  try {
    if (topic === "subscription_preapproval" || topic === "preapproval") {
      await syncPreapproval(dataId);
    } else if (topic === "payment" || topic === "subscription_authorized_payment") {
      await syncPayment(dataId);
    } else if (topic === "subscription_preapproval_plan") {
      return NextResponse.json({ ok: true, ignored: topic });
    } else {
      console.info("[webhooks/mercadopago] evento ignorado", { topic, dataId });
    }
  } catch (error) {
    console.error("[webhooks/mercadopago] erro ao processar", { topic, dataId, error });
    // 500 faz o Mercado Pago reenviar a notificação.
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "mercadopago-webhook" });
}
