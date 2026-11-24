"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const errorMessages: Record<string, string> = {
  "link-invalido": "Este link direto é inválido ou foi revogado.",
  "link-expirado": "Este link expirou ou já foi usado. Se ainda não confirmou o e-mail, crie a conta novamente para receber outro.",
  confirmacao: "Não foi possível confirmar seu e-mail. Tente entrar novamente.",
};

export default function AuthForm({
  initialError,
  next = "/app",
}: {
  initialError?: string;
  next?: string;
}) {
  const router = useRouter();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(
    initialError ? errorMessages[initialError] ?? "Algo deu errado." : null,
  );
  const [isError, setIsError] = useState(Boolean(initialError));

  const target = next.startsWith("/") ? next : "/app";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage(null);
    setIsError(false);

    try {
      const supabase = createSupabaseBrowserClient();

      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(target)}` },
        });

        if (error) throw error;

        if (!data.session) {
          setMessage("Conta criada! Confirme seu e-mail para começar seu dia grátis de teste.");
          setIsError(false);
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
            ? "Este e-mail já tem conta. Tente entrar."
            : /password should be at least/i.test(raw)
              ? "A senha precisa ter pelo menos 6 caracteres."
              : /email not confirmed/i.test(raw)
                ? "Confirme seu e-mail antes de entrar."
                : raw;
      setMessage(friendly);
      setIsError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm animate-slide-up">
      <div className="mb-8 flex flex-col items-center text-center">
        <Link href="/" className="mb-5 flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.jpg"
            alt="6point"
            className="h-10 w-10 rounded-lg object-cover ring-1 ring-white/15 animate-float"
          />
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {mode === "signin" ? "Bem-vindo de volta" : "Crie seu segundo cérebro"}
        </h1>
        <p className="mt-2 text-sm text-mist">
          {mode === "signin"
            ? "Sua memória neural está esperando por você."
            : "1 dia de teste grátis, sem cartão, com memória neural completa."}
        </p>
      </div>

      <div className="mb-6 grid grid-cols-2 rounded-xl border border-line bg-panel p-1 text-sm">
        <button
          type="button"
          onClick={() => setMode("signin")}
          className={`rounded-lg py-2 transition ${mode === "signin" ? "bg-ink text-void shadow-sm" : "text-mist hover:text-ink"}`}
        >
          Entrar
        </button>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`rounded-lg py-2 transition ${mode === "signup" ? "bg-ink text-void shadow-sm" : "text-mist hover:text-ink"}`}
        >
          Criar conta
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block animate-slide-up stagger-1">
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-mist uppercase">E-mail</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="voce@exemplo.com"
            className="w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm outline-none transition placeholder:text-mist/50 focus:border-white/40 focus-ring"
          />
        </label>

        <label className="block animate-slide-up stagger-2">
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-mist uppercase">Senha</span>
          <input
            type="password"
            required
            minLength={6}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="mínimo 6 caracteres"
            className="w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm outline-none transition placeholder:text-mist/50 focus:border-white/40 focus-ring"
          />
        </label>

        {message && (
          <p
            className={`animate-fade-in rounded-lg border px-3 py-2 text-xs leading-relaxed ${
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
          className="group relative w-full overflow-hidden rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-void transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60 animate-slide-up stagger-3"
        >
          <span className="relative z-10">{loading ? "Aguarde…" : mode === "signin" ? "Entrar" : "Começar teste grátis"}</span>
          <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
        </button>
      </form>

      <p className="mt-6 text-center text-xs leading-relaxed text-mist animate-fade-in">
        Ao continuar você concorda com o uso responsável da sua memória neural.
        <br />
        Seus dados ficam privados na sua conta.
      </p>
    </div>
  );
}
