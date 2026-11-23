"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const errorMessages: Record<string, string> = {
  "link-invalido": "Este link direto é inválido ou foi revogado.",
  "link-expirado": "Não foi possível entrar com este link. Gere um novo nas configurações.",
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
    <div className="w-full max-w-sm">
      <div className="mb-8 flex flex-col items-center text-center">
        <Link href="/" className="mb-4 flex items-center gap-2 text-sm font-medium tracking-[0.3em] text-mist uppercase">
          6point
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
          className={`rounded-lg py-2 transition ${mode === "signin" ? "bg-panel-2 text-ink shadow-sm" : "text-mist"}`}
        >
          Entrar
        </button>
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`rounded-lg py-2 transition ${mode === "signup" ? "bg-panel-2 text-ink shadow-sm" : "text-mist"}`}
        >
          Criar conta
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-mist uppercase">E-mail</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="voce@exemplo.com"
            className="w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm outline-none transition placeholder:text-mist/50 focus:border-glow/60 focus-ring"
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-mist uppercase">Senha</span>
          <input
            type="password"
            required
            minLength={6}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="mínimo 6 caracteres"
            className="w-full rounded-xl border border-line bg-panel px-4 py-3 text-sm outline-none transition placeholder:text-mist/50 focus:border-glow/60 focus-ring"
          />
        </label>

        {message && (
          <p
            className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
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
          className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-3 text-sm font-semibold text-void transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Aguarde…" : mode === "signin" ? "Entrar" : "Começar teste grátis"}
        </button>
      </form>

      <p className="mt-6 text-center text-xs leading-relaxed text-mist">
        Ao continuar você concorda com o uso responsável da sua memória neural.
        <br />
        Seus dados ficam privados na sua conta.
      </p>
    </div>
  );
}
