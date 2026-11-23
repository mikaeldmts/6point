import type { Metadata } from "next";
import AdminPanel from "@/components/AdminPanel";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const viewer = await requireAdmin();

  return <AdminPanel adminEmail={viewer.user.email ?? viewer.profile.email ?? ""} />;
}
