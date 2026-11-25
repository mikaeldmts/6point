"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DEFAULT_LOGO_URL } from "@/lib/branding";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { BrainIcon, SparkIcon } from "@/components/icons";

const errorMessages: Record<string, string> = {
  "link-invalido": "Este link direto é inválido ou foi revogado.",
  "link-expirado":
    "Este link expirou ou já foi usado. Se ainda não confirmou o e-mail, entre com sua senha para receber outro.",
  confirmacao:
    "Não conseguimos concluir a confirmação por este link. Se a conta já foi confirmada, entre com seu e-mail e senha; se não, crie a conta de novo para receber outro link.",
};

/**
 * Pede ao servidor que envie o link de confirmação pelo nosso provedor (Resend).
 *
 * Sem `RESEND_API_KEY` a rota responde 503 e o cadastro segue pelo envio padrão
 * do Supabase, então nada quebra em ambientes sem a chave.
 */
async function requestSignupEmail(payload: { email: string; password: string }) {
  const response = await fetch("/api/auth/signup-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (response.status === 503) return "unconfigured" as const;
  if (response.ok) return "sent" as const;

  const data = (await response.json().catch(() => null)) as { error?: string } | null;

  if (data?.error === "rate_limited") {
    throw new Error("Muitos envios em pouco tempo. Aguarde alguns minutos e tente novamente.");
  }
  if (data?.error === "already_registered") {
    throw new Error("Este e-mail já tem conta confirmada. Use a aba Entrar.");
  }

  throw new Error("Não conseguimos enviar o e-mail de confirmação agora. Tente novamente.");
}

/**
 * URL pública e estável do app.
 *
 * Preferimos NEXT_PUBLIC_APP_URL para o link do e-mail nunca apontar para um
 * deployment de preview da Vercel que já foi removido (é isso que gera
 * "404 DEPLOYMENT_NOT_FOUND"). Em localhost usamos a origem atual para poder
 * testar o fluxo no navegador local.
 */
function appOrigin() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  const current = window.location.origin;
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(current);
  return configured && !isLocal ? configured : current;
}

function MailIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 7.1 5.3a1.6 1.6 0 0 0 1.8 0L20 7" />
    </svg>
  );
}

function LockIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="4" y="10" width="16" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function EyeIcon({ off = false, className = "h-4 w-4" }: { off?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 20 20 4" />}
    </svg>
  );
}

function ArrowIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M5 12h13M13 6.5 18.5 12 13 17.5" />
    </svg>
  );
}

function CheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

function Spinner() {
  return (
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-void/30 border-t-void" aria-hidden />
  );
}

const fieldClass =
  "w-full rounded-xl border-2 border-line bg-panel-2/70 py-3 pl-11 pr-4 text-sm text-ink outline-none transition placeholder:text-mist/45 hover:border-line-bright focus:border-accent/70 focus:bg-panel-2 focus-ring";

export default function AuthForm({
  initialError,
  next = "/app",
  logoUrl = DEFAULT_LOGO_URL,
}: {
  initialError?: string;
  next?: string;
  logoUrl?: string;
}) {
  const router = useRouter();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(
    initialError ? (errorMessages[initialError] ?? "Algo deu errado.") : null,
  );
  const [isError, setIsError] = useState(Boolean(initialError));
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  const target = next.startsWith("/") && !next.startsWith("//") ? next : "/app";

  function switchMode(nextMode: "signin" | "signup") {
    setMode(nextMode);
    setMessage(null);
    setIsError(false);
    setSentTo(null);
    setResent(false);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage(null);
    setIsError(false);

    try {
      const supabase = createSupabaseBrowserClient();
      const callback = `${appOrigin()}/auth/callback?next=${encodeURIComponent("/auth/confirmado")}`;

      if (mode === "signup") {
        const sent = await requestSignupEmail({ email: email.trim().toLowerCase(), password });

        if (sent === "sent") {
          setSentTo(email.trim());
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: callback },
        });

        if (error) throw error;

        if (!data.session) {
          setSentTo(email.trim());
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }

      router.replace(target);
      router.refresh();
    } catch (error) {
      const raw = error instanceof Error ? error.message : "Erro inesperado";
      const friendly =
        /invalid login credentials/i.test(raw)
          ? "E-mail ou senha incorretos."
          : /already registered/i.test(raw)
            ? "Este e-mail já tem conta. Use a aba Entrar."
            : /password should be at least/i.test(raw)
              ? "A senha precisa ter pelo menos 6 caracteres."
              : /email not confirmed/i.test(raw)
                ? "Confirme seu e-mail antes de entrar. Reenvie o link abaixo."
                : raw;
      setMessage(friendly);
      setIsError(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (!sentTo) return;
    setResending(true);
    setResent(false);
    try {
      const sent = await requestSignupEmail({ email: sentTo.toLowerCase(), password });

      if (sent === "unconfigured") {
        const supabase = createSupabaseBrowserClient();
        const { error } = await supabase.auth.resend({
          type: "signup",
          email: sentTo,
          options: {
            emailRedirectTo: `${appOrigin()}/auth/callback?next=${encodeURIComponent("/auth/confirmado")}`,
          },
        });
        if (error) throw error;
      }

      setResent(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível reenviar agora.");
      setIsError(true);
    } finally {
      setResending(false);
    }
  }

  /* ---------------------------- e-mail enviado ---------------------------- */
  if (sentTo) {
    return (
      <div className="w-full max-w-[400px] animate-slide-up">
        <div className="toon-card relative overflow-hidden rounded-3xl bg-panel/90 p-7 text-center backdrop-blur-xl sm:p-9">
          <div className="pointer-events-none absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-accent/25 blur-3xl" />

          <div className="relative mx-auto mb-6 grid h-16 w-16 place-items-center rounded-2xl border border-line-bright/60 bg-surface">
            <span className="absolute inset-0 rounded-2xl animate-glow" />
            <MailIcon className="h-7 w-7 text-accent-2" />
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">Confira seu e-mail</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-mist">
            Enviamos o link de confirmação para{" "}
            <span className="font-medium text-ink">{sentTo}</span>. Ao clicar, você cai direto na
            página de boas-vindas do seu segundo cérebro.
          </p>

          <ol className="mx-auto mt-7 space-y-3 text-left">
            {[
              "Abra a mensagem de “Confirme seu cadastro”.",
              "Clique em “Confirmar e-mail”.",
              "Pronto: seu mapa neural já começa vazio, esperando você.",
            ].map((step, index) => (
              <li key={step} className="flex items-start gap-3 text-xs leading-relaxed text-mist">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line bg-void/60 font-mono text-[10px] text-ink">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>

          <div className="mt-7 rounded-xl border border-line/80 bg-void/40 px-4 py-3 text-[11px] leading-relaxed text-mist">
            Não chegou em alguns minutos? Verifique spam ou promoções — e confirme se o e-mail está
            correto.
          </div>

          {resent && (
            <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-emerald-300 animate-fade-in">
              <CheckIcon className="h-3.5 w-3.5" /> Novo link enviado.
            </p>
          )}
          {isError && message && (
            <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {message}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="w-full rounded-xl border border-line bg-panel-2/80 py-3 text-sm font-medium transition hover:border-line-bright hover:bg-panel-2 disabled:opacity-60"
            >
              {resending ? "Reenviando…" : "Reenviar link de confirmação"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setMessage(null);
                setIsError(false);
                setMode("signin");
              }}
              className="text-xs text-mist underline-offset-4 transition hover:text-ink hover:underline"
            >
              Usar outro e-mail
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------- formulário ------------------------------ */
  return (
    <div className="w-full max-w-[400px] animate-slide-up">
      <div className="mb-7 flex flex-col items-center text-center lg:items-start lg:text-left">
        <Link href="/" className="mb-5 flex items-center gap-2.5 lg:hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoUrl}
            alt="6point"
            className="h-10 w-10 rounded-xl object-cover ring-1 ring-ink/20 animate-float"
          />
          <span className="text-sm font-semibold tracking-tight">6point</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[26px]">
          {mode === "signin" ? "Bem-vindo de volta" : "Crie seu segundo cérebro"}
        </h1>
        <p className="mt-2 max-w-[320px] text-sm leading-relaxed text-mist">
          {mode === "signin"
            ? "Sua memória neural está exatamente onde você deixou."
            : "1 dia de teste grátis, sem cartão. Suas ideias ganham cor, conexão e memória."}
        </p>
      </div>

      <div className="toon-card relative rounded-3xl bg-panel/90 p-5 backdrop-blur-xl sm:p-7">
        <div className="pointer-events-none absolute inset-x-8 -top-px h-px bg-gradient-to-r from-transparent via-line-bright to-transparent" />

        <div className="relative mb-6 grid grid-cols-2 rounded-full border-2 border-line bg-void/60 p-1 text-sm">
          <div className="pointer-events-none absolute inset-1 grid grid-cols-2">
            <span
              className={`rounded-full bg-ink shadow-[0_6px_20px_-6px_rgba(255,255,255,0.5)] transition-transform duration-300 ease-out ${
                mode === "signup" ? "translate-x-full" : "translate-x-0"
              }`}
            />
          </div>
          <button
            type="button"
            onClick={() => switchMode("signin")}
            className={`relative z-10 rounded-full py-2 transition-colors ${
              mode === "signin" ? "text-void" : "text-mist hover:text-ink"
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => switchMode("signup")}
            className={`relative z-10 rounded-full py-2 transition-colors ${
              mode === "signup" ? "text-void" : "text-mist hover:text-ink"
            }`}
          >
            Criar conta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block animate-slide-up stagger-1">
            <span className="mb-1.5 block text-[11px] font-medium tracking-[0.14em] text-mist uppercase">
              E-mail
            </span>
            <div className="relative">
              <MailIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/60" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="voce@exemplo.com"
                className={fieldClass}
              />
            </div>
          </label>

          <label className="block animate-slide-up stagger-2">
            <span className="mb-1.5 flex items-center justify-between text-[11px] font-medium tracking-[0.14em] text-mist uppercase">
              Senha
              <span className="normal-case tracking-normal text-[10px] text-mist/70">
                mín. 6 caracteres
              </span>
            </span>
            <div className="relative">
              <LockIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/60" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={6}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                className={`${fieldClass} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-mist transition hover:bg-surface-2 hover:text-ink"
              >
                <EyeIcon off={showPassword} />
              </button>
            </div>
          </label>

          {message && (
            <p
              className={`animate-fade-in rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                isError
                  ? "border-red-500/30 bg-red-500/10 text-red-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              }`}
            >
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="toon-btn group relative mt-1 flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#0ea5e9] to-[#7c3aed] px-4 py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 animate-slide-up stagger-3"
          >
            {loading ? <Spinner /> : <SparkIcon className="h-4 w-4 text-void/70 transition group-hover:rotate-90" />}
            <span>{loading ? "Aguarde…" : mode === "signin" ? "Entrar" : "Começar teste grátis"}</span>
            {!loading && <ArrowIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-black/10 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          </button>
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[10px] tracking-wide text-mist/80 uppercase animate-fade-in">
          <span className="flex items-center gap-1">
            <CheckIcon className="h-3 w-3 text-accent-2" /> 1 dia grátis
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span className="flex items-center gap-1">
            <CheckIcon className="h-3 w-3 text-accent-2" /> sem cartão
          </span>
          <span className="h-1 w-1 rounded-full bg-line" />
          <span className="flex items-center gap-1">
            <CheckIcon className="h-3 w-3 text-accent-2" /> dados privados
          </span>
        </div>
      </div>

      <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-mist animate-fade-in">
        <BrainIcon className="h-3.5 w-3.5 text-mist/70" />
        Sua memória neural nunca aparece para outras contas.
      </p>
    </div>
  );
}
