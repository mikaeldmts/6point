import Link from "next/link";
import type { Metadata } from "next";
import { getAuthUser } from "@/lib/auth";
import { SparkIcon } from "@/components/icons";

export const metadata: Metadata = { title: "E-mail confirmado" };
export const dynamic = "force-dynamic";

export default async function ConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ manual?: string }>;
}) {
  const [user, { manual }] = await Promise.all([getAuthUser(), searchParams]);
  const needsSignIn = !user && Boolean(manual);

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-void px-6 py-12">
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
          WebkitMaskImage: "radial-gradient(ellipse at center, black 25%, transparent 72%)",
        }}
      />
      <div className="pointer-events-none absolute left-1/2 top-[-180px] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-accent/25 blur-[150px] animate-aurora" />
      <div className="pointer-events-none absolute bottom-[-220px] left-1/2 h-[480px] w-[480px] -translate-x-1/2 rounded-full bg-accent-2/20 blur-[150px] animate-aurora-slow" />

      <div className="relative z-10 w-full max-w-md animate-slide-up">
        <div className="rounded-3xl border border-line/80 bg-panel/70 p-8 text-center shadow-[0_40px_90px_-50px_rgba(0,0,0,0.95)] backdrop-blur-xl sm:p-10">
          <div className="relative mx-auto mb-6 grid h-20 w-20 place-items-center">
            <span className="absolute inset-0 rounded-full border border-emerald-400/30 ring-pulse" />
            <span
              className="absolute inset-0 rounded-full border border-emerald-400/20 ring-pulse"
              style={{ animationDelay: "1.2s" }}
            />
            <span className="relative grid h-16 w-16 place-items-center rounded-2xl border border-emerald-400/30 bg-emerald-400/10">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-8 w-8 text-emerald-300"
              >
                <path d="m5 12.5 4.5 4.5L19 7" />
              </svg>
            </span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">E-mail confirmado</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-mist">
            {user?.email ? (
              <>
                A conta <span className="font-medium text-ink">{user.email}</span> está ativa. Seu
                segundo cérebro já está de pé, esperando a primeira conversa.
              </>
            ) : (
              <>
                Sua conta está ativa. Agora é só entrar e começar a construir seu mapa neural — a
                primeira conversa já cria os primeiros nós.
              </>
            )}
          </p>

          {needsSignIn && (
            <p className="mt-6 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-left text-[11px] leading-relaxed text-amber-200">
              O link foi aberto em outro navegador ou aparelho, então a sessão não abriu
              automaticamente. Seu e-mail já está confirmado: entre com o mesmo e-mail e senha.
            </p>
          )}

          <div className="mt-7 grid gap-2.5">
            {needsSignIn ? (
              <>
                <Link
                  href="/login"
                  className="group relative flex items-center justify-center gap-2 overflow-hidden rounded-xl bg-ink px-4 py-3.5 text-sm font-semibold text-void transition hover:bg-white"
                >
                  <SparkIcon className="h-4 w-4 text-void/70 transition group-hover:rotate-90" />
                  Entrar e abrir meu cérebro
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-black/10 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                </Link>
                <Link
                  href="/app"
                  className="rounded-xl border border-line bg-panel-2/70 px-4 py-3 text-sm font-medium text-mist transition hover:border-white/25 hover:text-ink"
                >
                  Já estou logado neste navegador
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/app"
                  className="group relative flex items-center justify-center gap-2 overflow-hidden rounded-xl bg-ink px-4 py-3.5 text-sm font-semibold text-void transition hover:bg-white"
                >
                  <SparkIcon className="h-4 w-4 text-void/70 transition group-hover:rotate-90" />
                  Abrir meu cérebro
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-black/10 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                </Link>
                {!user && (
                  <Link
                    href="/login"
                    className="rounded-xl border border-line bg-panel-2/70 px-4 py-3 text-sm font-medium text-mist transition hover:border-white/25 hover:text-ink"
                  >
                    Ir para o login
                  </Link>
                )}
              </>
            )}
          </div>

          <p className="mt-6 text-[11px] leading-relaxed text-mist/80">
            Guarde este e-mail: ele é a prova de que sua memória neural é só sua.
          </p>
        </div>
      </div>
    </main>
  );
}
