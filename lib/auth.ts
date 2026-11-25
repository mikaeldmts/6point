import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSystemSettings } from "@/lib/settings";
import { computeAccess, isAdminEmail } from "@/lib/access";
import type { Profile } from "@/lib/types";

export async function getAuthUser(): Promise<User | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user;
  } catch {
    return null;
  }
}

/**
 * Garante que o perfil exista (o trigger do banco normalmente já cria)
 * e sincroniza o flag de admin com ADMIN_EMAIL.
 */
export async function ensureProfile(user: User): Promise<Profile> {
  const admin = createAdminClient();
  const adminByEmail = isAdminEmail(user.email);

  const { data: existing } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (existing) {
    const patch: Record<string, unknown> = {};
    if (adminByEmail && !existing.is_admin) patch.is_admin = true;
    if (user.email && existing.email !== user.email) patch.email = user.email;

    if (Object.keys(patch).length > 0) {
      const { data: updated } = await admin
        .from("profiles")
        .update(patch)
        .eq("id", user.id)
        .select("*")
        .maybeSingle();
      if (updated) return updated as Profile;
    }

    return existing as Profile;
  }

  const settings = await getSystemSettings();
  const trialEndsAt = settings.free_trial_enabled ? new Date(Date.now() + 86_400_000).toISOString() : null;

  const { data: created } = await admin
    .from("profiles")
    .upsert(
      {
        id: user.id,
        email: user.email,
        is_admin: adminByEmail,
        subscription_status: settings.free_trial_enabled ? "trial" : "pending",
        trial_ends_at: trialEndsAt,
      },
      { onConflict: "id" },
    )
    .select("*")
    .maybeSingle();

  if (created) return created as Profile;

  const { data: fallback } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (fallback) return fallback as Profile;

  throw new Error("Não foi possível carregar o perfil do usuário.");
}

export async function getViewer() {
  const user = await getAuthUser();
  if (!user) return null;

  const profile = await ensureProfile(user);
  const settings = await getSystemSettings();

  return {
    user,
    profile,
    settings,
    access: computeAccess(profile),
  };
}

export async function requireViewer() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // O admin resetou a senha: antes de usar o app, a pessoa cria uma nova.
  if (viewer.profile.password_reset_required) redirect("/definir-senha");
  return viewer;
}

export async function requireAdmin() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.profile.password_reset_required) redirect("/definir-senha");
  if (!viewer.access.isAdmin) redirect("/app");
  return viewer;
}

/** Para route handlers: retorna null em vez de redirecionar. */
export async function getApiViewer() {
  const user = await getAuthUser();
  if (!user) return null;
  const profile = await ensureProfile(user);
  const settings = await getSystemSettings();
  return { user, profile, settings, access: computeAccess(profile) };
}
