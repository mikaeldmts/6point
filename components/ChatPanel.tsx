"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ChevronDownIcon, SendIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";

type Props = {
  hasAccess: boolean;
  price: number;
  onMemoryChange: () => void;
  onOpenSettings: () => void;
  onMinimize: () => void;
};

const toolLabels: Record<string, string> = {
  create_memory_node: "nó criado",
  update_memory_node: "memória atualizada",
  link_memory_nodes: "conexão criada",
  search_memory: "memória consultada",
};

const suggestions = [
  "Lembra que meu projeto se chama Aurora e é um app de finanças?",
  "Organiza o que você sabe sobre mim em conexões.",
  "Cria um nó sobre minha rotina da manhã.",
];

function ToolChip({ name, state }: { name: string; state?: string }) {
  const running = state !== "output-available";
  return (
    <span className="mt-1 inline-flex w-fit items-center gap-1.5 font-mono text-[11px] text-white/60">
      <span className="text-white/40">[</span>
      {running ? "gravando memória…" : (toolLabels[name] ?? "memória")}
      <span className="text-white/40">]</span>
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
  onOpenSettings,
}: {
  price: number;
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
    <div className="mx-auto flex w-full max-w-md flex-col rounded-xl border border-line bg-panel/90 p-5 font-mono text-xs">
      <div className="mb-2 text-white/40">$ 6point --subscribe</div>
      <h2 className="text-sm font-semibold text-ink">seu teste grátis terminou</h2>
      <p className="mt-1.5 leading-relaxed text-mist">
        Sua memória neural continua salva. Assine para voltar a conversar e criar novas conexões.
      </p>
      <p className="mt-4 text-xl font-semibold tracking-tight text-ink">
        {formatPrice(price)}
        <span className="text-sm font-normal text-mist">/mês</span>
      </p>
      <button
        type="button"
        onClick={() => void subscribe()}
        disabled={loading}
        className="mt-4 w-full rounded-lg bg-ink px-4 py-2 text-xs font-semibold text-void transition hover:bg-white disabled:opacity-60"
      >
        {loading ? "abrindo checkout…" : "assinar com mercado pago"}
      </button>
      {error && <p className="mt-2 text-[11px] text-red-300">{error}</p>}
      <button
        type="button"
        onClick={onOpenSettings}
        className="mt-3 text-[11px] text-mist underline-offset-2 transition hover:text-ink hover:underline"
      >
        ver detalhes da conta
      </button>
      <p className="mt-3 text-[10px] text-mist/60">cancelamento a qualquer momento no mercado pago.</p>
    </div>
  );
}

export default function ChatPanel({ hasAccess, price, onMemoryChange, onOpenSettings, onMinimize }: Props) {
  const [input, setInput] = useState("");
  const [blocked, setBlocked] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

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
    <div className="flex h-full min-h-0 flex-col bg-void font-mono">
      {/* header */}
      <div className="flex items-center justify-between border-b border-line/60 px-4 py-2 text-[11px]">
        <div className="flex items-center gap-2 tracking-widest text-mist uppercase">
          <span className={`h-1.5 w-1.5 rounded-full ${busy ? "bg-white dot-pulse" : "bg-emerald-400"}`} />
          {busy ? "6point está respondendo" : "agente online"}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-mist/60">groq · gpt-oss-120b</span>
          <button
            type="button"
            onClick={onMinimize}
            aria-label="Minimizar agente"
            title="Minimizar agente"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-line/70 bg-panel/60 text-mist transition hover:text-ink"
          >
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4">
        {paywalled ? (
          <div className="flex h-full items-center justify-center">
            <SubscribeCard price={price} onOpenSettings={onOpenSettings} />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col justify-center gap-3 text-[12px]">
            <div className="text-white/40">
              {"  "}  ___  _  _  ___  ___  _  _  ___  ___  <br />
              {"  "} | _ \\| || || _ \\| _ \\| \\| || _ \\| _ \\ <br />
              {"  "} |  _/| __ ||  _/|  _/| .` ||  _/|  _/ <br />
              {"  "} |_|  |_||_||_|  |_|  |_|\\_||_|  |_|   <br />
            </div>
            <div className="text-mist">
              <span className="text-white/60">$</span> 6point --help
            </div>
            <div className="text-mist/80 leading-relaxed">
              converse. eu lembro de tudo. <br />
              fale sobre sua vida, projetos e ideias — eu gravo nós e conecto memórias automaticamente.
            </div>
            <div className="mt-2 space-y-1">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="block w-full rounded-md border border-line/60 bg-panel/40 px-3 py-2 text-left text-[11px] leading-relaxed text-mist transition hover:border-white/20 hover:text-ink"
                >
                  <span className="text-white/40">❯ </span>
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 text-[13px] leading-relaxed">
            {messages.map((message) => (
              <div key={message.id} className="flex flex-col">
                {message.role === "user" ? (
                  <div className="flex items-start gap-2">
                    <span className="shrink-0 text-white/40">❯</span>
                    <div className="text-ink whitespace-pre-wrap">{message.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("")}</div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <span className="shrink-0 text-white/60">6point$</span>
                    <div className="text-mist">
                      <MessageContent message={message} />
                    </div>
                  </div>
                )}
              </div>
            ))}

            {status === "submitted" && (
              <div className="flex items-center gap-2 text-mist">
                <span className="text-white/60">6point$</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse" />
                  <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse [animation-delay:300ms]" />
                </span>
              </div>
            )}

            {error && !blocked && (
              <p className="text-[11px] text-red-300">
                <span className="text-white/40">[erro]</span> algo falhou ao responder. tente enviar de novo.
              </p>
            )}
          </div>
        )}
      </div>

      {!paywalled && (
        <div className="border-t border-line/60 bg-void/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
          <div className="mx-auto flex w-full max-w-3xl items-end gap-2">
            <span className="mb-[11px] shrink-0 text-white/40">❯</span>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder="digite um comando ou mensagem…"
              className="max-h-28 min-h-[42px] flex-1 resize-none rounded-lg border border-line bg-panel px-3 py-2.5 text-[13px] leading-relaxed outline-none transition placeholder:text-mist/40 focus:border-white/30"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => stop()}
                className="mb-0.5 flex h-[42px] w-[42px] items-center justify-center rounded-lg border border-line bg-panel text-mist transition hover:text-ink"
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
                className="mb-0.5 flex h-[42px] w-[42px] items-center justify-center rounded-lg bg-ink text-void transition hover:bg-white disabled:opacity-40"
              >
                <SendIcon className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mx-auto mt-1 max-w-3xl text-[10px] text-mist/40">
            enter para enviar · shift+enter para quebra de linha
          </div>
        </div>
      )}
    </div>
  );
}
