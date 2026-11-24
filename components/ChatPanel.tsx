"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import EmotionAvatar, { type AvatarState } from "@/components/EmotionAvatar";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EraserIcon,
  LayersIcon,
  SendIcon,
  SparkIcon,
} from "@/components/icons";
import { formatPrice } from "@/lib/format";

export type AgentActivity = { busy: boolean; tool: string | null };

type Props = {
  hasAccess: boolean;
  price: number;
  nodeCount?: number;
  /** Região emocional dominante na memória: dá o rosto do agente. */
  region?: string | null;
  onMemoryChange: () => void;
  onOpenSettings: () => void;
  onMinimize: () => void;
  onActivity?: (activity: AgentActivity) => void;
  onOpenMap?: () => void;
};

const toolLabels: Record<string, string> = {
  create_memory_node: "nó criado",
  update_memory_node: "memória atualizada",
  link_memory_nodes: "conexão criada",
  search_memory: "memória consultada",
  list_memory_nodes: "mapa revisado",
  merge_memory_nodes: "memórias mescladas",
  delete_memory_node: "assunto esquecido",
};

const suggestions = [
  "Lembra que meu projeto se chama Aurora e é um app de finanças?",
  "Organiza o que você sabe sobre mim em conexões.",
  "O que você percebeu sobre mim que eu não notei?",
];

const quickTools = [
  {
    label: "Resumo do mapa",
    prompt:
      "Faça um resumo do meu mapa neural: principais temas, emoções dominantes e conexões que você percebe.",
    prefill: false,
  },
  {
    label: "Organizar conexões",
    prompt:
      "Revise minha memória e crie conexões neurais entre os nós que se relacionam. Depois explique brevemente cada relação.",
    prefill: false,
  },
  {
    label: "Insights",
    prompt:
      "Com base em tudo que você sabe sobre mim, aponte 3 padrões ou insights que eu talvez não tenha percebido.",
    prefill: false,
  },
  {
    label: "Buscar",
    prompt: "Busque na minha memória o assunto: ",
    prefill: true,
  },
];

function messageText(message?: UIMessage) {
  if (!message) return "";
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part as { text: string }).text)
    .join("")
    .trim();
}

function HeaderButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line/70 bg-panel/60 text-mist transition hover:border-white/20 hover:bg-white/5 hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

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

/**
 * Cada mensagem só se redesenha quando ela mesma muda. Sem isso, cada token
 * recebido durante o streaming redesenhava a conversa inteira.
 */
const MessageRow = memo(function MessageRow({
  message,
  copied,
  onCopy,
}: {
  message: UIMessage;
  copied: boolean;
  onCopy: (id: string, text: string) => void;
}) {
  const text = messageText(message);

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="rise-in max-w-[88%] rounded-2xl rounded-br-md border border-white/10 bg-white/[0.045] px-3.5 py-2.5 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="mb-1 flex items-center gap-1.5 text-[9.5px] tracking-[0.18em] text-white/30 uppercase">
            você
            <span className="text-white/20">❯</span>
          </div>
          <div className="whitespace-pre-wrap">{text}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line/80 bg-panel/80 font-mono text-[10px] text-accent-2">
        $
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2 text-[9.5px] tracking-[0.18em] text-white/30 uppercase">
          6point
          <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
          {text && (
            <button
              type="button"
              onClick={() => onCopy(message.id, text)}
              title="Copiar resposta"
              aria-label="Copiar resposta"
              className="rounded p-0.5 text-mist/50 transition hover:text-ink"
            >
              {copied ? <CheckIcon className="h-3 w-3 text-emerald-300" /> : <CopyIcon className="h-3 w-3" />}
            </button>
          )}
        </div>
        <div className="text-white/75">
          <MessageContent message={message} />
        </div>
      </div>
    </div>
  );
});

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
  nodeCount = 0,
  region,
  onMemoryChange,
  onOpenSettings,
  onMinimize,
  onActivity,
  onOpenMap,
}: Props) {
  const [input, setInput] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinnedRef = useRef(true);
  const scrollFrame = useRef<number | null>(null);

  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);

  const { messages, sendMessage, status, error, stop, setMessages } = useChat({
    transport,
    onFinish: () => onMemoryChange(),
    onError: (err) => {
      if (/subscription_required|402/i.test(err.message)) setBlocked(true);
    },
  });

  const busy = status === "submitted" || status === "streaming";
  const paywalled = !hasAccess || blocked;

  const lastAssistant = useMemo(
    () => [...messages].reverse().find((message) => message.role === "assistant"),
    [messages],
  );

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

  // Com o chat vazio a tela de boas-vindas rola do topo; só acompanhamos o fim
  // da conversa quando já existe mensagem (antes isso cortava o topo do onboarding).
  // Uma vez por quadro e só com o usuário no fim: rolagem suave a cada token
  // brigava com o streaming e travava a conversa.
  useEffect(() => {
    if (scrollFrame.current !== null) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      const element = scrollRef.current;
      if (!element) return;
      if (messages.length === 0) {
        element.scrollTop = 0;
        return;
      }
      if (!pinnedRef.current) return;
      element.scrollTop = element.scrollHeight;
    });
  }, [messages, status]);

  useEffect(
    () => () => {
      if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );

  // O avatar comemora quando o agente termina de gravar a memória.
  useEffect(() => {
    if (busy || activeTool || messages.length === 0) {
      setCelebrate(false);
      return;
    }
    setCelebrate(true);
    const timer = setTimeout(() => setCelebrate(false), 2600);
    return () => clearTimeout(timer);
  }, [activeTool, busy, messages.length]);

  const avatarState: AvatarState = busy
    ? activeTool
      ? "working"
      : "thinking"
    : celebrate
      ? "done"
      : "idle";

  function submit(text?: string) {
    const value = (text ?? input).trim();
    if (!value || busy || paywalled) return;
    sendMessage({ text: value });
    setInput("");
  }

  function newChat() {
    if (busy) stop();
    setMessages([]);
    setBlocked(false);
    setInput("");
    inputRef.current?.focus();
  }

  const copyMessage = useCallback(async (id: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1600);
    } catch {
      // clipboard bloqueado pelo navegador: sem alarde
    }
  }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-void font-mono">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(139,92,246,0.10),transparent_75%)]"
      />

      {/* barra do agente */}
      <div className="relative flex items-center justify-between gap-2 border-b border-line/60 bg-panel/40 px-3 py-2 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent-2/20 bg-gradient-to-br from-accent-2/15 to-cyan-400/5 p-0.5">
            <EmotionAvatar region={region} size={32} state={avatarState} followPointer />
            <span
              className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-void ${
                busy ? "bg-accent-2 dot-pulse" : "bg-emerald-400"
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[12px] font-semibold tracking-tight text-ink">6point</span>
              <span className="rounded border border-line/80 bg-white/[0.03] px-1 py-px text-[8px] tracking-wider text-mist/60 uppercase">
                agente
              </span>
              {busy && (
                <span aria-hidden className="flex h-3 items-end gap-[2px]">
                  <span className="agent-bar h-1 w-[2px] rounded-full bg-accent-2/70" />
                  <span className="agent-bar h-2.5 w-[2px] rounded-full bg-accent-2/70 [animation-delay:140ms]" />
                  <span className="agent-bar h-1.5 w-[2px] rounded-full bg-accent-2/70 [animation-delay:280ms]" />
                </span>
              )}
            </div>
            <p className="truncate text-[10px] text-mist">
              {busy ? "trabalhando na memória…" : `${nodeCount} nós na memória · online`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-1 hidden rounded-full border border-line/80 bg-white/[0.02] px-2 py-0.5 text-[9px] tracking-wide text-mist/60 sm:inline">
            groq · gpt-oss-120b
          </span>
          <HeaderButton
            label={copiedId ? "Copiado" : "Copiar última resposta"}
            onClick={() => lastAssistant && void copyMessage(lastAssistant.id, messageText(lastAssistant))}
            disabled={!messageText(lastAssistant)}
          >
            {copiedId ? <CheckIcon className="h-3.5 w-3.5 text-emerald-300" /> : <CopyIcon className="h-3.5 w-3.5" />}
          </HeaderButton>
          <HeaderButton label="Nova conversa" onClick={newChat} disabled={messages.length === 0 && !busy}>
            <EraserIcon className="h-3.5 w-3.5" />
          </HeaderButton>
          {onOpenMap && (
            <HeaderButton label="Explorar mapa neural" onClick={onOpenMap}>
              <LayersIcon className="h-3.5 w-3.5" />
            </HeaderButton>
          )}
          <HeaderButton label="Minimizar agente" onClick={onMinimize}>
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </HeaderButton>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          pinnedRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 96;
        }}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4"
      >
        {paywalled ? (
          <div className="flex h-full items-center justify-center">
            <SubscribeCard price={price} onOpenSettings={onOpenSettings} />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex min-h-full w-full max-w-xl flex-col justify-center gap-4 py-3 text-[12px]">
            <div className="relative overflow-hidden rounded-2xl border border-line/80 bg-panel/40 p-4">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(85%_130%_at_50%_-30%,rgba(139,92,246,0.16),transparent_70%)]"
              />
              <div className="relative flex items-start gap-3">
                <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-accent-2/20 bg-accent-2/[0.08]">
                  <EmotionAvatar
                    region={region}
                    size={48}
                    state={avatarState}
                    followPointer
                    glow
                    label=""
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold tracking-tight text-ink">Converse. Eu lembro de tudo.</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-mist">
                    Fale sobre sua vida, projetos e ideias — eu gravo nós, conecto sinapses e organizo cada
                    assunto pela emoção.
                  </p>
                </div>
              </div>
              <div className="relative mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {["Memória permanente", "Grafo neural", "Energia emocional", "Busca no mapa"].map((item) => (
                  <span
                    key={item}
                    className="flex items-center gap-1.5 rounded-lg border border-line/70 bg-white/[0.02] px-2 py-1.5 text-[9.5px] text-mist"
                  >
                    <span className="h-1 w-1 rounded-full bg-accent-2/70" />
                    {item}
                  </span>
                ))}
              </div>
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
              <MessageRow
                key={message.id}
                message={message}
                copied={copiedId === message.id}
                onCopy={copyMessage}
              />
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
        <div className="relative border-t border-line/60 bg-gradient-to-t from-void via-void to-void/40 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
          <div className="mx-auto w-full max-w-3xl">
            <div className="-mx-0.5 mb-2 flex gap-1.5 overflow-x-auto px-0.5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {quickTools.map((tool) => (
                <button
                  key={tool.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (tool.prefill) {
                      setInput(tool.prompt);
                      inputRef.current?.focus();
                      return;
                    }
                    submit(tool.prompt);
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-line/70 bg-panel/50 px-2.5 py-1 text-[10px] text-mist transition hover:border-white/20 hover:bg-white/[0.04] hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                >
                  <SparkIcon className="h-3 w-3 text-accent-2/70" />
                  {tool.label}
                </button>
              ))}
            </div>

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
                <kbd className="rounded border border-line/80 px-1 py-px text-[9.5px] text-mist/60">enter</kbd>{" "}
                enviar ·{" "}
                <kbd className="rounded border border-line/80 px-1 py-px text-[9.5px] text-mist/60">
                  shift+enter
                </kbd>{" "}
                quebra de linha
              </span>
              <span className="hidden items-center gap-2.5 sm:flex">
                <span className="flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-accent-2/60" />
                  memória ativa
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="rounded border border-line/80 px-1 py-px text-[9px] text-mist/60">⌘K</kbd>
                  explorar mapa
                </span>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
