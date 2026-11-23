import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/access-token";
import type { AccessLinkInfo } from "@/lib/types";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  label: z.string().trim().max(60).optional(),
});

export async function GET() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data } = await admin
    .from("access_links")
    .select("id, label, created_at, last_used_at")
    .eq("user_id", viewer.user.id)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  return NextResponse.json({ links: (data ?? []) as AccessLinkInfo[] });
}

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  const label = parsed.success ? parsed.data.label ?? null : null;

  const token = randomBytes(32).toString("base64url");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("access_links")
    .insert({
      user_id: viewer.user.id,
      token_hash: hashToken(token),
      label,
      is_active: true,
    })
    .select("id, label, created_at, last_used_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const origin = new URL(request.url).origin;
  return NextResponse.json(
    {
      link: { ...(data as AccessLinkInfo), token },
      url: `${origin}/access/${token}`,
    },
    { status: 201 },
  );
}

export async function DELETE() {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { error } = await admin
    .from("access_links")
    .update({ is_active: false })
    .eq("user_id", viewer.user.id)
    .eq("is_active", true);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
