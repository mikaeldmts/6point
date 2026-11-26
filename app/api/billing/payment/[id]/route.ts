import { NextResponse } from "next/server";
import { getApiViewer } from "@/lib/auth";
import { activateOneTimeAccess } from "@/lib/billing";
import { fetchPaymentFromAnyApp } from "@/lib/mp";

export const dynamic = "force-dynamic";

/** Consulta usada pela página de checkout para acompanhar o pagamento em tempo real. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) {
    return NextResponse.json({ error: "invalid_payment_id" }, { status: 400 });
  }

  try {
    const payment = await fetchPaymentFromAnyApp(id);
    // Só o dono do pagamento pode consultá-lo.
    if (payment.external_reference !== viewer.user.id) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    if (payment.status === "approved") {
      await activateOneTimeAccess(viewer.user.id, payment.id);
    }

    return NextResponse.json({
      payment_id: String(payment.id),
      status: payment.status,
      status_detail: payment.status_detail ?? null,
      method: viewer.profile.subscription_method ?? null,
      paid: payment.status === "approved",
    });
  } catch (error) {
    console.error("[billing/payment/status]", error);
    return NextResponse.json({ error: "status_unavailable" }, { status: 502 });
  }
}
