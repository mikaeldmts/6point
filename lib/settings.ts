import { createAdminClient } from "@/lib/supabase/admin";
import type { SystemSettings } from "@/lib/types";

export const DEFAULT_PRICE = 9.99;

type SettingsRow = {
  subscription_price?: unknown;
  free_trial_enabled?: unknown;
  logo_url?: unknown;
};

export function normalizeSettings(row: SettingsRow | null | undefined): SystemSettings {
  return {
    subscription_price: Number(row?.subscription_price ?? DEFAULT_PRICE),
    free_trial_enabled: row?.free_trial_enabled === false ? false : true,
    logo_url: typeof row?.logo_url === "string" ? row.logo_url.trim() : "",
  };
}

export async function getSystemSettings(): Promise<SystemSettings> {
  try {
    const admin = createAdminClient();
    // `select("*")` mantém preço e teste funcionando mesmo se a coluna
    // `logo_url` ainda não tiver sido criada no banco.
    const { data } = await admin.from("system_settings").select("*").eq("id", 1).maybeSingle();

    return normalizeSettings(data);
  } catch {
    return normalizeSettings(null);
  }
}
