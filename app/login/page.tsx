import { redirect } from "next/navigation";
import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";
import { getAuthUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Entrar" };
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; erro?: string }>;
}) {
  const user = await getAuthUser();
  if (user) redirect("/app");

  const { next, erro } = await searchParams;

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-6 py-12">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[420px] -translate-x-1/2 rounded-full bg-violet-600/20 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[360px] w-[360px] rounded-full bg-cyan-500/10 blur-[120px]" />
      <div className="relative z-10 flex w-full justify-center">
        <AuthForm initialError={erro} next={next ?? "/app"} />
      </div>
    </main>
  );
}
