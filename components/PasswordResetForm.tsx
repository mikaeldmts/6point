"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { CheckIcon, SparkIcon } from "@/components/icons";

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

const fieldClass =
  "w-full rounded-xl border-2 border-line bg-panel-2/70 py-3 pl-11 pr-12 text-sm text-ink outline-none transition placeholder:text-mist/45 hover:border-line-bright focus:border-accent/70 focus:bg-panel-2 focus-ring";

export default function PasswordResetForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);

    if (password.length < 6) {
      setMessage("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }
    if (password !== confirmation) {
      setMessage("As duas senhas precisam ser iguais.");
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      // O admin marcou este perfil; agora que a senha nova existe, limpamos o aviso.
      await fetch("/api/auth/password-updated", { method: "POST" }).catch(() => null);

      setSaved(true);
      router.replace("/app");
      router.refresh();
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      setMessage(
        /at least/i.test(raw)
          ? "A senha precisa ter pelo menos 6 caracteres."
          : /different|same|reuse/i.test(raw)
            ? "Escolha uma senha diferente da senha temporária."
            : "Não foi possível salvar a nova senha. Tente novamente.",
      );
      setLoading(false);
    }
  }

  return (
    <div className="toon-card relative rounded-3xl bg-panel/90 p-5 backdrop-blur-xl sm:p-7">
      <div className="pointer-events-none absolute inset-x-8 -top-px h-px bg-gradient-to-r from-transparent via-line-bright to-transparent" />

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1.5 flex items-center justify-between text-[11px] font-medium tracking-[0.14em] text-mist uppercase">
            Nova senha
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
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              className={fieldClass}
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

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-medium tracking-[0.14em] text-mist uppercase">
            Repetir a nova senha
          </span>
          <div className="relative">
            <CheckIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/60" />
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="••••••••"
              className={fieldClass}
            />
          </div>
        </label>

        {message && (
          <p className="animate-fade-in rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300">
            {message}
          </p>
        )}
        {saved && (
          <p className="animate-fade-in rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-300">
            Senha criada. Abrindo seu mapa neural…
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="toon-btn group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#0ea5e9] to-[#7c3aed] px-4 py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          <SparkIcon className="h-4 w-4 text-void/70 transition group-hover:rotate-90" />
          <span>{loading ? "Salvando…" : "Salvar nova senha"}</span>
        </button>
      </form>
    </div>
  );
}
