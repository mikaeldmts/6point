import { NextResponse } from "next/server";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin } from "@/lib/app-url";
import { createPreapproval } from "@/lib/mp";

/**
 * Assinatura recorrente (débito automático no cartão via /preapproval).
 * Pagamento único agora é feito na página de checkout transparente `/assinar`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const email = viewer.user.email ?? viewer.profile.email;
  if (!email) return NextResponse.json({ error: "missing_email" }, { status: 400 });

  try {
    const body = (await request.json().catch(() => null)) as { method?: string } | null;
    const price = viewer.settings.subscription_price;

    if (body?.method === "one_time") {
      // O pagamento único acontece na página de checkout transparente.
      return NextResponse.json({ redirect: "/assinar", method: "one_time", price });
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
      method: "recurring",
      price,
    });
  } catch (error) {
    console.error("[billing/checkout]", error);
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }
}
