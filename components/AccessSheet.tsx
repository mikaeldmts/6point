"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatPrice } from "@/lib/format";
import { daysLeft, statusLabel } from "@/lib/access";
import type { AccessLinkInfo, AccessState, SubscriptionMethod } from "@/lib/types";
import { CloseIcon, CopyIcon, LinkIcon, LogoutIcon, SparkIcon } from "@/components/icons";
import NotificationSettings from "@/components/NotificationSettings";
import { Heart, Rainbow, Sparkle } from "@/components/Doodles";
import { setTheme, type Theme } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";

type Props = {
  userId: string;
  email: string;
  access: AccessState;
  price: number;
  onClose: () => void;
};

function storageKey(userId: string) {
  return `6point:access-link:${userId}`;
}

export default function AccessSheet({ userId, email, access, price, onClose }: Props) {
  const router = useRouter();
  const theme = useTheme();
  const [links, setLinks] = useState<AccessLinkInfo[]>([]);
  const [cachedUrl, setCachedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  /** Usuário clicou em "Assinar": mostra as duas formas de pagamento. */
  const [picking, setPicking] = useState(false);
  const [telegram, setTelegram] = useState<{
    linked: boolean;
    username: string | null;
    bot: string;
  } | null>(null);
  const [telegramCode, setTelegramCode] = useState<{
    code: string;
    command: string;
    deepLink: string;
  } | null>(null);

  const loadLinks = useCallback(async () => {
    const response = await fetch("/api/access-links", { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { links: AccessLinkInfo[] };
    setLinks(data.links ?? []);
  }, []);

  const loadTelegram = useCallback(async () => {
    const response = await fetch("/api/telegram/link", { cache: "no-store" });
    if (!response.ok) return;
    const data = (await response.json()) as { linked: boolean; username: string | null; bot: string };
    setTelegram(data);
  }, []);

  useEffect(() => {
    setCachedUrl(window.localStorage.getItem(storageKey(userId)));
    void loadLinks();
    void loadTelegram();
  }, [loadLinks, loadTelegram, userId]);

  function flash(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(null), 2600);
  }

  async function generateLink() {
    setBusy("generate");
    try {
      const response = await fetch("/api/access-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Link direto" }),
      });
      const data = (await response.json()) as { url?: string };
      if (response.ok && data.url) {
        window.localStorage.setItem(storageKey(userId), data.url);
        setCachedUrl(data.url);
        await loadLinks();
        flash("Novo link direto criado.");
      } else {
        flash("Não foi possível gerar o link.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    let url = cachedUrl;
    if (!url) {
      flash("Gere um novo link para copiar.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      flash("Link copiado!");
    } catch {
      window.prompt("Copie o link direto:", url);
    }
  }

  async function revokeAll() {
    setBusy("revoke");
    try {
      await fetch("/api/access-links", { method: "DELETE" });
      window.localStorage.removeItem(storageKey(userId));
      setCachedUrl(null);
      await loadLinks();
      flash("Todos os links ativos foram revogados.");
    } finally {
      setBusy(null);
    }
  }

  async function connectTelegram() {
    setBusy("telegram");
    try {
      const response = await fetch("/api/telegram/link", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as {
        code?: string;
        command?: string;
        deepLink?: string;
      };
      if (response.ok && data.code && data.command && data.deepLink) {
        setTelegramCode({ code: data.code, command: data.command, deepLink: data.deepLink });
      } else {
        flash("Não foi possível gerar o código do Telegram.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function disconnectTelegram() {
    setBusy("telegram-unlink");
    try {
      await fetch("/api/telegram/link", { method: "DELETE" });
      setTelegramCode(null);
      await loadTelegram();
      flash("Telegram desconectado.");
    } finally {
      setBusy(null);
    }
  }

  async function subscribe(method: SubscriptionMethod) {
    setCheckoutError(null);
    if (method === "one_time") {
      // Pix, boleto e cartão são pagos na própria página de checkout.
      router.push("/assinar");
      return;
    }
    setBusy(`checkout:${method}`);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const data = (await response.json().catch(() => ({}))) as { init_point?: string };
      if (!response.ok || !data.init_point) throw new Error("checkout_indisponivel");
      window.location.href = data.init_point;
    } catch {
      setCheckoutError("Checkout indisponível agora. Verifique as credenciais do Mercado Pago.");
      setBusy(null);
    }
  }

  async function logout() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const trialDays = daysLeft(access.trialEndsAt);
  const isActive = access.status === "active";
  const isTrial = access.status === "trial";
  const checkingOut = busy?.startsWith("checkout") ?? false;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="toon-card rise-in flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-panel sm:rounded-3xl">
        <div className="flex items-center justify-between border-b-2 border-line px-5 py-4">
          <h2 className="flex items-center gap-1.5 text-sm font-bold">
            Configurações
            <Sparkle className="h-3.5 w-3.5 text-accent-2" />
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-mist transition hover:bg-panel-2 hover:text-ink"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5">
          <section>
            <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Conta</p>
            <p className="mt-1.5 truncate text-sm">{email}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`rounded-full border px-2 py-0.5 ${
                  isActive
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : isTrial
                      ? "border-violet-500/30 bg-violet-500/10 text-violet-200"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                }`}
              >
                {statusLabel(access.status)}
              </span>
              {isTrial && trialDays !== null && (
                <span className="text-mist">
                  {trialDays > 0 ? `termina em ${trialDays} dia${trialDays > 1 ? "s" : ""}` : "expirado"}
                </span>
              )}
              {access.isAdmin && (
                <Link href="/admin" className="text-cyan-300 underline-offset-2 hover:underline">
                  Painel admin
                </Link>
              )}
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Aparência</p>
              <Rainbow className="h-5 w-8" />
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-mist">
              O mesmo cérebro, duas roupas. A escolha fica salva neste navegador.
            </p>

            <div className="mt-2 grid grid-cols-2 gap-2">
              {(
                [
                  {
                    id: "light" as Theme,
                    title: "Claro",
                    hint: "papel azul, contorno grosso e glitter",
                    emoji: "✨",
                    swatch: "bg-gradient-to-br from-[#f2f9ff] to-[#dff1ff]",
                  },
                  {
                    id: "dark" as Theme,
                    title: "Escuro",
                    hint: "fundo tinta, neon e estrelas",
                    emoji: "🌙",
                    swatch: "bg-gradient-to-br from-[#0a0a0a] to-[#1b1030]",
                  },
                ] as const
              ).map((option) => {
                const active = theme === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setTheme(option.id)}
                    aria-pressed={active}
                    className={`toon-btn flex flex-col items-start gap-1.5 rounded-2xl px-2.5 py-2 text-left ${
                      active ? "bg-surface-2" : "bg-panel-2/60"
                    }`}
                  >
                    <span
                      className={`relative flex h-9 w-full items-center justify-center overflow-hidden rounded-lg border-2 border-line ${option.swatch}`}
                    >
                      <span className="text-sm">{option.emoji}</span>
                      {active && (
                        <span className="absolute right-1 top-1 flex h-3 w-3 items-center justify-center rounded-full bg-accent-2 text-[8px] text-white">
                          ✓
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] font-bold text-ink">
                      {option.title}
                      {active && <Heart className="h-2.5 w-2.5 text-sky-400 heart-pop" />}
                    </span>
                    <span className="text-[9.5px] leading-snug text-mist">{option.hint}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-void/50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Assinatura</p>
                <p className="mt-1 text-sm font-medium">
                  {formatPrice(price)}
                  <span className="text-xs font-normal text-mist">/mês</span>
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-mist">
                  {isActive
                    ? "Sua assinatura está ativa. Obrigado por sustentar seu segundo cérebro."
                    : "Acesso ilimitado à memória neural e ao agente."}
                </p>
              </div>
              {isActive ? (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                  ativa
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutError(null);
                    setPicking((value) => !value);
                  }}
                  disabled={checkingOut}
                  aria-expanded={picking}
                  className="shrink-0 rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-2 text-xs font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
                >
                  {picking ? "Fechar" : "Assinar"}
                </button>
              )}
            </div>

            {picking && !isActive && (
              <div className="mt-3 space-y-2 border-t border-line pt-3">
                <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Escolha como pagar</p>

                <button
                  type="button"
                  onClick={() => void subscribe("recurring")}
                  disabled={checkingOut}
                  className="w-full rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-3 py-2 text-left text-[11px] font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
                >
                  {busy === "checkout:recurring" ? "abrindo checkout…" : "Assinatura recorrente — cartão de crédito"}
                </button>
                <p className="text-[10px] leading-relaxed text-mist/70">
                  Débito automático todo mês no Mercado Pago. A renovação não depende de você lembrar.
                </p>

                <button
                  type="button"
                  onClick={() => void subscribe("one_time")}
                  disabled={checkingOut}
                  className="w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-left text-[11px] font-semibold text-ink transition hover:border-cyan-500/40 disabled:opacity-60"
                >
                  Pagamento único — Pix, boleto ou cartão
                </button>
                <p className="text-[10px] leading-relaxed text-mist/70">
                  Vale 30 dias, pago na página segura do 6point. Você escolhe o meio e volta direto para o app.
                </p>
              </div>
            )}

            {checkoutError && <p className="mt-2 text-[11px] text-red-300">{checkoutError}</p>}
            {isActive && (
              <p className="mt-2 flex items-center gap-1.5 text-[10px] text-mist/70">
                <SparkIcon className="h-3 w-3" /> Gerenciada pelo Mercado Pago
              </p>
            )}
          </section>

          <section>
            <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Telegram</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-mist">
              Converse com o mesmo agente pelo Telegram. O que você contar lá entra na sua memória neural aqui —
              igual ao chat do app.
            </p>

            {telegram?.linked ? (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2">
                <span className="text-[11px] text-emerald-200">
                  Conectado{telegram.username ? ` como @${telegram.username}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => void disconnectTelegram()}
                  disabled={busy === "telegram-unlink"}
                  className="rounded-lg border border-line bg-panel-2 px-2 py-1 text-[10px] text-red-300/90 transition hover:border-red-500/40 disabled:opacity-50"
                >
                  {busy === "telegram-unlink" ? "…" : "Desconectar"}
                </button>
              </div>
            ) : telegramCode ? (
              <div className="mt-2 space-y-2 rounded-lg border border-line bg-void/60 px-2.5 py-2">
                <p className="text-[11px] text-mist">
                  Abra o bot, envie <span className="text-ink">/start</span> e depois:
                </p>
                <p className="select-all rounded-md border border-line bg-panel-2 px-2 py-1.5 font-mono text-[11px] text-cyan-200">
                  {telegramCode.command}
                </p>
                <a
                  href={telegramCode.deepLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-[11px] text-cyan-300 underline-offset-2 hover:underline"
                >
                  ou toque aqui para abrir o bot já com o código
                </a>
                <p className="text-[10px] text-mist/60">O código vale por 15 minutos e só pode ser usado uma vez.</p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void connectTelegram()}
                disabled={busy === "telegram"}
                className="mt-2 w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-[11px] font-medium transition hover:border-cyan-500/40 disabled:opacity-50"
              >
                {busy === "telegram" ? "Gerando…" : "Conectar Telegram"}
              </button>
            )}

            <p className="mt-2 text-[10px] text-mist/60">
              Bot:{" "}
              <a
                href={`https://t.me/${telegram?.bot ?? "remember6point_bot"}`}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-300 underline-offset-2 hover:underline"
              >
                t.me/{telegram?.bot ?? "remember6point_bot"}
              </a>
            </p>
          </section>

          <NotificationSettings />

          <section>
            <div className="flex items-center gap-2">
              <LinkIcon className="h-3.5 w-3.5 text-cyan-300" />
              <p className="text-[10px] font-medium tracking-widest text-mist uppercase">Link direto</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-mist">
              Entre em qualquer aparelho sem digitar senha. O link abre a sessão do dono e pode ser revogado a
              qualquer momento.
            </p>

            {cachedUrl ? (
              <p className="mt-2 truncate rounded-lg border border-line bg-void/60 px-2.5 py-2 font-mono text-[10px] text-mist">
                {cachedUrl}
              </p>
            ) : (
              <p className="mt-2 rounded-lg border border-dashed border-line px-2.5 py-2 text-[10px] text-mist/70">
                Nenhum link neste navegador. Por segurança o link é mostrado só na criação.
              </p>
            )}

            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => void copyLink()}
                className="flex items-center justify-center gap-1 rounded-lg border border-line bg-panel-2 px-2 py-2 text-[11px] font-medium transition hover:border-cyan-500/40"
              >
                <CopyIcon className="h-3.5 w-3.5" /> Copiar
              </button>
              <button
                type="button"
                onClick={() => void generateLink()}
                disabled={busy === "generate"}
                className="rounded-lg border border-line bg-panel-2 px-2 py-2 text-[11px] font-medium transition hover:border-violet-500/40 disabled:opacity-50"
              >
                {busy === "generate" ? "Gerando…" : "Novo link"}
              </button>
              <button
                type="button"
                onClick={() => void revokeAll()}
                disabled={busy === "revoke" || links.length === 0}
                className="rounded-lg border border-line bg-panel-2 px-2 py-2 text-[11px] font-medium text-red-300/90 transition hover:border-red-500/40 disabled:opacity-40"
              >
                {busy === "revoke" ? "…" : "Revogar"}
              </button>
            </div>

            {links.length > 0 && (
              <ul className="mt-2 space-y-1">
                {links.map((link) => (
                  <li key={link.id} className="flex items-center justify-between text-[10px] text-mist/70">
                    <span>{link.label ?? "Link direto"}</span>
                    <span>
                      {link.last_used_at
                        ? `usado ${new Date(link.last_used_at).toLocaleDateString("pt-BR")}`
                        : "nunca usado"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-line px-3 py-2.5 text-xs font-medium text-mist transition hover:border-red-500/40 hover:text-red-300"
          >
            <LogoutIcon className="h-4 w-4" /> Sair da conta
          </button>
        </div>

        {notice && (
          <div className="border-t border-line bg-panel-2 px-5 py-2 text-center text-[11px] text-cyan-200">
            {notice}
          </div>
        )}
      </div>
    </div>
  );
}
