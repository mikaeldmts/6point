import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAccess } from "@/lib/access";
import { appOrigin, emailConfig } from "@/lib/email/config";
import { passwordResetEmail } from "@/lib/email/templates";
import { normalizeSettings } from "@/lib/settings";
import { countTodayByUser, quotaHealth } from "@/lib/quota";

export const dynamic = "force-dynamic";

type ProfileRow = {
  id: string;
  email: string | null;
  is_admin: boolean;
  subscription_status: "trial" | "active" | "pending" | "expired" | "blocked" | "paused" | "cancelled";
  trial_ends_at: string | null;
  mp_preapproval_id: string | null;
  subscription_method?: "recurring" | "one_time" | null;
  access_paid_until?: string | null;
  created_at: string;
  password_reset_required?: boolean;
  daily_message_limit?: number | null;
};

async function requireAdminApi() {
  const viewer = await getApiViewer();
  if (!viewer) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  if (!viewer.access.isAdmin) {
    return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { viewer };
}

/** Alfabeto sem caracteres que se confundem ao ditar/copiar (0/O, 1/l/I). */
const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function createTemporaryPassword() {
  let body = "";
  for (let index = 0; index < 10; index += 1) {
    body += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  }
  return `6p-${body}`;
}

export async function GET() {
  const guard = await requireAdminApi();
  if (guard.error) return guard.error;

  const admin = createAdminClient();

  const users: {
    id: string;
    email?: string | null;
    created_at?: string;
    last_sign_in_at?: string | null;
  }[] = [];

  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    users.push(...data.users.map((user) => ({
      id: user.id,
      email: user.email,
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at,
    })));
    if (data.users.length < 1000) break;
  }

  // `select("*")` não quebra se alguma coluna nova ainda não existir no banco.
  const { data: profiles } = await admin.from("profiles").select("*");

  const { data: nodeRows } = await admin.from("memory_nodes").select("user_id");

  const nodeCounts = new Map<string, number>();
  for (const row of nodeRows ?? []) {
    nodeCounts.set(row.user_id, (nodeCounts.get(row.user_id) ?? 0) + 1);
  }

  const messagesToday = await countTodayByUser();
  // A cota só vale se o consumo for medido: o painel avisa quando não é.
  const health = await quotaHealth();

  const profileById = new Map(((profiles ?? []) as ProfileRow[]).map((profile) => [profile.id, profile]));

  const rows = users
    .map((user) => {
      const profile = profileById.get(user.id);
      const access = profile
        ? computeAccess({
            is_admin: profile.is_admin,
            subscription_status: profile.subscription_status,
            trial_ends_at: profile.trial_ends_at,
            subscription_method: profile.subscription_method ?? null,
            access_paid_until: profile.access_paid_until ?? null,
          })
        : { hasAccess: false, status: "pending" as const };

      return {
        id: user.id,
        email: profile?.email ?? user.email ?? "—",
        is_admin: profile?.is_admin ?? false,
        subscription_status: profile?.subscription_status ?? "pending",
        effective_status: access.status,
        has_access: access.hasAccess,
        trial_ends_at: profile?.trial_ends_at ?? null,
        subscription_method: profile?.subscription_method ?? null,
        access_paid_until: profile?.access_paid_until ?? null,
        nodes: nodeCounts.get(user.id) ?? 0,
        created_at: profile?.created_at ?? user.created_at ?? null,
        mp_preapproval_id: profile?.mp_preapproval_id ?? null,
        password_reset_required: Boolean(profile?.password_reset_required),
        daily_message_limit: profile?.daily_message_limit ?? null,
        messages_today: messagesToday.get(user.id) ?? 0,
        last_sign_in_at: user.last_sign_in_at ?? null,
      };
    })
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))
    .reverse();

  const { data: settings } = await admin.from("system_settings").select("*").eq("id", 1).maybeSingle();

  return NextResponse.json({
    users: rows,
    settings: normalizeSettings(settings),
    quota_health: health,
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("grant_days"), userId: z.string().uuid(), days: z.number().int().min(1).max(3650) }),
  z.object({ action: z.literal("activate"), userId: z.string().uuid() }),
  z.object({ action: z.literal("block"), userId: z.string().uuid() }),
  z.object({ action: z.literal("unblock"), userId: z.string().uuid() }),
  z.object({ action: z.literal("reset_password"), userId: z.string().uuid() }),
  z.object({ action: z.literal("cancel_password_reset"), userId: z.string().uuid() }),
  z.object({ action: z.literal("send_reset_link"), userId: z.string().uuid() }),
  z.object({ action: z.literal("set_admin"), userId: z.string().uuid(), isAdmin: z.boolean() }),
  z.object({
    action: z.literal("set_message_limit"),
    userId: z.string().uuid(),
    // null = herdar a cota global; 0 = sem limite para esta pessoa.
    limit: z.number().int().min(0).max(100000).nullable(),
  }),
]);

export async function POST(request: Request) {
  const guard = await requireAdminApi();
  if (guard.error) return guard.error;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, subscription_status, trial_ends_at")
    .eq("id", parsed.data.userId)
    .maybeSingle();

  if (!profile) return NextResponse.json({ error: "not_found" }, { status: 404 });

  /** Senha temporária: o admin repassa à pessoa e o app exige criar outra ao entrar. */
  if (parsed.data.action === "reset_password") {
    const { data: target, error: userError } = await admin.auth.admin.getUserById(parsed.data.userId);
    if (userError || !target.user) {
      return NextResponse.json({ error: "user_not_found" }, { status: 404 });
    }
    if (!target.user.email) {
      return NextResponse.json({ error: "no_email" }, { status: 400 });
    }

    const temporaryPassword = createTemporaryPassword();
    const patch: { password: string; email_confirm?: boolean } = { password: temporaryPassword };
    // Quem nunca confirmou o e-mail também não consegue entrar: confirmamos junto.
    if (!target.user.email_confirmed_at) patch.email_confirm = true;

    const { error: updateError } = await admin.auth.admin.updateUserById(parsed.data.userId, patch);
    if (updateError) {
      console.error("[admin/users] reset_password:", updateError.message);
      return NextResponse.json({ error: "update_failed" }, { status: 500 });
    }

    const { error: flagError } = await admin
      .from("profiles")
      .update({ password_reset_required: true })
      .eq("id", parsed.data.userId);
    if (flagError) console.error("[admin/users] reset flag:", flagError.message);

    return NextResponse.json({
      ok: true,
      email: target.user.email,
      temporary_password: temporaryPassword,
      force_reset: !flagError,
    });
  }

  /** Link de redefinição enviado pelo Resend (mesmo caminho do e-mail de cadastro). */
  if (parsed.data.action === "send_reset_link") {
    const config = emailConfig();
    if (!config) return NextResponse.json({ error: "email_not_configured" }, { status: 503 });

    const { data: target, error: userError } = await admin.auth.admin.getUserById(parsed.data.userId);
    if (userError || !target.user?.email) {
      return NextResponse.json({ error: "user_not_found" }, { status: 404 });
    }

    const { data: generated, error: linkError } = await admin.auth.admin.generateLink({
      type: "recovery",
      email: target.user.email,
    });
    const tokenHash = generated?.properties?.hashed_token;
    if (linkError || !tokenHash) {
      console.error("[admin/users] generateLink recovery:", linkError?.message ?? "sem token");
      return NextResponse.json({ error: "link_failed" }, { status: 500 });
    }

    const link =
      `${appOrigin(request)}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}` +
      `&type=recovery&next=${encodeURIComponent("/definir-senha")}`;

    const { subject, html, text } = passwordResetEmail(link);
    const { error: sendError } = await new Resend(config.apiKey).emails.send({
      from: config.from,
      to: target.user.email,
      subject,
      html,
      text,
    });
    if (sendError) {
      console.error("[admin/users] resend reset:", sendError.message);
      return NextResponse.json({ error: "send_failed" }, { status: 502 });
    }

    await admin.from("profiles").update({ password_reset_required: true }).eq("id", parsed.data.userId);

    return NextResponse.json({ ok: true, email: target.user.email });
  }

  if (parsed.data.action === "cancel_password_reset") {
    const { error } = await admin
      .from("profiles")
      .update({ password_reset_required: false })
      .eq("id", parsed.data.userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "set_admin") {
    if (parsed.data.userId === guard.viewer.user.id) {
      return NextResponse.json({ error: "self_admin_change" }, { status: 403 });
    }
    const { error } = await admin
      .from("profiles")
      .update({ is_admin: parsed.data.isAdmin })
      .eq("id", parsed.data.userId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "set_message_limit") {
    const { error } = await admin
      .from("profiles")
      .update({ daily_message_limit: parsed.data.limit })
      .eq("id", parsed.data.userId);
    if (error) {
      if (error.code === "42703") {
        return NextResponse.json(
          { error: "column_missing", column: "daily_message_limit" },
          { status: 409 },
        );
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "grant_days") {
    const base = Math.max(Date.now(), profile.trial_ends_at ? new Date(profile.trial_ends_at).getTime() : 0);
    const trialEndsAt = new Date(base + parsed.data.days * 86_400_000).toISOString();
    const { error } = await admin
      .from("profiles")
      .update({
        trial_ends_at: trialEndsAt,
        subscription_status: profile.subscription_status === "active" ? "active" : "trial",
      })
      .eq("id", profile.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, trial_ends_at: trialEndsAt });
  }

  if (parsed.data.action === "activate") {
    const { error } = await admin
      .from("profiles")
      .update({ subscription_status: "active", trial_ends_at: null })
      .eq("id", profile.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "block") {
    const { error } = await admin
      .from("profiles")
      .update({ subscription_status: "blocked" })
      .eq("id", profile.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const { error } = await admin
    .from("profiles")
    .update({ subscription_status: "pending", trial_ends_at: null })
    .eq("id", profile.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
