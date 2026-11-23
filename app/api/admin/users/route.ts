import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeAccess } from "@/lib/access";

export const dynamic = "force-dynamic";

async function requireAdminApi() {
  const viewer = await getApiViewer();
  if (!viewer) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  if (!viewer.access.isAdmin) {
    return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { viewer };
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

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, email, is_admin, subscription_status, trial_ends_at, mp_preapproval_id, created_at");

  const { data: nodeRows } = await admin.from("memory_nodes").select("user_id");

  const nodeCounts = new Map<string, number>();
  for (const row of nodeRows ?? []) {
    nodeCounts.set(row.user_id, (nodeCounts.get(row.user_id) ?? 0) + 1);
  }

  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  const rows = users
    .map((user) => {
      const profile = profileById.get(user.id);
      const access = profile
        ? computeAccess({
            is_admin: profile.is_admin,
            subscription_status: profile.subscription_status,
            trial_ends_at: profile.trial_ends_at,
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
        nodes: nodeCounts.get(user.id) ?? 0,
        created_at: profile?.created_at ?? user.created_at ?? null,
        mp_preapproval_id: profile?.mp_preapproval_id ?? null,
      };
    })
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))
    .reverse();

  const { data: settings } = await admin
    .from("system_settings")
    .select("subscription_price, free_trial_enabled")
    .eq("id", 1)
    .maybeSingle();

  return NextResponse.json({
    users: rows,
    settings: {
      subscription_price: Number(settings?.subscription_price ?? 9.99),
      free_trial_enabled: settings?.free_trial_enabled ?? true,
    },
  });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("grant_days"), userId: z.string().uuid(), days: z.number().int().min(1).max(3650) }),
  z.object({ action: z.literal("activate"), userId: z.string().uuid() }),
  z.object({ action: z.literal("block"), userId: z.string().uuid() }),
  z.object({ action: z.literal("unblock"), userId: z.string().uuid() }),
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
