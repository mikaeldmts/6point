import { createAdminClient } from "@/lib/supabase/admin";
import type { SystemSettings } from "@/lib/types";

export const DEFAULT_PRICE = 9.99;

export async function getSystemSettings(): Promise<SystemSettings> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("system_settings")
      .select("subscription_price, free_trial_enabled")
      .eq("id", 1)
      .maybeSingle();

    return {
      subscription_price: Number(data?.subscription_price ?? DEFAULT_PRICE),
      free_trial_enabled: data?.free_trial_enabled ?? true,
    };
  } catch {
    return { subscription_price: DEFAULT_PRICE, free_trial_enabled: true };
  }
}
