"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ChevronDownIcon, SendIcon } from "@/components/icons";
import { formatPrice } from "@/lib/format";

export type AgentActivity = { busy: boolean; tool: string | null };

type Props = {
  hasAccess: boolean;
  price: number;
  onMemoryChange: () => void;
  onOpenSettings: () => void;
  onMinimize: () => void;
  onActivity?: (activity: AgentActivity) => void;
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
    <span
      className={`relative mt-1.5 inline-flex w-fit items-center gap-2 overflow-hidden rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors duration-300 ${
        running
          ? "border-accent-2/25 bg-accent-2/[0.06] text-mist"
          : "border-line/80 bg-white/[0.03] text-mist"
      }`}
    >
      {running && <span aria-hidden className="agent-shimmer absolute inset-0" />}
      <span className="relative flex h-2 w-2 items-center justify-center">
        {running ? (
          <span className="agent-orbit absolute inset-0 rounded-full border border-transparent border-t-accent-2 border-r-accent-2/50" />
        ) : null}
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            running ? "bg-accent-2 dot-pulse" : "bg-emerald-400/80"
          }`}
        />
      </span>
      <span className="relative">{running ? "gravando memória…" : (toolLabels[name] ?? "memória")}</span>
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
    <div className="mx-auto flex w-full max-w-md flex-col rounded-2xl border border-line bg-panel/80 p-5 font-mono text-xs shadow-[0_20px_60px_-30px_rgba(139,92,246,0.5)] backdrop-blur">
      <div className="mb-3 flex items-center gap-2 text-[10px] tracking-widest text-white/30 uppercase">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-2" />
        acesso pausado
      </div>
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
        className="mt-4 w-full rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-void transition hover:bg-white disabled:opacity-60"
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

export default function ChatPanel({
  hasAccess,
  price,
  onMemoryChange,
  onOpenSettings,
  onMinimize,
  onActivity,
}: Props) {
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

  // Ferramenta em execução agora: é o que dá a sensação de "agente trabalhando".
  const activeTool = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (message.role !== "assistant") continue;
      for (let j = message.parts.length - 1; j >= 0; j -= 1) {
        const part = message.parts[j];
        if (part.type.startsWith("tool-") && (part as { state?: string }).state !== "output-available") {
          return part.type.slice(5);
        }
      }
      break;
    }
    return null;
  }, [messages]);

  useEffect(() => {
    onActivity?.({ busy: busy && !paywalled, tool: activeTool });
  }, [activeTool, busy, onActivity, paywalled]);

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
    <div className="relative flex h-full min-h-0 flex-col bg-void font-mono">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(139,92,246,0.10),transparent_75%)]"
      />

      {/* header */}
      <div className="relative flex items-center justify-between gap-3 border-b border-line/60 bg-panel/30 px-4 py-2.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-2 w-2 shrink-0 items-center justify-center">
            {busy && (
              <span className="absolute inset-0 rounded-full bg-accent-2/40 dot-pulse" />
            )}
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                busy ? "bg-accent-2" : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
              }`}
            />
          </span>
          <span className="truncate text-[10.5px] tracking-[0.18em] text-mist uppercase">
            {busy ? "6point está respondendo" : "agente online"}
          </span>
          {busy && (
            <span aria-hidden className="flex h-3 items-end gap-[2px]">
              <span className="agent-bar h-1 w-[2px] rounded-full bg-accent-2/70" />
              <span className="agent-bar h-2.5 w-[2px] rounded-full bg-accent-2/70 [animation-delay:140ms]" />
              <span className="agent-bar h-1.5 w-[2px] rounded-full bg-accent-2/70 [animation-delay:280ms]" />
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden rounded-full border border-line/80 bg-white/[0.02] px-2 py-0.5 text-[9.5px] tracking-wide text-mist/60 sm:inline">
            groq · gpt-oss-120b
          </span>
          <button
            type="button"
            onClick={onMinimize}
            aria-label="Minimizar agente"
            title="Minimizar agente"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-line/70 bg-panel/60 text-mist transition hover:border-white/20 hover:bg-white/5 hover:text-ink"
          >
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4"
      >
        {paywalled ? (
          <div className="flex h-full items-center justify-center">
            <SubscribeCard price={price} onOpenSettings={onOpenSettings} />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex h-full w-full max-w-xl flex-col justify-center gap-5 py-4 text-[12px]">
            <div className="relative overflow-hidden rounded-2xl border border-line/80 bg-panel/40 px-4 py-4">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_120%_at_50%_-20%,rgba(139,92,246,0.14),transparent_70%)]"
              />
              <pre className="relative overflow-x-auto text-[10px] leading-[1.35] text-white/25 sm:text-[11px]">
{`   ___  _  _  ___  ___  _  _  ___
  | _ \\| || || _ \\| _ \\| \\| || _ \\
  |  _/| __ ||  _/|  _/| .\` ||  _/
  |_|  |_||_||_|  |_|  |_|\\_||_|  `}
              </pre>
              <div className="relative mt-3 flex items-center gap-2 text-[11.5px] text-mist">
                <span className="text-accent-2">$</span>
                <span className="text-white/70">6point --help</span>
                <span className="ml-auto rounded-full border border-line/80 px-1.5 py-0.5 text-[9px] tracking-wider text-mist/50 uppercase">
                  v1
                </span>
              </div>
            </div>

            <div className="space-y-1.5 px-0.5 text-mist/80">
              <p className="leading-relaxed">
                <span className="text-white/80">converse.</span> eu lembro de tudo.
              </p>
              <p className="leading-relaxed">
                fale sobre sua vida, projetos e ideias — eu gravo nós e conecto memórias
                automaticamente.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="px-0.5 pb-1 text-[9.5px] tracking-[0.2em] text-mist/40 uppercase">
                comece por aqui
              </div>
              {suggestions.map((suggestion, index) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="group flex w-full items-center gap-2.5 rounded-xl border border-line/70 bg-panel/40 px-3 py-2.5 text-left text-[11px] leading-relaxed text-mist transition hover:-translate-y-px hover:border-white/20 hover:bg-white/[0.04] hover:text-ink"
                >
                  <span className="font-mono text-[10px] text-mist/40 transition group-hover:text-accent-2">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1">{suggestion}</span>
                  <span className="text-mist/30 transition group-hover:translate-x-0.5 group-hover:text-white/60">
                    ❯
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 text-[13px] leading-relaxed">
            {messages.map((message) => (
              <div key={message.id} className="flex flex-col gap-1.5">
                {message.role === "user" ? (
                  <div className="flex justify-end">
                    <div className="rise-in max-w-[88%] rounded-2xl rounded-br-md border border-white/10 bg-white/[0.045] px-3.5 py-2.5 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                      <div className="mb-1 flex items-center gap-1.5 text-[9.5px] tracking-[0.18em] text-white/30 uppercase">
                        você
                        <span className="text-white/20">❯</span>
                      </div>
                      <div className="whitespace-pre-wrap">
                        {message.parts
                          .filter((p) => p.type === "text")
                          .map((p) => (p as { text: string }).text)
                          .join("")}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2.5">
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line/80 bg-panel/80 font-mono text-[10px] text-accent-2">
                      $
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-2 text-[9.5px] tracking-[0.18em] text-white/30 uppercase">
                        6point
                        <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
                      </div>
                      <div className="text-white/75">
                        <MessageContent message={message} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {status === "submitted" && (
              <div className="flex gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line/80 bg-panel/80 font-mono text-[10px] text-accent-2">
                  $
                </div>
                <div className="flex items-center gap-2 text-mist">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse" />
                    <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-white/60 dot-pulse [animation-delay:300ms]" />
                  </span>
                  <span className="text-[11px] text-mist/50">pensando…</span>
                </div>
              </div>
            )}

            {error && !blocked && (
              <p className="rounded-xl border border-red-400/20 bg-red-500/5 px-3 py-2 text-[11px] text-red-300">
                <span className="text-white/40">[erro]</span> algo falhou ao responder. tente enviar
                de novo.
              </p>
            )}
          </div>
        )}
      </div>

      {!paywalled && (
        <div className="relative border-t border-line/60 bg-gradient-to-t from-void via-void to-void/40 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-4">
          <div className="mx-auto w-full max-w-3xl">
            <div className="flex items-end gap-2 rounded-2xl border border-line bg-panel/80 p-2 pl-3 backdrop-blur transition focus-within:border-white/20 focus-within:shadow-[0_0_0_1px_rgba(139,92,246,0.2),0_12px_40px_-16px_rgba(139,92,246,0.45)]">
              <span className="mb-[9px] shrink-0 text-[13px] text-accent-2/80">❯</span>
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
                className="max-h-28 min-h-[26px] flex-1 resize-none bg-transparent py-1.5 text-[13px] leading-relaxed text-ink outline-none placeholder:text-mist/40"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => stop()}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-white/5 text-mist transition hover:border-white/20 hover:text-ink"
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
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink text-void transition hover:bg-white disabled:opacity-30"
                >
                  <SendIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-mist/40">
              <span>
                <kbd className="rounded border border-line/80 px-1 py-px text-[9.5px] text-mist/60">
                  enter
                </kbd>{" "}
                enviar ·{" "}
                <kbd className="rounded border border-line/80 px-1 py-px text-[9.5px] text-mist/60">
                  shift+enter
                </kbd>{" "}
                quebra de linha
              </span>
              <span className="hidden items-center gap-1.5 sm:flex">
                <span className="h-1 w-1 rounded-full bg-accent-2/60" />
                memória ativa
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
