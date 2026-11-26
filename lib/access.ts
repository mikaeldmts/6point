import type { Profile } from "@/lib/types";

export function isAdminEmail(email: string | null | undefined) {
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
}

export function trialActive(profile: Pick<Profile, "trial_ends_at">) {
  if (!profile.trial_ends_at) return false;
  return new Date(profile.trial_ends_at).getTime() > Date.now();
}

/** Regra central de acesso: admin, assinatura ativa ou teste grátis válido. */
export function computeAccess(
  profile: Pick<
    Profile,
    "is_admin" | "subscription_status" | "trial_ends_at" | "subscription_method" | "access_paid_until"
  >,
) {
  const isAdmin = profile.is_admin || false;
  const status = profile.subscription_status;
  const inTrial = status !== "active" && trialActive(profile);

  let effective = status;
  if (status === "trial" && !trialActive(profile)) effective = "expired";
  if ((status === "cancelled" || status === "paused") && trialActive(profile)) effective = "trial";
  // Pagamento único (Checkout Pro): o acesso vale só até access_paid_until.
  if (
    status === "active" &&
    profile.subscription_method === "one_time" &&
    (!profile.access_paid_until || new Date(profile.access_paid_until).getTime() <= Date.now())
  ) {
    effective = "expired";
  }

  const hasAccess = isAdmin || status === "active" || (status !== "blocked" && inTrial);

  return {
    hasAccess,
    status: effective,
    trialEndsAt: profile.trial_ends_at,
    isAdmin,
  };
}

export function statusLabel(status: string) {
  switch (status) {
    case "trial":
      return "Teste grátis";
    case "active":
      return "Ativa";
    case "blocked":
      return "Bloqueada";
    case "expired":
      return "Expirada";
    case "paused":
      return "Pausada";
    case "cancelled":
      return "Cancelada";
    default:
      return "Pendente";
  }
}

export function daysLeft(trialEndsAt: string | null) {
  if (!trialEndsAt) return null;
  const diff = new Date(trialEndsAt).getTime() - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / 86_400_000);
}
