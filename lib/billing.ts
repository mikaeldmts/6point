import { createAdminClient } from "@/lib/supabase/admin";

/** Dias de acesso liberados por um pagamento único aprovado. */
export const PAID_PERIOD_DAYS = 30;

/**
 * Libera 30 dias de acesso para um pagamento único aprovado.
 *
 * O id do último pagamento fica gravado no perfil para que webhook + polling da
 * página de checkout não somem 30 dias duas vezes para a mesma cobrança.
 */
export async function activateOneTimeAccess(userId: string, paymentId: string | number) {
  const admin = createAdminClient();
  // `select("*")` mantém o fluxo funcionando mesmo se a coluna de idempotência
  // ainda não tiver sido criada no banco.
  const { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) return;

  const paymentKey = String(paymentId);
  if (profile.mp_last_payment_id && String(profile.mp_last_payment_id) === paymentKey) return;

  const current = profile.access_paid_until ? new Date(profile.access_paid_until).getTime() : 0;
  const base = Math.max(Date.now(), Number.isFinite(current) ? current : 0);
  const paidUntil = new Date(base + PAID_PERIOD_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const patch = {
    subscription_status: "active",
    subscription_method: "one_time",
    access_paid_until: paidUntil,
    mp_last_payment_id: paymentKey,
  };

  const { error } = await admin.from("profiles").update(patch).eq("id", userId);
  if (!error) return;

  console.warn("[billing] coluna mp_last_payment_id indisponível; liberando sem idempotência", error.message);
  await admin
    .from("profiles")
    .update({
      subscription_status: "active",
      subscription_method: "one_time",
      access_paid_until: paidUntil,
    })
    .eq("id", userId);
}
