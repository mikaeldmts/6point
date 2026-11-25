import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import PasswordResetForm from "@/components/PasswordResetForm";
import ThemeToggle from "@/components/ThemeToggle";
import { getAuthUser } from "@/lib/auth";
import { resolveLogoUrl } from "@/lib/branding";
import { getSystemSettings } from "@/lib/settings";
import { BrainIcon, ArrowLeftIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Criar nova senha" };
export const dynamic = "force-dynamic";

export default async function NewPasswordPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login?next=/definir-senha");

  const logoUrl = resolveLogoUrl((await getSystemSettings()).logo_url);

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-void px-5 py-10">
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--color-line-bright) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line-bright) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
        }}
      />
      <div className="pointer-events-none absolute -top-40 left-[10%] h-[460px] w-[460px] rounded-full bg-accent/25 blur-[150px] animate-aurora" />
      <div className="pointer-events-none absolute -bottom-48 right-[8%] h-[500px] w-[500px] rounded-full bg-accent-2/20 blur-[160px] animate-aurora-slow" />

      <div className="absolute right-4 top-4 z-20 flex items-center gap-2 sm:right-6 sm:top-6">
        <ThemeToggle showLabel />
      </div>

      <div className="relative z-10 w-full max-w-[420px] animate-slide-up">
        <div className="mb-5">
          <Link
            href="/login"
            className="group inline-flex items-center gap-1.5 rounded-full border border-line/80 bg-panel/50 px-3 py-1.5 text-[11px] font-medium text-mist backdrop-blur transition hover:border-line-bright hover:text-ink"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            Voltar para o login
          </Link>
        </div>

        <div className="mb-6 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoUrl}
            alt="6point"
            className="mb-4 h-12 w-12 rounded-xl object-cover ring-1 ring-ink/20 animate-float"
          />
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[26px]">Criar nova senha</h1>
          <p className="mt-2 max-w-[340px] text-sm leading-relaxed text-mist">
            O administrador liberou um reset para{" "}
            <span className="font-medium text-ink">{user.email}</span>. Escolha uma senha nova para
            voltar ao seu mapa neural.
          </p>
        </div>

        <PasswordResetForm />

        <p className="mt-5 flex items-center justify-center gap-2 text-center text-[11px] text-mist/80">
          <BrainIcon className="h-3.5 w-3.5 text-mist/70" />
          Sua memória continua intacta — só a senha muda.
        </p>
      </div>
    </main>
  );
}
