import type { Metadata } from "next";
import CheckoutClient from "@/components/CheckoutClient";
import { requireViewer } from "@/lib/auth";
import { resolveLogoUrl } from "@/lib/branding";

export const metadata: Metadata = { title: "Pagamento" };
export const dynamic = "force-dynamic";

export default async function SubscribePage() {
  const viewer = await requireViewer();
  const email = viewer.user.email ?? viewer.profile.email ?? "";

  return (
    <CheckoutClient
      email={email}
      price={viewer.settings.subscription_price}
      logoUrl={resolveLogoUrl(viewer.settings.logo_url)}
      active={viewer.access.status === "active"}
    />
  );
}
