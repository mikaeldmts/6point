import { NextResponse } from "next/server";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createOneTimePreference, createPreapproval } from "@/lib/mp";
import type { SubscriptionMethod } from "@/lib/types";

export const dynamic = "force-dynamic";

const DEFAULT_APP_URL = "https://6point.vercel.app";

function appOrigin(request: Request) {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null) ||
    (new URL(request.url).host.includes("localhost") ? null : DEFAULT_APP_URL);

  return (configured || new URL(request.url).origin).replace(/\/$/, "");
}

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const email = viewer.user.email ?? viewer.profile.email;
  if (!email) return NextResponse.json({ error: "missing_email" }, { status: 400 });

  try {
    const body = (await request.json().catch(() => null)) as { method?: string } | null;
    const method: SubscriptionMethod = body?.method === "one_time" ? "one_time" : "recurring";
    const price = viewer.settings.subscription_price;
    const origin = appOrigin(request);

    if (method === "one_time") {
      // Checkout Pro (TOKEN2): Pix, boleto, cartão etc. — 30 dias por pagamento.
      const preference = await createOneTimePreference({
        userId: viewer.user.id,
        email,
        amount: price,
        backUrl: `${origin}/app?checkout=retorno`,
        notificationUrl: `${origin}/api/webhooks/mercadopago`,
      });

      const initPoint = preference.init_point || preference.sandbox_init_point;
      if (!initPoint) {
        return NextResponse.json({ error: "missing_init_point" }, { status: 502 });
      }

      return NextResponse.json({ init_point: initPoint, method, price });
    }

    const preapproval = await createPreapproval({
      userId: viewer.user.id,
      email,
      amount: price,
      backUrl: `${appOrigin(request)}/app?checkout=retorno`,
    });

    if (preapproval.id) {
      const admin = createAdminClient();
      await admin
        .from("profiles")
        .update({ mp_preapproval_id: preapproval.id })
        .eq("id", viewer.user.id);
    }

    const initPoint = preapproval.init_point || preapproval.sandbox_init_point;
    if (!initPoint) {
      return NextResponse.json({ error: "missing_init_point" }, { status: 502 });
    }

    return NextResponse.json({
      init_point: initPoint,
      preapproval_id: preapproval.id,
      method,
      price,
    });
  } catch (error) {
    console.error("[billing/checkout]", error);
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }
}
