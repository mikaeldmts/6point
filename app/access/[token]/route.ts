import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hashToken } from "@/lib/access-token";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

function invalid(request: Request, reason: string) {
  return NextResponse.redirect(new URL(`/login?erro=${reason}`, request.url));
}

export async function GET(request: Request, { params }: Params) {
  const { token } = await params;

  if (!token || token.length < 16) {
    return invalid(request, "link-invalido");
  }

  const admin = createAdminClient();

  const { data: link } = await admin
    .from("access_links")
    .select("id, user_id, is_active")
    .eq("token_hash", hashToken(token))
    .eq("is_active", true)
    .maybeSingle();

  if (!link) return invalid(request, "link-invalido");

  const { data: userData, error: userError } = await admin.auth.admin.getUserById(link.user_id);
  const email = userData?.user?.email;

  if (userError || !email) return invalid(request, "link-invalido");

  const { data: generated, error: generateError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });

  const hashedToken = generated?.properties?.hashed_token;
  if (generateError || !hashedToken) {
    console.error("[access] generateLink falhou", generateError);
    return invalid(request, "link-expirado");
  }

  const supabase = await createSupabaseServerClient();
  const { error: otpError } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: hashedToken,
  });

  if (otpError) {
    console.error("[access] verifyOtp falhou", otpError);
    return invalid(request, "link-expirado");
  }

  await admin
    .from("access_links")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", link.id);

  return NextResponse.redirect(new URL("/app", request.url));
}
