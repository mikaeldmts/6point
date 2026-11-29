"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { daysLeft, statusLabel } from "@/lib/access";
import { DEFAULT_LOGO_URL, isValidLogoUrl } from "@/lib/branding";
import { formatPrice } from "@/lib/format";
import { BrainIcon, CopyIcon, SparkIcon } from "@/components/icons";

type AdminUser = {
  id: string;
  email: string;
  is_admin: boolean;
  subscription_status: string;
  effective_status: string;
  has_access: boolean;
  trial_ends_at: string | null;
  nodes: number;
  created_at: string | null;
  mp_preapproval_id: string | null;
  subscription_method: "recurring" | "one_time" | null;
  access_paid_until: string | null;
  password_reset_required: boolean;
  daily_message_limit: number | null;
  messages_today: number;
  last_sign_in_at: string | null;
};

type AdminSettings = {
  subscription_price: number;
  free_trial_enabled: boolean;
  logo_url: string;
  allow_signups: boolean;
  daily_message_limit: number;
};

type QuotaHealth = {
  measured: boolean;
  atomic: boolean;
  detail: string | null;
};

type AdminData = {
  users: AdminUser[];
  settings: AdminSettings;
  quota_health?: QuotaHealth;
};

/** Cota diária própria de um usuário (vazio = usa a cota padrão do site). */
function QuotaControl({
  user,
  defaultLimit,
  busy,
  onSave,
}: {
  user: AdminUser;
  defaultLimit: number;
  busy: boolean;
  onSave: (limit: number | null) => void;
}) {
  const [value, setValue] = useState(
    user.daily_message_limit === null ? "" : String(user.daily_message_limit),
  );

  useEffect(() => {
    setValue(user.daily_message_limit === null ? "" : String(user.daily_message_limit));
  }, [user.daily_message_limit]);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-mist">
      <span className="uppercase tracking-wider text-mist/60">cota/dia</span>
      <input
        value={value}
        onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 5))}
        placeholder={defaultLimit > 0 ? `padrão: ${defaultLimit}` : "padrão: sem limite"}
        inputMode="numeric"
        aria-label={`Cota diária de ${user.email}`}
        className="w-24 rounded-md border border-line bg-void px-2 py-1 text-[10px] outline-none focus:border-glow/60"
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => onSave(value.trim() === "" ? null : Number(value))}
        className="rounded-md border border-line bg-panel-2 px-2 py-1 transition hover:border-amber-500/40 disabled:opacity-50"
      >
        Salvar cota
      </button>
      <span className="text-mist/60">0 = sem limite · vazio = padrão do site</span>
    </div>
  );
}

/** Senha temporária devolvida pelo reset, para repassar à pessoa. */
type ResetTicket = { email: string; password: string; forceReset: boolean };

export default function AdminPanel({ adminEmail }: { adminEmail: string }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [price, setPrice] = useState("9.99");
  const [savingPrice, setSavingPrice] = useState(false);
  const [savingTrial, setSavingTrial] = useState(false);
  const [savingSignups, setSavingSignups] = useState(false);
  const [dailyLimit, setDailyLimit] = useState("0");
  const [savingLimit, setSavingLimit] = useState(false);
  const [logoUrl, setLogoUrl] = useState("");
  const [savingLogo, setSavingLogo] = useState(false);
  const [logoBroken, setLogoBroken] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetTicket, setResetTicket] = useState<ResetTicket | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      if (response.status === 403) {
        setError("Acesso restrito ao administrador.");
        return;
      }
      if (!response.ok) throw new Error("load_failed");
      const payload = (await response.json()) as AdminData;
      setData(payload);
      setPrice(payload.settings.subscription_price.toFixed(2));
      setLogoUrl(payload.settings.logo_url);
      setDailyLimit(String(payload.settings.daily_message_limit ?? 0));
      setError(null);
    } catch {
      setError("Não foi possível carregar os dados do painel.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 2600);
  }

  async function copyText(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      flash(message);
    } catch {
      flash("Não foi possível copiar automaticamente. Selecione e copie manualmente.");
    }
  }

  function lastSeen(value: string | null) {
    if (!value) return "nunca entrou";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "acesso desconhecido";
    return `último acesso ${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" })}`;
  }

  async function userAction(userId: string, body: Record<string, unknown>, message: string) {
    setBusyUser(userId);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...body }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        flash(
          body?.error === "column_missing"
            ? "Falta uma coluna no banco: rode o SQL de supabase/schema.sql no SQL Editor do Supabase."
            : "Ação falhou. Tente novamente.",
        );
        return;
      }
      await load();
      flash(message);
    } catch {
      flash("Ação falhou. Tente novamente.");
    } finally {
      setBusyUser(null);
    }
  }

  async function resetPassword(user: AdminUser) {
    if (
      !window.confirm(
        `Criar uma senha temporária para ${user.email}? A senha atual deixa de funcionar e a pessoa precisará criar outra ao entrar.`,
      )
    ) {
      return;
    }

    setBusyUser(user.id);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_password", userId: user.id }),
      });
      const body = (await response.json().catch(() => null)) as
        | { email?: string; temporary_password?: string; force_reset?: boolean; error?: string }
        | null;

      if (!response.ok || !body?.temporary_password) {
        flash(
          body?.error === "no_email"
            ? "Esta conta não tem e-mail cadastrado."
            : "Não foi possível resetar a senha. Tente novamente.",
        );
        return;
      }

      setResetTicket({
        email: body.email ?? user.email,
        password: body.temporary_password,
        forceReset: Boolean(body.force_reset),
      });
      await load();
    } catch {
      flash("Não foi possível resetar a senha. Tente novamente.");
    } finally {
      setBusyUser(null);
    }
  }

  async function sendResetLink(user: AdminUser) {
    setBusyUser(user.id);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_reset_link", userId: user.id }),
      });
      if (response.ok) {
        await load();
        flash(`Link de nova senha enviado para ${user.email}.`);
        return;
      }
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      flash(
        response.status === 503 || body?.error === "email_not_configured"
          ? "Envio de e-mail não configurado (falta RESEND_API_KEY no servidor). Use a senha temporária."
          : "Não foi possível enviar o link agora.",
      );
    } catch {
      flash("Não foi possível enviar o link agora.");
    } finally {
      setBusyUser(null);
    }
  }

  async function saveSettings(payload: Record<string, unknown>, message: string) {
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => null)) as
        | (AdminSettings & { error?: string; column?: string })
        | null;

      if (!response.ok || !body || typeof body.subscription_price !== "number") {
        flash(
          body?.error === "column_missing"
            ? `Falta a coluna ${body.column || "nova"} no banco: rode o SQL de supabase/schema.sql no SQL Editor do Supabase.`
            : "Não foi possível salvar a configuração.",
        );
        return false;
      }

      setData((current) => (current ? { ...current, settings: body } : current));
      flash(message);
      return true;
    } catch {
      flash("Não foi possível salvar a configuração.");
      return false;
    }
  }

  async function saveLogo(value: string) {
    const next = value.trim();
    if (!isValidLogoUrl(next)) {
      flash("Use um link https://… ou um caminho do site começando com /.");
      return;
    }
    setSavingLogo(true);
    const ok = await saveSettings(
      { logo_url: next },
      next ? "Logo do site atualizada." : "Logo padrão restaurada.",
    );
    setSavingLogo(false);
    if (ok) setLogoUrl(next);
  }

  const logoPreview = isValidLogoUrl(logoUrl) && logoUrl.trim() ? logoUrl.trim() : DEFAULT_LOGO_URL;

  const totalNodes = data?.users.reduce((sum, user) => sum + user.nodes, 0) ?? 0;
  const activeUsers = data?.users.filter((user) => user.subscription_status === "active").length ?? 0;
  const trialUsers = data?.users.filter((user) => user.effective_status === "trial").length ?? 0;

  return (
    <main className="min-h-[100dvh] bg-void pb-16">
      <header className="sticky top-0 z-20 border-b border-line bg-void/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-4">
          <div>
            <p className="text-[10px] tracking-[0.3em] text-mist uppercase">6point · admin</p>
            <p className="text-sm font-medium">{adminEmail}</p>
          </div>
          <Link
            href="/app"
            className="rounded-lg border border-line bg-panel px-3 py-2 text-xs text-mist transition hover:text-ink"
          >
            Voltar ao app
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl space-y-5 px-5 py-6">
        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>
        )}

        <section className="grid grid-cols-3 gap-2">
          {[
            { label: "Usuários", value: data?.users.length ?? 0 },
            { label: "Ativos", value: activeUsers },
            { label: "Nós totais", value: totalNodes },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-line bg-panel px-4 py-3">
              <p className="text-[10px] tracking-wider text-mist uppercase">{stat.label}</p>
              <p className="mt-1 text-xl font-semibold">{stat.value}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center gap-2">
              <SparkIcon className="h-4 w-4 text-violet-300" />
              <h2 className="text-sm font-semibold">Valor da assinatura</h2>
            </div>
            <p className="mt-1 text-[11px] text-mist">
              Aplicado imediatamente nos novos checkouts do Mercado Pago.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-xs text-mist">R$</span>
              <input
                value={price}
                onChange={(event) => setPrice(event.target.value.replace(",", "."))}
                inputMode="decimal"
                className="w-28 rounded-lg border border-line bg-void px-3 py-2 text-sm outline-none focus:border-glow/60"
              />
              <button
                type="button"
                disabled={savingPrice || !Number.isFinite(Number(price))}
                onClick={async () => {
                  setSavingPrice(true);
                  await saveSettings(
                    { subscription_price: Number(Number(price).toFixed(2)) },
                    `Preço atualizado para ${formatPrice(Number(price))}.`,
                  );
                  setSavingPrice(false);
                }}
                className="rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-2 text-xs font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
              >
                {savingPrice ? "…" : "Salvar"}
              </button>
            </div>
            {data && (
              <p className="mt-2 text-[10px] text-mist/70">
                Valor atual: {formatPrice(data.settings.subscription_price)}/mês
              </p>
            )}
          </div>

          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <BrainIcon className="h-4 w-4 text-cyan-300" />
                  <h2 className="text-sm font-semibold">Teste grátis de 1 dia</h2>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-mist">
                  {data?.settings.free_trial_enabled
                    ? "Ativo: novos cadastros ganham 24h de acesso."
                    : "Desativado: novos cadastros começam bloqueados até assinar."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={data?.settings.free_trial_enabled ?? false}
                disabled={savingTrial || !data}
                onClick={async () => {
                  if (!data) return;
                  setSavingTrial(true);
                  await saveSettings(
                    { free_trial_enabled: !data.settings.free_trial_enabled },
                    !data.settings.free_trial_enabled ? "Teste grátis ativado." : "Teste grátis desativado.",
                  );
                  setSavingTrial(false);
                }}
                className={`relative h-7 w-12 shrink-0 rounded-full border transition ${
                  data?.settings.free_trial_enabled
                    ? "border-emerald-500/40 bg-emerald-500/30"
                    : "border-line bg-panel-2"
                }`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-ink transition-all ${
                    data?.settings.free_trial_enabled ? "left-6" : "left-1"
                  }`}
                />
              </button>
            </div>
            {data && (
              <p className="mt-3 text-[10px] text-mist/70">{trialUsers} usuário(s) em teste agora.</p>
            )}
          </div>

          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <SparkIcon className="h-4 w-4 text-emerald-300" />
                  <h2 className="text-sm font-semibold">Permitir novos cadastros?</h2>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-mist">
                  {data?.settings.allow_signups
                    ? "Aberto: a tela de login mostra “Criar conta” e a conta entra direto, sem confirmação por e-mail."
                    : "Fechado: ninguém cria conta nova. Quem já tem conta entra normalmente."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={data?.settings.allow_signups ?? false}
                disabled={savingSignups || !data}
                onClick={async () => {
                  if (!data) return;
                  setSavingSignups(true);
                  await saveSettings(
                    { allow_signups: !data.settings.allow_signups },
                    !data.settings.allow_signups ? "Novos cadastros liberados." : "Novos cadastros fechados.",
                  );
                  setSavingSignups(false);
                }}
                className={`relative h-7 w-12 shrink-0 rounded-full border transition ${
                  data?.settings.allow_signups
                    ? "border-emerald-500/40 bg-emerald-500/30"
                    : "border-line bg-panel-2"
                }`}
              >
                <span
                  className={`absolute top-1 h-4 w-4 rounded-full bg-ink transition-all ${
                    data?.settings.allow_signups ? "left-6" : "left-1"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center gap-2">
              <BrainIcon className="h-4 w-4 text-amber-300" />
              <h2 className="text-sm font-semibold">Cota diária de mensagens</h2>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-mist">
              Vale para todos, inclusive assinantes e admins. <span className="text-ink">0 = sem limite</span>.
              Cada usuário pode ter a própria cota na lista abaixo.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <input
                value={dailyLimit}
                onChange={(event) => setDailyLimit(event.target.value.replace(/\D/g, "").slice(0, 5))}
                inputMode="numeric"
                aria-label="Cota diária padrão de mensagens"
                className="w-20 rounded-lg border border-line bg-void px-3 py-2 text-sm outline-none focus:border-glow/60"
              />
              <span className="text-[11px] text-mist">mensagens por dia</span>
              <button
                type="button"
                disabled={savingLimit}
                onClick={async () => {
                  setSavingLimit(true);
                  const limit = Math.max(0, Math.floor(Number(dailyLimit) || 0));
                  await saveSettings(
                    { daily_message_limit: limit },
                    limit > 0 ? `Cota padrão: ${limit} mensagens por dia.` : "Cota padrão removida (sem limite).",
                  );
                  setSavingLimit(false);
                }}
                className="rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-2 text-xs font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
              >
                {savingLimit ? "…" : "Salvar"}
              </button>
            </div>
            <p className="mt-2 text-[10px] text-mist/70">
              Hoje: {(data?.users.reduce((sum, user) => sum + user.messages_today, 0) ?? 0)} mensagem(ns)
              {data && data.settings.daily_message_limit > 0
                ? ` · padrão atual ${data.settings.daily_message_limit}/dia`
                : " · padrão atual sem limite"}
              {" "}· o contador zera à meia-noite (UTC).
            </p>

            {data?.quota_health && !data.quota_health.measured && (
              <div className="mt-3 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-[10.5px] leading-relaxed text-red-200">
                <p className="font-semibold">A cota não está sendo medida — o limite não vale.</p>
                <p className="mt-1 text-red-200/80">
                  A tabela <code className="text-red-100">message_usage</code> não respondeu, então o consumo fica
                  em 0 e ninguém é bloqueado. Rode o bloco de cota do <code className="text-red-100">supabase/schema.sql</code>{" "}
                  no SQL Editor do Supabase (tabela de consumo + função <code className="text-red-100">consume_message_quota</code>).
                </p>
                {data.quota_health.detail && (
                  <p className="mt-1 font-mono text-[9.5px] text-red-300/70">{data.quota_health.detail}</p>
                )}
              </div>
            )}

            {data?.quota_health?.measured && !data.quota_health.atomic && (
              <div className="mt-3 rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-[10.5px] leading-relaxed text-amber-200">
                A cota está contando, mas a função atômica <code>consume_message_quota</code> ainda não existe no
                banco: dois envios simultâneos podem passar do limite. Rode o bloco novo do{" "}
                <code>supabase/schema.sql</code>.
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SparkIcon className="h-4 w-4 text-cyan-300" />
              <h2 className="text-sm font-semibold">Logo do site</h2>
            </div>
            {data?.settings.logo_url && (
              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] text-cyan-300">personalizada</span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-mist">
            Cole o link de uma imagem (<code className="text-ink">https://…</code>) ou um caminho do próprio site
            (<code className="text-ink">/logo.jpg</code>). Vale para a landing, o login, o topo do mapa, o favicon,
            o ícone do app instalado e a imagem dos links compartilhados. Quadrada e com pelo menos 512px fica melhor.
          </p>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-void">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoBroken ? DEFAULT_LOGO_URL : logoPreview}
                alt="Prévia da logo"
                onError={() => setLogoBroken(true)}
                className="h-full w-full object-cover"
              />
            </div>
            <input
              value={logoUrl}
              onChange={(event) => {
                setLogoBroken(false);
                setLogoUrl(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveLogo(logoUrl);
              }}
              placeholder="https://exemplo.com/logo.png"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg border border-line bg-void px-3 py-2 font-mono text-[11px] outline-none focus:border-glow/60"
            />
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={savingLogo}
                onClick={() => void saveLogo(logoUrl)}
                className="rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-2 text-xs font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
              >
                {savingLogo ? "…" : "Salvar"}
              </button>
              <button
                type="button"
                disabled={savingLogo || !logoUrl.trim()}
                onClick={() => void saveLogo("")}
                className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs text-mist transition hover:text-ink disabled:opacity-40"
              >
                Padrão
              </button>
            </div>
          </div>

          <p className="mt-2 text-[10px] text-mist/70">
            {logoBroken ? "A imagem não carregou — confira se o link abre no navegador. " : ""}
            {data?.settings.logo_url ? `Logo atual: ${data.settings.logo_url}` : "Usando a logo padrão do site."}
          </p>
        </section>

        {resetTicket && (
          <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-amber-100">Senha temporária criada</h2>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-100/80">
                  Envie para <span className="font-medium">{resetTicket.email}</span> e peça para
                  entrar com ela.{" "}
                  {resetTicket.forceReset
                    ? "Ao entrar, o app mostra a tela “Criar nova senha” antes de abrir o mapa."
                    : "Para o app pedir a nova senha automaticamente, rode o SQL de supabase/schema.sql (coluna password_reset_required)."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTicket(null)}
                className="shrink-0 text-[11px] text-amber-100/70 transition hover:text-amber-100"
              >
                Fechar
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="select-all rounded-lg border border-amber-500/30 bg-void/70 px-3 py-2 font-mono text-sm text-ink">
                {resetTicket.password}
              </code>
              <button
                type="button"
                onClick={() => void copyText(resetTicket.password, "Senha copiada.")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/20 px-3 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-500/30"
              >
                <CopyIcon className="h-3.5 w-3.5" /> Copiar senha
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-amber-100/70">
              A senha temporária deixa de valer assim que a pessoa cria a nova. Se ela perder o
              prazo, gere outra.
            </p>
          </section>
        )}

        <section className="overflow-hidden rounded-xl border border-line">
          <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-3">
            <h2 className="text-sm font-semibold">Usuários</h2>
            <button
              type="button"
              onClick={() => void load()}
              className="text-[11px] text-mist transition hover:text-ink"
            >
              Atualizar
            </button>
          </div>

          {loading ? (
            <p className="bg-panel/40 px-4 py-8 text-center text-xs text-mist">Carregando…</p>
          ) : !data || data.users.length === 0 ? (
            <p className="bg-panel/40 px-4 py-8 text-center text-xs text-mist">Nenhum usuário ainda.</p>
          ) : (
            <div className="divide-y divide-line/70">
              {data.users.map((user) => {
                const trial = daysLeft(user.trial_ends_at);
                const busy = busyUser === user.id;
                const effectiveLimit = user.daily_message_limit ?? data.settings.daily_message_limit;
                return (
                  <div key={user.id} className="flex flex-col gap-3 bg-panel/30 px-4 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-xs font-medium">{user.email}</p>
                        <button
                          type="button"
                          onClick={() => void copyText(user.email, "E-mail copiado.")}
                          title="Copiar e-mail"
                          aria-label="Copiar e-mail"
                          className="rounded p-1 text-mist/60 transition hover:text-ink"
                        >
                          <CopyIcon className="h-3 w-3" />
                        </button>
                        {user.is_admin && (
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] text-cyan-300">admin</span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] ${
                            user.subscription_status === "active"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : user.effective_status === "trial"
                                ? "bg-violet-500/15 text-violet-200"
                                : user.subscription_status === "blocked"
                                  ? "bg-red-500/15 text-red-300"
                                  : "bg-amber-500/15 text-amber-200"
                          }`}
                        >
                          {statusLabel(user.effective_status)}
                        </span>
                        {user.password_reset_required && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] text-amber-200">
                            nova senha pendente
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[10px] text-mist/70">
                        {user.nodes} nó(s) ·{" "}
                        {user.trial_ends_at
                          ? trial && trial > 0
                            ? `teste termina em ${trial} dia(s)`
                            : "teste expirado"
                          : "sem teste"}
                        {user.mp_preapproval_id ? " · MP recorrente" : user.subscription_method === "one_time" ? ` · MP pagamento único até ${new Date(user.access_paid_until ?? "").toLocaleDateString("pt-BR")}` : ""}{" "}{lastSeen(user.last_sign_in_at)}
                        {" · "}
                        {effectiveLimit > 0
                          ? `${user.messages_today}/${effectiveLimit} msgs hoje`
                          : `${user.messages_today} msgs hoje`}
                      </p>
                      <QuotaControl
                        user={user}
                        defaultLimit={data.settings.daily_message_limit}
                        busy={busy}
                        onSave={(limit) =>
                          void userAction(
                            user.id,
                            { action: "set_message_limit", limit },
                            limit === null
                              ? `Cota de ${user.email} voltou ao padrão do site.`
                              : limit === 0
                                ? `${user.email} agora está sem limite diário.`
                                : `Cota de ${user.email}: ${limit} mensagens por dia.`,
                          )
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 7, 30].map((days) => (
                        <button
                          key={days}
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void userAction(
                              user.id,
                              { action: "grant_days", days },
                              `+${days} dia(s) concedido(s) para ${user.email}.`,
                            )
                          }
                          className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[10px] transition hover:border-violet-500/40 disabled:opacity-50"
                        >
                          +{days}d
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={busy || user.subscription_status === "active"}
                        onClick={() =>
                          void userAction(user.id, { action: "activate" }, `Assinatura de ${user.email} ativada.`)
                        }
                        className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[10px] text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-40"
                      >
                        Ativar
                      </button>
                      {user.subscription_status === "blocked" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void userAction(user.id, { action: "unblock" }, `Acesso de ${user.email} desbloqueado.`)
                          }
                          className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[10px] transition hover:border-cyan-500/40 disabled:opacity-50"
                        >
                          Desbloquear
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Bloquear o acesso de ${user.email}?`)) return;
                            void userAction(user.id, { action: "block" }, `Acesso de ${user.email} bloqueado.`);
                          }}
                          className="rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[10px] text-red-200 transition hover:bg-red-500/20 disabled:opacity-50"
                        >
                          Bloquear
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void resetPassword(user)}
                        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-40"
                      >
                        Resetar senha
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void sendResetLink(user)}
                        className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[10px] transition hover:border-cyan-500/40 disabled:opacity-50"
                      >
                        Link por e-mail
                      </button>
                      {user.password_reset_required && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void userAction(
                              user.id,
                              { action: "cancel_password_reset" },
                              `Reset de senha cancelado para ${user.email}.`,
                            )
                          }
                          className="rounded-md border border-line bg-panel-2 px-2 py-1.5 text-[10px] text-mist transition hover:text-ink disabled:opacity-50"
                        >
                          Cancelar reset
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy || user.email.toLowerCase() === adminEmail.toLowerCase()}
                        onClick={() => {
                          const makeAdmin = !user.is_admin;
                          if (
                            !window.confirm(
                              makeAdmin
                                ? `Dar acesso de administrador para ${user.email}?`
                                : `Remover o acesso de administrador de ${user.email}?`,
                            )
                          ) {
                            return;
                          }
                          void userAction(
                            user.id,
                            { action: "set_admin", isAdmin: makeAdmin },
                            makeAdmin ? `${user.email} agora é admin.` : `${user.email} não é mais admin.`,
                          );
                        }}
                        className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-1.5 text-[10px] text-violet-200 transition hover:bg-violet-500/20 disabled:opacity-40"
                      >
                        {user.is_admin ? "Remover admin" : "Tornar admin"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {notice && (
        <div className="fixed inset-x-4 bottom-6 z-50 mx-auto max-w-sm rounded-xl border border-line bg-panel/95 px-4 py-2.5 text-center text-[11px] text-mist shadow-xl backdrop-blur">
          {notice}
        </div>
      )}
    </main>
  );
}
