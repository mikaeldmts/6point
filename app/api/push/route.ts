import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import {
  deletePushSubscription,
  pushConfigured,
  pushPublicKey,
  savePushSubscription,
} from "@/lib/push";

export const dynamic = "force-dynamic";

/** Chave pública VAPID para o navegador criar a assinatura. */
export async function GET() {
  if (!pushConfigured()) {
    return NextResponse.json({ error: "push_not_configured" }, { status: 503 });
  }
  return NextResponse.json({ publicKey: pushPublicKey() });
}

/** Registra a assinatura deste navegador para o usuário logado. */
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let subscription: {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };

  try {
    subscription = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const endpoint = typeof subscription.endpoint === "string" ? subscription.endpoint : "";
  const p256dh = subscription.keys?.p256dh;
  const auth = subscription.keys?.auth;

  if (!endpoint || typeof p256dh !== "string" || typeof auth !== "string") {
    return NextResponse.json({ error: "invalid_subscription" }, { status: 400 });
  }

  try {
    await savePushSubscription(user.id, {
      endpoint,
      keys: { p256dh, auth },
    });
  } catch (error) {
    console.error("[api/push] falha ao salvar assinatura:", error);
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/** Remove a assinatura deste navegador (usuário desligou o push ou limvou os dados). */
export async function DELETE(request: Request) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const endpoint = searchParams.get("endpoint");
  if (!endpoint) {
    return NextResponse.json({ error: "endpoint_required" }, { status: 400 });
  }

  await deletePushSubscription(endpoint);
  return NextResponse.json({ ok: true });
}
