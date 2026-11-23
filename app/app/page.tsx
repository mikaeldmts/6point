import type { Metadata } from "next";
import Workspace from "@/components/Workspace";
import { requireViewer } from "@/lib/auth";
import { loadGraph } from "@/lib/memory";

export const metadata: Metadata = { title: "Memória e chat" };
export const dynamic = "force-dynamic";

export default async function AppPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const viewer = await requireViewer();
  const graph = await loadGraph(viewer.user.id);
  const { checkout } = await searchParams;

  return (
    <Workspace
      userId={viewer.user.id}
      email={viewer.user.email ?? viewer.profile.email ?? ""}
      initialNodes={graph.nodes}
      initialEdges={graph.edges}
      access={viewer.access}
      price={viewer.settings.subscription_price}
      checkoutReturn={checkout === "retorno"}
    />
  );
}
