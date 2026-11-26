import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  fetchPaymentFromAnyApp,
  mapPreapprovalStatus,
  mpRequest,
  verifyWebhookSignature,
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
  // O pagamento pode ter sido criado no app recorrente ou no Checkout Pro.
  const payment = await fetchPaymentFromAnyApp(paymentId);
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
    if (payment.preapproval_id) {
      // Débito recorrente: volta (ou permanece) no modo recorrente.
      await admin
        .from("profiles")
        .update({
          subscription_status: subscriptionStatus,
          subscription_method: "recurring",
          mp_preapproval_id: payment.preapproval_id,
        })
        .eq("id", userId);
    } else if (subscriptionStatus === "active") {
      // Pagamento único (Checkout Pro): 30 dias de acesso por pagamento aprovado.
      const { data: profile } = await admin
        .from("profiles")
        .select("access_paid_until")
        .eq("id", userId)
        .single();
      const current = profile?.access_paid_until ? new Date(profile.access_paid_until).getTime() : 0;
      const base = Math.max(Date.now(), current);
      const paidUntil = new Date(base + 30 * 24 * 60 * 60 * 1000);

      await admin
        .from("profiles")
        .update({
          subscription_status: "active",
          subscription_method: "one_time",
          access_paid_until: paidUntil.toISOString(),
        })
        .eq("id", userId);
    } else {
      await admin
        .from("profiles")
        .update({ subscription_status: subscriptionStatus })
        .eq("id", userId);
    }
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

  // Cada integração tem seu próprio secret: o app recorrente assina com
  // MERCADOPAGO_WEBHOOK_SECRET e o app do Checkout Pro com MERCADOPAGO_WEBHOOK_SECRET2.
  const secrets = [process.env.MERCADOPAGO_WEBHOOK_SECRET, process.env.MERCADOPAGO_WEBHOOK_SECRET2]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  if (secrets.length > 0) {
    const valid = secrets.some((secret) =>
      verifyWebhookSignature({
        signature: request.headers.get("x-signature"),
        requestId: request.headers.get("x-request-id"),
        dataId,
        secret,
      }),
    );

    if (!valid) {
      console.warn("[webhooks/mercadopago] assinatura inválida", { topic, dataId });
      return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
    }
  } else {
    console.warn(
      "[webhooks/mercadopago] MERCADOPAGO_WEBHOOK_SECRET e MERCADOPAGO_WEBHOOK_SECRET2 ausentes — assinatura não validada.",
    );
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
