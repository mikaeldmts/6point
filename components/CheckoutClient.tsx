"use client";

import Link from "next/link";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatPrice } from "@/lib/format";
import { ArrowLeftIcon, CheckIcon, CopyIcon, SparkIcon } from "@/components/icons";
import { Heart, Rainbow, Sparkle } from "@/components/Doodles";

type Method = "pix" | "card" | "boleto";

type PaymentResult = {
  payment_id: string;
  status: string;
  status_detail: string | null;
  method: string;
  qr_code: string | null;
  qr_code_base64: string | null;
  ticket_url: string | null;
  boleto_url: string | null;
  barcode: string | null;
  three_ds: { external_resource_url?: string | null; creq?: string | null } | null;
};

type MercadoPagoInstance = {
  getPaymentMethods: (params: { bin: string }) => Promise<{
    results?: Array<{ id: string; issuers?: Array<{ id: string | number }> }>;
  }>;
  createCardToken: (params: Record<string, string>) => Promise<{ id?: string }>;
};

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, options?: { locale?: string }) => MercadoPagoInstance;
  }
}

const inputClass =
  "w-full rounded-xl border-2 border-line bg-void/50 px-3 py-2.5 text-sm text-ink outline-none transition placeholder:text-mist/40 focus:border-accent-2/70";

const finalStatuses = ["approved", "rejected", "cancelled", "refunded", "charged_back"];

const rejectionLabels: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "O número do cartão foi recusado. Confira e tente novamente.",
  cc_rejected_bad_filled_date: "A data de validade foi recusada. Confira e tente novamente.",
  cc_rejected_bad_filled_other: "Confira os dados do cartão e tente novamente.",
  cc_rejected_bad_filled_security_code: "O código de segurança foi recusado. Confira e tente novamente.",
  cc_rejected_insufficient_amount: "O cartão não tem limite suficiente para este pagamento.",
  cc_rejected_card_disabled: "O cartão está desabilitado para compras online.",
  cc_rejected_high_risk: "O pagamento foi recusado por segurança. Tente outro cartão ou use Pix.",
  cc_rejected_call_for_authorize: "O emissor precisa autorizar o pagamento. Ligue para o banco e tente de novo.",
  cc_rejected_duplicated_payment: "Este pagamento já foi registrado.",
};

function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

function formatCardNumber(value: string) {
  return onlyDigits(value)
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ")
    .trim();
}

function formatExpiry(value: string) {
  const digits = onlyDigits(value).slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function formatCep(value: string) {
  const digits = onlyDigits(value).slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

function PixIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} aria-hidden>
      <path d="M12 3.2 20.8 12 12 20.8 3.2 12 12 3.2Z" strokeLinejoin="round" />
      <path d="M8.6 12h6.8" strokeLinecap="round" />
    </svg>
  );
}

function CardIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} aria-hidden>
      <rect x="2.8" y="5.5" width="18.4" height="13" rx="2.6" />
      <path d="M2.8 9.6h18.4" />
      <path d="M6.4 14.6h4" strokeLinecap="round" />
    </svg>
  );
}

function BoletoIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} aria-hidden>
      <path d="M4.2 5.5v13M7.2 5.5v13M11 5.5v13M15.2 5.5v13M18 5.5v13M20 5.5v13" strokeLinecap="round" />
    </svg>
  );
}

function ShieldIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} aria-hidden>
      <path d="M12 3.2 19.2 6v5.6c0 4.2-2.9 7.4-7.2 9.2-4.3-1.8-7.2-5-7.2-9.2V6L12 3.2Z" strokeLinejoin="round" />
      <path d="m8.9 12 2.1 2.1 4.1-4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[10px] font-medium tracking-[0.16em] text-mist uppercase">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10px] text-mist/60">{hint}</span>}
    </label>
  );
}

function MethodTab({
  active,
  onClick,
  title,
  hint,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  hint: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex flex-col items-center gap-1 rounded-xl border-2 px-2 py-2.5 transition ${
        active
          ? "border-accent-2/60 bg-accent-2/10 text-ink shadow-[2px_3px_0_0_var(--toon-shadow)]"
          : "border-line bg-panel-2/40 text-mist hover:border-line-bright hover:text-ink"
      }`}
    >
      <span className={active ? "text-accent-2" : ""}>{icon}</span>
      <span className="text-[11px] font-semibold">{title}</span>
      <span className="text-[9px] tracking-wide text-mist/70 uppercase">{hint}</span>
    </button>
  );
}

function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function WaitingNote({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-panel-2/40 px-3 py-2.5 text-[11px] text-mist">
      <span className="h-1.5 w-1.5 rounded-full bg-accent-2 dot-pulse" />
      {label}
    </div>
  );
}

export default function CheckoutClient({
  email,
  price,
  logoUrl,
  active,
}: {
  email: string;
  price: number;
  logoUrl: string;
  active: boolean;
}) {
  const publicKey =
    process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY || process.env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY2 || "";
  const cardEnabled = Boolean(publicKey);

  const [method, setMethod] = useState<Method>("pix");
  const [loading, setLoading] = useState(false);
  const [recurringLoading, setRecurringLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [challenge, setChallenge] = useState<{ external_resource_url: string; creq: string } | null>(null);

  const [docType, setDocType] = useState<"CPF" | "CNPJ">("CPF");
  const [docNumber, setDocNumber] = useState("");

  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCvv, setCardCvv] = useState("");

  const [boleto, setBoleto] = useState({
    firstName: "",
    lastName: "",
    zipCode: "",
    streetName: "",
    streetNumber: "",
    neighborhood: "",
    city: "",
    federalUnit: "",
  });

  const challengeFrame = useRef<HTMLIFrameElement>(null);
  const pollStartedAt = useRef(0);

  useEffect(() => {
    if (!publicKey) {
      console.warn("[checkout] NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY ausente: cartão desabilitado.");
      return;
    }
    if (window.MercadoPago) setSdkReady(true);
  }, [publicKey]);

  const refreshStatus = useCallback(async () => {
    if (!result) return;
    try {
      const response = await fetch(`/api/billing/payment/${result.payment_id}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { status?: string; status_detail?: string | null };
      if (data.status) {
        setLiveStatus(data.status);
        setStatusDetail(data.status_detail ?? null);
        if (data.status === "approved") setChallenge(null);
      }
    } catch {
      // rede oscilou: o próximo intervalo tenta de novo
    }
  }, [result]);

  useEffect(() => {
    if (!result) return;
    if (liveStatus && finalStatuses.includes(liveStatus)) return;
    pollStartedAt.current = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - pollStartedAt.current > 20 * 60 * 1000) {
        clearInterval(timer);
        return;
      }
      void refreshStatus();
    }, 4000);
    return () => clearInterval(timer);
  }, [liveStatus, refreshStatus, result]);

  // 3DS: monta o formulário com o `creq` dentro do iframe e envia para o banco.
  useEffect(() => {
    if (!challenge) return;
    const frame = challengeFrame.current;
    const doc = frame?.contentWindow?.document;
    if (!doc) return;

    doc.open();
    doc.write(
      "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'></head><body style='margin:0'></body></html>",
    );
    doc.close();

    const form = doc.createElement("form");
    form.method = "post";
    form.action = challenge.external_resource_url;
    const input = doc.createElement("input");
    input.type = "hidden";
    input.name = "creq";
    input.value = challenge.creq;
    form.appendChild(input);
    doc.body.appendChild(form);
    form.submit();
  }, [challenge]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const data = event.data as unknown;
      const complete =
        data === "COMPLETE" ||
        (typeof data === "object" &&
          data !== null &&
          ((data as { status?: string }).status === "COMPLETE" ||
            (data as { type?: string }).type === "COMPLETE"));
      if (complete) {
        setChallenge(null);
        void refreshStatus();
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [refreshStatus]);

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    } catch {
      window.prompt("Copie o código:", value);
    }
  }

  function validateDocument() {
    const digits = onlyDigits(docNumber);
    if (docType === "CPF" && digits.length !== 11) throw new Error("Digite um CPF válido (11 dígitos).");
    if (docType === "CNPJ" && digits.length !== 14) throw new Error("Digite um CNPJ válido (14 dígitos).");
    return digits;
  }

  async function buildPayload(): Promise<Record<string, unknown>> {
    if (method === "pix") {
      validateDocument();
      return { method: "pix", docType, docNumber: onlyDigits(docNumber) };
    }

    if (method === "boleto") {
      validateDocument();
      if (!boleto.firstName.trim() || !boleto.lastName.trim()) throw new Error("Informe nome e sobrenome.");
      if (onlyDigits(boleto.zipCode).length !== 8) throw new Error("Digite um CEP válido (8 dígitos).");
      if (!boleto.streetName.trim() || !boleto.streetNumber.trim()) throw new Error("Informe rua e número.");
      if (!boleto.neighborhood.trim()) throw new Error("Informe o bairro.");
      if (!boleto.city.trim()) throw new Error("Informe a cidade.");
      if (boleto.federalUnit.trim().length !== 2) throw new Error("Informe o estado (UF).");

      return {
        method: "boleto",
        docType,
        docNumber: onlyDigits(docNumber),
        ...boleto,
        zipCode: onlyDigits(boleto.zipCode),
        federalUnit: boleto.federalUnit.trim().toUpperCase(),
      };
    }

    if (!cardEnabled) throw new Error("Pagamento com cartão indisponível no momento. Use Pix ou boleto.");
    if (!sdkReady) throw new Error("O formulário de cartão ainda está carregando. Tente novamente em instantes.");

    validateDocument();

    const number = onlyDigits(cardNumber);
    if (number.length < 13 || number.length > 19) throw new Error("Número do cartão inválido.");

    const expiry = onlyDigits(cardExpiry);
    const month = Number(expiry.slice(0, 2));
    const year = Number(expiry.slice(2, 4));
    if (expiry.length !== 4 || month < 1 || month > 12) throw new Error("Validade inválida. Use MM/AA.");
    const now = new Date();
    if (2000 + year < now.getFullYear() || (2000 + year === now.getFullYear() && month < now.getMonth() + 1)) {
      throw new Error("Este cartão está vencido.");
    }
    if (!/^\d{3,4}$/.test(cardCvv)) throw new Error("Código de segurança inválido.");
    if (cardName.trim().length < 3) throw new Error("Digite o nome como está impresso no cartão.");

    const MercadoPagoCtor = window.MercadoPago;
    if (!MercadoPagoCtor) throw new Error("Formulário de cartão indisponível. Recarregue a página.");

    const mp = new MercadoPagoCtor(publicKey, { locale: "pt-BR" });

    let paymentMethodId = "";
    let issuerId: string | number | undefined;
    try {
      const methods = await mp.getPaymentMethods({ bin: number.slice(0, 6) });
      const option = methods.results?.[0];
      if (!option) throw new Error("unknown_card");
      paymentMethodId = option.id;
      issuerId = option.issuers?.[0]?.id;
    } catch {
      throw new Error("Bandeira do cartão não reconhecida. Confira o número.");
    }

    let token: string | undefined;
    try {
      const created = await mp.createCardToken({
        cardNumber: number,
        cardholderName: cardName.trim(),
        cardExpirationMonth: String(month).padStart(2, "0"),
        cardExpirationYear: String(2000 + year),
        securityCode: cardCvv,
        identificationType: docType,
        identificationNumber: onlyDigits(docNumber),
      });
      token = created.id;
    } catch {
      throw new Error("Confira os dados do cartão e tente novamente.");
    }
    if (!token) throw new Error("Não foi possível validar o cartão.");

    return {
      method: "card",
      token,
      paymentMethodId,
      issuerId,
      installments: 1,
      docType,
      docNumber: onlyDigits(docNumber),
    };
  }

  async function pay() {
    setError(null);
    setLoading(true);
    try {
      const body = await buildPayload();
      const response = await fetch("/api/billing/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as PaymentResult & { error?: string };
      if (!response.ok) {
        throw new Error(
          data.error === "invalid_payload"
            ? "Confira os dados informados e tente novamente."
            : "Não foi possível processar o pagamento agora. Tente novamente.",
        );
      }

      setResult(data);
      setLiveStatus(data.status);
      setStatusDetail(data.status_detail);
      if (
        data.status_detail === "pending_challenge" &&
        data.three_ds?.external_resource_url &&
        data.three_ds.creq
      ) {
        setChallenge({ external_resource_url: data.three_ds.external_resource_url, creq: data.three_ds.creq });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao pagar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function startRecurring() {
    setError(null);
    setRecurringLoading(true);
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "recurring" }),
      });
      const data = (await response.json().catch(() => ({}))) as { init_point?: string; redirect?: string };
      if (data.redirect) {
        window.location.href = data.redirect;
        return;
      }
      if (!response.ok || !data.init_point) throw new Error("checkout_indisponivel");
      window.location.href = data.init_point;
    } catch {
      setError("Não foi possível abrir a assinatura automática agora.");
      setRecurringLoading(false);
    }
  }

  function reset() {
    setResult(null);
    setLiveStatus(null);
    setStatusDetail(null);
    setError(null);
    setChallenge(null);
    setCopied(null);
  }

  function retryWithPix() {
    reset();
    setMethod("pix");
  }

  const success = Boolean(result) && liveStatus === "approved";
  const failed =
    Boolean(result) && Boolean(liveStatus) && finalStatuses.includes(liveStatus!) && liveStatus !== "approved";
  const waiting = Boolean(result) && !success && !failed;
  const qrBase64 = result?.qr_code_base64;
  const qrSrc = qrBase64
    ? qrBase64.startsWith("data:")
      ? qrBase64
      : `data:image/png;base64,${qrBase64}`
    : null;

  return (
    <main className="relative min-h-[100dvh] overflow-hidden bg-void text-ink">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(75%_45%_at_50%_-8%,rgba(139,92,246,0.16),transparent_70%)]"
      />

      <div className="relative mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={logoUrl}
              alt="6point"
              className="h-10 w-10 shrink-0 rounded-xl border-2 border-line object-cover"
            />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
                6point
                <Sparkle className="h-3 w-3 text-accent-2" />
              </p>
              <p className="flex items-center gap-1.5 text-[10.5px] text-mist">
                <ShieldIcon className="h-3 w-3 text-emerald-400" />
                Pagamento seguro
              </p>
            </div>
          </div>

          <Link
            href="/app"
            className="flex items-center gap-1.5 rounded-xl border-2 border-line bg-panel px-3 py-2 text-[11px] font-medium text-mist transition hover:border-line-bright hover:text-ink"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            Voltar
          </Link>
        </header>

        <div className="grid flex-1 items-start gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <aside className="flex flex-col gap-3">
            <section className="toon-card relative overflow-hidden bg-panel/80 p-5">
              <Rainbow className="absolute -right-2 -top-2 h-16 w-24 opacity-70" />
              <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-surface-2 px-2.5 py-1 text-[9.5px] font-bold tracking-[0.18em] text-ink uppercase">
                <SparkIcon className="h-3 w-3 text-accent-2" />
                6point pro
              </span>

              <p className="mt-3 flex items-baseline gap-1.5">
                <span className="text-3xl font-bold tracking-tight">{formatPrice(price)}</span>
                <span className="text-xs text-mist">/ 30 dias</span>
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-mist">
                Pagamento único. Ao terminar o período, você decide se renova — nada é cobrado sem você pedir.
              </p>

              <ul className="mt-4 space-y-2 border-t border-line pt-4 text-[11.5px] text-ink-soft">
                {[
                  "Memória neural ilimitada",
                  "Agente com múltiplas IAs",
                  "Mapa de conexões em tempo real",
                  "Chat no app e no Telegram",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    {item}
                  </li>
                ))}
              </ul>

              {active && (
                <p className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[10.5px] leading-relaxed text-emerald-300">
                  Sua assinatura já está ativa. Este pagamento adiciona mais 30 dias ao período atual.
                </p>
              )}

              <div className="mt-4 border-t border-line pt-3">
                <p className="text-[11px] font-medium text-ink">Prefere não lembrar de renovar?</p>
                <button
                  type="button"
                  onClick={() => void startRecurring()}
                  disabled={recurringLoading || loading}
                  className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-300 underline-offset-4 transition hover:underline disabled:opacity-50"
                >
                  {recurringLoading ? "Abrindo…" : "Assinatura automática no cartão"}
                  <span aria-hidden>→</span>
                </button>
                <p className="mt-1 text-[10px] leading-relaxed text-mist/70">
                  Débito mensal pelo Mercado Pago. Você cancela quando quiser.
                </p>
              </div>
            </section>

            <section className="rounded-2xl border-2 border-line bg-void/40 p-4">
              <p className="flex items-center gap-2 text-[10px] font-medium tracking-[0.16em] text-mist uppercase">
                <ShieldIcon className="h-3.5 w-3.5 text-emerald-400" />
                ambiente protegido
              </p>
              <ul className="mt-2 space-y-1.5 text-[10.5px] leading-relaxed text-mist">
                <li>Pagamento processado diretamente pelo Mercado Pago.</li>
                <li>Dados do cartão são criptografados e tokenizados — não passam pelos nossos servidores.</li>
                <li>Você recebe o comprovante no e-mail {email}.</li>
              </ul>
            </section>
          </aside>

          <section className="toon-card rise-in relative overflow-hidden bg-panel/85 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h1 className="flex items-center gap-1.5 text-sm font-bold">
                {success ? "Pagamento aprovado" : waiting ? "Finalize seu pagamento" : "Escolha como pagar"}
                <Heart className="h-3 w-3 text-accent-2 heart-pop" />
              </h1>
              <span className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[9px] tracking-wide text-mist/70">
                mercado pago
              </span>
            </div>

            {!result && (
              <div role="tablist" aria-label="Formas de pagamento" className="mt-3 grid grid-cols-3 gap-1.5">
                <MethodTab
                  active={method === "pix"}
                  onClick={() => setMethod("pix")}
                  title="Pix"
                  hint="na hora"
                  icon={<PixIcon className="h-4 w-4" />}
                />
                <MethodTab
                  active={method === "card"}
                  onClick={() => setMethod("card")}
                  title="Cartão"
                  hint="à vista"
                  icon={<CardIcon className="h-4 w-4" />}
                />
                <MethodTab
                  active={method === "boleto"}
                  onClick={() => setMethod("boleto")}
                  title="Boleto"
                  hint="1–2 dias"
                  icon={<BoletoIcon className="h-4 w-4" />}
                />
              </div>
            )}

            {success ? (
              <div className="rise-in mt-6 flex flex-col items-center gap-3 py-6 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-500/40 bg-emerald-500/15">
                  <CheckIcon className="h-7 w-7 text-emerald-400" />
                </span>
                <div>
                  <p className="text-base font-bold">Acesso liberado por 30 dias</p>
                  <p className="mx-auto mt-1 max-w-xs text-[11.5px] leading-relaxed text-mist">
                    Recebemos a confirmação do Mercado Pago. Sua memória, seus nós e suas conexões continuam
                    exatamente onde estavam.
                  </p>
                </div>
                <p className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-[9.5px] text-mist/70">
                  pagamento #{result?.payment_id}
                </p>
                <Link
                  href="/app"
                  className="toon-btn mt-1 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-5 py-2.5 text-xs font-semibold text-void"
                >
                  Entrar no app
                  <span aria-hidden>→</span>
                </Link>
                <button
                  type="button"
                  onClick={reset}
                  className="text-[10.5px] text-mist underline-offset-4 transition hover:text-ink hover:underline"
                >
                  Fazer outro pagamento
                </button>
              </div>
            ) : waiting && result ? (
              <div className="mt-4 space-y-3">
                {result.method === "pix" && qrSrc ? (
                  <>
                    <p className="text-[11.5px] leading-relaxed text-mist">
                      Abra o app do seu banco e escaneie o código. A confirmação chega sozinha nesta página.
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrSrc}
                      alt="QR Code para pagamento Pix"
                      className="mx-auto h-52 w-52 rounded-2xl border-2 border-line bg-white p-2"
                    />
                  </>
                ) : result.method === "pix" ? (
                  <p className="text-[11.5px] leading-relaxed text-mist">
                    Abra o app do seu banco e use o código Pix copia e cola abaixo.
                  </p>
                ) : result.method === "boleto" ? (
                  <>
                    <p className="text-[11.5px] leading-relaxed text-mist">
                      Seu boleto está pronto. Pague em qualquer banco, app ou lotérica. A liberação acontece
                      depois que o banco confirma (normalmente em 1–2 dias úteis).
                    </p>
                    {result.boleto_url ? (
                      <a
                        href={result.boleto_url}
                        target="_blank"
                        rel="noreferrer"
                        className="toon-btn flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-2.5 text-xs font-semibold text-void"
                      >
                        Abrir boleto
                        <span aria-hidden>↗</span>
                      </a>
                    ) : (
                      <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200">
                        Boleto gerado. Guarde o número do pagamento #{result.payment_id} para consultar.
                      </p>
                    )}
                  </>
                ) : statusDetail === "pending_challenge" ? (
                  <p className="text-[11.5px] leading-relaxed text-mist">
                    Seu banco pediu uma confirmação extra. Complete a verificação na janela abaixo para concluir
                    o pagamento.
                  </p>
                ) : (
                  <p className="text-[11.5px] leading-relaxed text-mist">
                    O emissor do cartão está analisando o pagamento. Assim que aprovar, seu acesso é liberado
                    automaticamente e você pode continuar daqui.
                  </p>
                )}

                {result.method === "pix" && result.qr_code && (
                  <div>
                    <p className="mb-1 text-[10px] font-medium tracking-[0.16em] text-mist uppercase">
                      Pix copia e cola
                    </p>
                    <div className="flex gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded-xl border-2 border-line bg-void/60 px-3 py-2 font-mono text-[10.5px] text-mist">
                        {result.qr_code}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy(result.qr_code!, "pix")}
                        className="flex shrink-0 items-center gap-1 rounded-xl border-2 border-line bg-panel-2 px-3 py-2 text-[10.5px] font-medium text-ink transition hover:border-cyan-500/40"
                      >
                        {copied === "pix" ? (
                          <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <CopyIcon className="h-3.5 w-3.5" />
                        )}
                        {copied === "pix" ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </div>
                )}

                {result.method === "boleto" && result.barcode && (
                  <div>
                    <p className="mb-1 text-[10px] font-medium tracking-[0.16em] text-mist uppercase">
                      Código de barras
                    </p>
                    <div className="flex gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded-xl border-2 border-line bg-void/60 px-3 py-2 font-mono text-[10.5px] text-mist">
                        {result.barcode}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy(result.barcode!, "barcode")}
                        className="flex shrink-0 items-center gap-1 rounded-xl border-2 border-line bg-panel-2 px-3 py-2 text-[10.5px] font-medium text-ink transition hover:border-cyan-500/40"
                      >
                        {copied === "barcode" ? (
                          <CheckIcon className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <CopyIcon className="h-3.5 w-3.5" />
                        )}
                        {copied === "barcode" ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </div>
                )}

                {result.method === "pix" && result.ticket_url && (
                  <a
                    href={result.ticket_url}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-center text-[10.5px] text-cyan-300 underline-offset-4 hover:underline"
                  >
                    Abrir instruções de pagamento no Mercado Pago
                  </a>
                )}

                <WaitingNote
                  label={
                    result.method === "boleto"
                      ? "Aguardando confirmação do banco…"
                      : result.method === "card"
                        ? "Aguardando o cartão…"
                        : "Aguardando o Pix…"
                  }
                />

                <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                  <p className="font-mono text-[9.5px] text-mist/60">pagamento #{result.payment_id}</p>
                  <button
                    type="button"
                    onClick={reset}
                    className="text-[10.5px] text-mist underline-offset-4 transition hover:text-ink hover:underline"
                  >
                    Pagar de outra forma
                  </button>
                </div>
              </div>
            ) : failed && result ? (
              <div className="rise-in mt-6 flex flex-col items-center gap-3 py-6 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-red-500/40 bg-red-500/10 text-lg font-bold text-red-400">
                  !
                </span>
                <div>
                  <p className="text-sm font-bold">Pagamento não aprovado</p>
                  <p className="mx-auto mt-1 max-w-xs text-[11.5px] leading-relaxed text-mist">
                    {rejectionLabels[statusDetail ?? ""] ??
                      "O Mercado Pago não conseguiu concluir este pagamento. Você pode tentar de novo ou usar outro meio."}
                  </p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={reset}
                    className="toon-btn flex-1 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-2.5 text-xs font-semibold text-void"
                  >
                    Tentar de novo
                  </button>
                  <button
                    type="button"
                    onClick={retryWithPix}
                    className="flex-1 rounded-xl border-2 border-line bg-panel-2 px-4 py-2.5 text-xs font-semibold text-ink transition hover:border-cyan-500/40"
                  >
                    Pagar com Pix
                  </button>
                </div>
              </div>
            ) : method === "pix" ? (
              <div className="mt-4 space-y-3">
                <p className="rounded-xl border border-line bg-panel-2/40 px-3 py-2 text-[10.5px] leading-relaxed text-mist">
                  O QR Code é gerado na hora e o acesso é liberado em segundos após a confirmação.
                </p>
                <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
                  <Field label="CPF ou CNPJ">
                    <input
                      value={docNumber}
                      onChange={(event) => setDocNumber(event.target.value)}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={docType === "CPF" ? "000.000.000-00" : "00.000.000/0000-00"}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Tipo">
                    <select
                      value={docType}
                      onChange={(event) => setDocType(event.target.value as "CPF" | "CNPJ")}
                      className={inputClass}
                    >
                      <option value="CPF">CPF</option>
                      <option value="CNPJ">CNPJ</option>
                    </select>
                  </Field>
                </div>
                <p className="text-[10px] text-mist/60">Usado pelo Mercado Pago para identificar o pagador.</p>
              </div>
            ) : method === "card" ? (
              <div className="mt-4 space-y-3">
                {!cardEnabled ? (
                  <div className="rounded-xl border-2 border-amber-500/30 bg-amber-500/5 px-3 py-3 text-[11px] leading-relaxed text-amber-200">
                    Pagamento com cartão indisponível no momento. Use Pix (aprovação imediata) ou boleto.
                  </div>
                ) : (
                  <>
                    <Field label="Nome no cartão">
                      <input
                        value={cardName}
                        onChange={(event) => setCardName(event.target.value)}
                        autoComplete="cc-name"
                        placeholder="Como está impresso no cartão"
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Número do cartão">
                      <div className="relative">
                        <input
                          value={cardNumber}
                          onChange={(event) => setCardNumber(formatCardNumber(event.target.value))}
                          inputMode="numeric"
                          autoComplete="cc-number"
                          placeholder="0000 0000 0000 0000"
                          className={`${inputClass} pr-10`}
                        />
                        <CardIcon className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/50" />
                      </div>
                    </Field>

                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Validade">
                        <input
                          value={cardExpiry}
                          onChange={(event) => setCardExpiry(formatExpiry(event.target.value))}
                          inputMode="numeric"
                          autoComplete="cc-exp"
                          placeholder="MM/AA"
                          className={inputClass}
                        />
                      </Field>
                      <Field label="CVV">
                        <input
                          value={cardCvv}
                          onChange={(event) => setCardCvv(onlyDigits(event.target.value).slice(0, 4))}
                          inputMode="numeric"
                          autoComplete="cc-csc"
                          placeholder="123"
                          className={inputClass}
                        />
                      </Field>
                    </div>

                    <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
                      <Field label="CPF ou CNPJ do titular">
                        <input
                          value={docNumber}
                          onChange={(event) => setDocNumber(event.target.value)}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder={docType === "CPF" ? "000.000.000-00" : "00.000.000/0000-00"}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Tipo">
                        <select
                          value={docType}
                          onChange={(event) => setDocType(event.target.value as "CPF" | "CNPJ")}
                          className={inputClass}
                        >
                          <option value="CPF">CPF</option>
                          <option value="CNPJ">CNPJ</option>
                        </select>
                      </Field>
                    </div>

                    <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-mist/60">
                      <ShieldIcon className="mt-px h-3 w-3 shrink-0 text-emerald-400" />
                      Os dados do cartão são criptografados pelo Mercado Pago e não são armazenados pelo 6point.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="rounded-xl border border-line bg-panel-2/40 px-3 py-2 text-[10.5px] leading-relaxed text-mist">
                  O boleto vence em 3 dias úteis. A liberação acontece após a confirmação do banco.
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <Field label="Nome">
                    <input
                      value={boleto.firstName}
                      onChange={(event) => setBoleto((current) => ({ ...current, firstName: event.target.value }))}
                      autoComplete="given-name"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Sobrenome">
                    <input
                      value={boleto.lastName}
                      onChange={(event) => setBoleto((current) => ({ ...current, lastName: event.target.value }))}
                      autoComplete="family-name"
                      className={inputClass}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
                  <Field label="CPF ou CNPJ">
                    <input
                      value={docNumber}
                      onChange={(event) => setDocNumber(event.target.value)}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={docType === "CPF" ? "000.000.000-00" : "00.000.000/0000-00"}
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Tipo">
                    <select
                      value={docType}
                      onChange={(event) => setDocType(event.target.value as "CPF" | "CNPJ")}
                      className={inputClass}
                    >
                      <option value="CPF">CPF</option>
                      <option value="CNPJ">CNPJ</option>
                    </select>
                  </Field>
                </div>

                <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-2">
                  <Field label="CEP">
                    <input
                      value={boleto.zipCode}
                      onChange={(event) =>
                        setBoleto((current) => ({ ...current, zipCode: formatCep(event.target.value) }))
                      }
                      inputMode="numeric"
                      autoComplete="postal-code"
                      placeholder="00000-000"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Rua">
                    <input
                      value={boleto.streetName}
                      onChange={(event) =>
                        setBoleto((current) => ({ ...current, streetName: event.target.value }))
                      }
                      autoComplete="address-line1"
                      className={inputClass}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Field label="Número">
                    <input
                      value={boleto.streetNumber}
                      onChange={(event) =>
                        setBoleto((current) => ({ ...current, streetNumber: event.target.value }))
                      }
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Bairro">
                    <input
                      value={boleto.neighborhood}
                      onChange={(event) =>
                        setBoleto((current) => ({ ...current, neighborhood: event.target.value }))
                      }
                      className={inputClass}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_80px] gap-2">
                  <Field label="Cidade">
                    <input
                      value={boleto.city}
                      onChange={(event) => setBoleto((current) => ({ ...current, city: event.target.value }))}
                      autoComplete="address-level2"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="UF">
                    <input
                      value={boleto.federalUnit}
                      onChange={(event) =>
                        setBoleto((current) => ({
                          ...current,
                          federalUnit: event.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase(),
                        }))
                      }
                      autoComplete="address-level1"
                      placeholder="SP"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </div>
            )}

            {!result && (
              <div className="mt-4 space-y-2">
                {error && (
                  <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] leading-relaxed text-red-300">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void pay()}
                  disabled={loading || (method === "card" && !cardEnabled)}
                  className="toon-btn flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-3 text-xs font-semibold text-void disabled:pointer-events-none disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <Spinner className="h-4 w-4" />
                      Processando…
                    </>
                  ) : method === "pix" ? (
                    "Gerar QR Code Pix"
                  ) : method === "boleto" ? (
                    "Gerar boleto"
                  ) : (
                    `Pagar ${formatPrice(price)}`
                  )}
                </button>

                <p className="text-center text-[10px] leading-relaxed text-mist/60">
                  Ambiente do Mercado Pago. Ao continuar, você concorda com os{" "}
                  <Link href="/terms" className="text-cyan-300 underline-offset-2 hover:underline">
                    termos
                  </Link>{" "}
                  e a{" "}
                  <Link href="/privacy" className="text-cyan-300 underline-offset-2 hover:underline">
                    privacidade
                  </Link>
                  .
                </p>
              </div>
            )}
          </section>
        </div>

        <footer className="flex items-center justify-center gap-1.5 pb-2 text-[10px] text-mist/50">
          <ShieldIcon className="h-3 w-3" />
          Conexão criptografada · Mercado Pago
        </footer>
      </div>

      {challenge && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-black/80 p-3 backdrop-blur-sm">
          <div className="flex w-full max-w-[520px] items-center justify-between gap-2 text-[11px] text-white/80">
            <span>Confirmação do banco · 3D Secure</span>
            <button
              type="button"
              onClick={() => setChallenge(null)}
              className="rounded-lg border border-white/25 px-2 py-1 text-[10px] transition hover:bg-white/10"
            >
              Fechar
            </button>
          </div>
          <iframe
            ref={challengeFrame}
            title="Confirmação 3D Secure"
            className="h-[600px] max-h-[80dvh] w-full max-w-[500px] rounded-2xl border-2 border-white/20 bg-white"
          />
          <p className="max-w-[420px] text-center text-[10px] leading-relaxed text-white/60">
            Termine a verificação no quadro acima. Esta página continua verificando o pagamento e libera seu
            acesso automaticamente.
          </p>
        </div>
      )}

      {publicKey && (
        <Script
          src="https://sdk.mercadopago.com/js/v2"
          strategy="afterInteractive"
          onReady={() => setSdkReady(true)}
        />
      )}
    </main>
  );
}
