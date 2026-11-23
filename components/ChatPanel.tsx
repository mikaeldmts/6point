"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { BrainIcon, SendIcon, SparkIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";

type Props = {
  hasAccess: boolean;
  price: number;
  onMemoryChange: () => void;
  onOpenSettings: () => void;
};

const toolLabels: Record<string, string> = {
  create_memory_node: "Nó criado",
  update_memory_node: "Memória atualizada",
  link_memory_nodes: "Conexão criada",
  search_memory: "Memória consultada",
};

const suggestions = [
  "Lembra que meu projeto se chama Aurora e é um app de finanças?",
  "Organiza o que você sabe sobre mim em conexões.",
  "Cria um nó sobre minha rotina da manhã.",
];

function ToolChip({ name, state }: { name: string; state?: string }) {
  const running = state !== "output-available";
  return (
    <span className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[10px] font-medium text-violet-200">
      <BrainIcon className="h-3 w-3" />
      {running ? "Gravando memória…" : toolLabels[name] ?? "Memória"}
    </span>
  );
}

function MessageContent({ message }: { message: UIMessage }) {
  return (
    <>
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          return (
            <span key={index} className="block whitespace-pre-wrap">
              {part.text}
            </span>
          );
        }
        if (part.type === "step-start") return null;
        if (part.type.startsWith("tool-")) {
          const name = part.type.slice(5);
          const state = (part as { state?: string }).state;
          return <ToolChip key={index} name={name} state={state} />;
        }
        return null;
      })}
    </>
  );
}

function SubscribeCard({
  price,
  compact = false,
  onOpenSettings,
}: {
  price: number;
  compact?: boolean;
  onOpenSettings: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function subscribe() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { init_point?: string };
      if (!response.ok || !data.init_point) throw new Error("checkout_indisponivel");
      window.location.href = data.init_point;
    } catch {
      setError("Não foi possível abrir o checkout. Tente novamente.");
      setLoading(false);
    }
  }

  return (
    <div
      className={`rise-in mx-auto flex w-full max-w-sm flex-col items-center rounded-2xl border border-line bg-panel/90 px-6 text-center ${
        compact ? "py-6" : "py-8"
      }`}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/10">
        <SparkIcon className="h-5 w-5 text-violet-300" />
      </div>
      <h2 className="text-base font-semibold">Seu teste grátis terminou</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-mist">
        Sua memória neural continua salva. Assine para voltar a conversar com a IA e criar novas conexões.
      </p>
      <p className="mt-4 text-2xl font-semibold tracking-tight">
        {formatPrice(price)}
        <span className="text-sm font-normal text-mist">/mês</span>
      </p>
      <button
        type="button"
        onClick={() => void subscribe()}
        disabled={loading}
        className="mt-4 w-full rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-2.5 text-sm font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
      >
        {loading ? "Abrindo checkout…" : "Assinar com Mercado Pago"}
      </button>
      {error && <p className="mt-2 text-[11px] text-red-300">{error}</p>}
      <button
        type="button"
        onClick={onOpenSettings}
        className="mt-3 text-[11px] text-mist underline-offset-2 transition hover:text-ink hover:underline"
      >
        Ver detalhes da conta
      </button>
      <p className="mt-3 text-[10px] text-mist/60">Cancelamento a qualquer momento no Mercado Pago.</p>
    </div>
  );
}

export default function ChatPanel({ hasAccess, price, onMemoryChange, onOpenSettings }: Props) {
  const [input, setInput] = useState("");
  const [blocked, setBlocked] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);

  const { messages, sendMessage, status, error, stop } = useChat({
    transport,
    onFinish: () => onMemoryChange(),
    onError: (err) => {
      if (/subscription_required|402/i.test(err.message)) setBlocked(true);
    },
  });

  const busy = status === "submitted" || status === "streaming";
  const paywalled = !hasAccess || blocked;

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  function submit(text?: string) {
    const value = (text ?? input).trim();
    if (!value || busy || paywalled) return;
    sendMessage({ text: value });
    setInput("");
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-void">
      <div className="flex items-center justify-between border-b border-line/60 px-4 py-2">
        <div className="flex items-center gap-2 text-[11px] tracking-widest text-mist uppercase">
          <span className={`h-1.5 w-1.5 rounded-full ${busy ? "bg-cyan-300 dot-pulse" : "bg-emerald-400"}`} />
          {busy ? "6point está respondendo" : "Agente online"}
        </div>
        <span className="text-[10px] text-mist/60">Groq · llama-3.3-70b</span>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4">
        {paywalled ? (
          <div className="flex h-full items-center justify-center">
            <SubscribeCard price={price} onOpenSettings={onOpenSettings} />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-panel">
              <BrainIcon className="h-6 w-6 text-violet-300" />
            </div>
            <div>
              <p className="text-sm font-medium">Converse. Eu lembro de tudo.</p>
              <p className="mt-1 text-xs leading-relaxed text-mist">
                Fale sobre sua vida, projetos e ideias. Eu gravo nós e conecto memórias automaticamente.
              </p>
            </div>
            <div className="flex w-full max-w-md flex-col gap-2">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="rounded-xl border border-line bg-panel/60 px-3 py-2 text-left text-[11px] leading-relaxed text-mist transition hover:border-violet-500/40 hover:text-ink"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex flex-col ${message.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                    message.role === "user"
                      ? "rounded-br-sm bg-ink text-void"
                      : "rounded-bl-sm border border-line bg-panel/80 text-ink"
                  }`}
                >
                  <MessageContent message={message} />
                </div>
              </div>
            ))}

            {status === "submitted" && (
              <div className="flex w-fit items-center gap-1.5 rounded-2xl rounded-bl-sm border border-line bg-panel/80 px-3.5 py-2.5">
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 dot-pulse" />
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 dot-pulse [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 dot-pulse [animation-delay:300ms]" />
              </div>
            )}

            {error && !blocked && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
                Algo falhou ao responder. Tente enviar de novo.
              </p>
            )}
          </div>
        )}
      </div>

      {!paywalled && (
        <div className="border-t border-line/60 bg-void/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
          <div className="mx-auto flex w-full max-w-2xl items-end gap-2">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder="Conte algo que eu deva lembrar…"
              className="max-h-28 min-h-[42px] flex-1 resize-none rounded-xl border border-line bg-panel px-3.5 py-2.5 text-[13px] leading-relaxed outline-none transition placeholder:text-mist/50 focus:border-glow/60"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => stop()}
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl border border-line bg-panel text-mist transition hover:text-ink"
                aria-label="Parar resposta"
              >
                <span className="h-2.5 w-2.5 rounded-[2px] bg-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => submit()}
                disabled={!input.trim()}
                aria-label="Enviar mensagem"
                className="flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-void transition hover:brightness-110 disabled:opacity-40"
              >
                <SendIcon className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
