"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import EmotionAvatar, { type AvatarState } from "@/components/EmotionAvatar";
import AgentFleet from "@/components/AgentFleet";
import Markdown from "@/components/Markdown";
import VoiceMode from "@/components/VoiceMode";
import { Heart, Rainbow, Sparkle, Sprinkle, Sticker } from "@/components/Doodles";
import {
  CheckIcon,
  ChevronDownIcon,
  CollapseIcon,
  CopyIcon,
  EraserIcon,
  ExpandIcon,
  LayersIcon,
  MicIcon,
  SendIcon,
  SparkIcon,
  SpeakerIcon,
  SpeakerOffIcon,
  WaveIcon,
} from "@/components/icons";
import { formatPrice } from "@/lib/format";
import {
  applySelection,
  clampRate,
  createListener,
  defaultVoicePrefs,
  isNativeApp,
  listVoiceChoices,
  listVoices,
  loadVoicePrefs,
  recognitionAvailable,
  saveVoicePrefs,
  selectionValue,
  speak,
  speechAvailable,
  stopSpeaking,
  type Listener,
  type VoiceOption,
  type VoicePrefs,
} from "@/lib/voice";
import { createVoiceSession, type VoicePhase, type VoiceSession } from "@/lib/voice-session";

/** Preferência de leitura em voz alta (fica no aparelho). */
const VOICE_KEY = "6point:voice-replies";
/** Interromper o agente falando por cima (modo voz). */
const VOICE_BARGE_KEY = "6point:voice-bargein";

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
  /** O painel está ocupando quase toda a tela (botão de ampliar/restaurar). */
  fullHeight?: boolean;
  onToggleFull?: () => void;
};

const toolLabels: Record<string, string> = {
  create_memory_node: "nó criado",
  update_memory_node: "memória atualizada",
  link_memory_nodes: "conexão criada",
  search_memory: "memória consultada",
  list_memory_nodes: "mapa revisado",
  merge_memory_nodes: "memórias mescladas",
  delete_memory_node: "assunto esquecido",
  create_agenda_event: "compromisso agendado",
  update_agenda_event: "compromisso atualizado",
  cancel_agenda_event: "compromisso cancelado",
  list_agenda: "agenda consultada",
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
      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line/70 bg-panel/60 text-mist transition hover:border-line-bright hover:bg-surface-2 hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-30"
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
          : "border-line/80 bg-surface text-mist"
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
      <span className="relative">
        {running
          ? name.includes("agenda")
            ? "ajustando a agenda…"
            : "gravando memória…"
          : (toolLabels[name] ?? "memória")}
      </span>
    </span>
  );
}

function MessageContent({ message }: { message: UIMessage }) {
  return (
    <>
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          return <Markdown key={index} text={part.text} />;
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
        <div className="toon-bubble rise-in max-w-[88%] rounded-2xl rounded-br-md bg-surface-2 px-3.5 py-2.5 text-ink">
          <div className="mb-1 flex items-center gap-1.5 text-[9.5px] tracking-[0.18em] text-mist/70 uppercase">
            você
            <span className="text-mist/50">❯</span>
          </div>
          <div className="whitespace-pre-wrap">{text}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-line/80 bg-panel/80 font-mono text-[10px] text-accent-2">
        <Sparkle className="h-3 w-3" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2 text-[9.5px] tracking-[0.18em] text-mist/70 uppercase">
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
        <div className="text-ink-soft">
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
  const [loading, setLoading] = useState<"recurring" | "one_time" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function subscribe(method: "recurring" | "one_time") {
    if (method === "one_time") {
      window.location.href = "/assinar";
      return;
    }
    setLoading(method);
    setError(null);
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
      setError("Não foi possível abrir o checkout. Tente novamente.");
      setLoading(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col rounded-2xl border border-line bg-panel/80 p-5 font-mono text-xs shadow-[0_20px_60px_-30px_rgba(139,92,246,0.5)] backdrop-blur">
      <div className="mb-3 flex items-center gap-2 text-[10px] tracking-widest text-mist/70 uppercase">
        <span className="h-1.5 w-1.5 rounded-full bg-accent-2" />
        acesso pausado
      </div>
      <h2 className="text-sm font-semibold text-ink">seu teste grátis terminou</h2>
      <p className="mt-1.5 leading-relaxed text-mist">
        Sua memória neural continua salva. Escolha como quer assinar para voltar a conversar e criar novas
        conexões.
      </p>
      <p className="mt-4 text-xl font-semibold tracking-tight text-ink">
        {formatPrice(price)}
        <span className="text-sm font-normal text-mist">/mês</span>
      </p>

      <button
        type="button"
        onClick={() => void subscribe("recurring")}
        disabled={loading !== null}
        className="mt-4 w-full rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-void transition hover:bg-ink/85 disabled:opacity-60"
      >
        {loading === "recurring" ? "abrindo checkout…" : "assinatura recorrente — cartão de crédito"}
      </button>
      <p className="mt-1 text-[10px] text-mist/60">débito automático todo mês, sem se preocupar.</p>

      <button
        type="button"
        onClick={() => void subscribe("one_time")}
        disabled={loading !== null}
        className="mt-3 w-full rounded-xl border border-line bg-panel px-4 py-2.5 text-xs font-semibold text-ink transition hover:bg-ink/5 disabled:opacity-60"
      >
        pagamento único — pix, boleto ou cartão
      </button>
      <p className="mt-1 text-[10px] text-mist/60">
        vale 30 dias; pagamento na página segura do app, com retorno automático.
      </p>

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
  fullHeight = false,
  onToggleFull,
}: Props) {
  const [input, setInput] = useState("");
  const [blocked, setBlocked] = useState(false);
  /** Cota diária do painel admin esgotou (429 da rota do chat). */
  const [quotaHit, setQuotaHit] = useState(false);
  /** Existe cota configurada, mas o servidor não conseguiu medir/registrar. */
  const [quotaBroken, setQuotaBroken] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  // VOZ: microfone (fala → texto) e leitura das respostas (texto → fala).
  const [mounted, setMounted] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceReplies, setVoiceReplies] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  // MODO VOZ: conversa contínua (ouvir → pensar → falar → ouvir).
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("off");
  const [voicePartial, setVoicePartial] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceBargeIn, setVoiceBargeIn] = useState(true);
  // Voz e velocidade escolhidas na tela de voz (ficam no aparelho).
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(() => defaultVoicePrefs());
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const voiceSessionRef = useRef<VoiceSession | null>(null);
  const voiceOpenRef = useRef(false);
  /** A conversa foi pausada sozinha porque a aba/app saiu de foco. */
  const voiceSuspendedRef = useRef(false);
  /** Quanto da última resposta já foi entregue ao alto-falante. */
  const voiceFedRef = useRef({ id: "", length: 0 });
  /** Uma nova fala está sendo enviada: não encerrar o turno ainda. */
  const voiceSendingRef = useRef(false);
  const voiceNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceSpeechRef = useRef<(text: string, interrupted: boolean) => void>(() => {});
  const listenerRef = useRef<Listener | null>(null);
  const voiceRepliesRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinnedRef = useRef(true);
  const scrollFrame = useRef<number | null>(null);

  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);

  const { messages, sendMessage, regenerate, status, error, clearError, stop, setMessages } = useChat({
    transport,
    onFinish: ({ message }) => {
      onMemoryChange();
      // O turno terminou de fato: libera o laço de voz mesmo que o status do
      // chat não tenha passado por "streaming" (resposta rápida/em cache).
      voiceSendingRef.current = false;
      // Leitura simples das respostas (modo voz tem o próprio alto-falante).
      if (voiceRepliesRef.current && !voiceOpenRef.current) {
        const text = messageText(message);
        if (text) void speak(text);
      }
    },
    onError: (err) => {
      voiceSendingRef.current = false;
      if (/subscription_required|402/i.test(err.message)) setBlocked(true);
      if (/daily_limit_reached|429/i.test(err.message)) setQuotaHit(true);
      if (/quota_unavailable/i.test(err.message)) setQuotaBroken(true);
    },
  });

  const busy = status === "submitted" || status === "streaming";
  const paywalled = !hasAccess || blocked;

  const lastAssistant = useMemo(
    () => [...messages].reverse().find((message) => message.role === "assistant"),
    [messages],
  );

  const lastUser = useMemo(
    () => [...messages].reverse().find((message) => message.role === "user"),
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

  // A preferência de voz é do aparelho (localStorage) e o botão só aparece
  // depois da hidratação, para não divergir do HTML gerado no servidor.
  useEffect(() => {
    setMounted(true);
    try {
      const enabled = window.localStorage.getItem(VOICE_KEY) === "on";
      setVoiceReplies(enabled);
      voiceRepliesRef.current = enabled;

      const barge = window.localStorage.getItem(VOICE_BARGE_KEY);
      setVoiceBargeIn(barge === null ? !isNativeApp() : barge === "on");
    } catch {
      // localStorage bloqueado
    }

    setVoicePrefs(loadVoicePrefs());

    return () => {
      voiceOpenRef.current = false;
      voiceSessionRef.current?.close();
      voiceSessionRef.current = null;
      if (voiceNoticeTimer.current) clearTimeout(voiceNoticeTimer.current);
      void stopSpeaking();
      void listenerRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    voiceOpenRef.current = voiceOpen;
  }, [voiceOpen]);

  // Lista do seletor: vozes neurais (sempre) + instaladas no aparelho. No Chrome
  // e no Safari a lista do sistema chega depois da primeira chamada, então
  // escutamos `voiceschanged` e tentamos de novo.
  useEffect(() => {
    if (!mounted) return;

    let alive = true;
    const refresh = () => {
      if (!alive) return;
      setVoices(listVoiceChoices(speechAvailable() ? listVoices() : []));
    };

    refresh();
    const synth = typeof window === "undefined" ? null : window.speechSynthesis;
    synth?.addEventListener?.("voiceschanged", refresh);
    const timer = setTimeout(refresh, 900);

    return () => {
      alive = false;
      clearTimeout(timer);
      synth?.removeEventListener?.("voiceschanged", refresh);
    };
  }, [mounted]);

  // PAUSA AUTOMÁTICA: com a aba/app em segundo plano a conversa para sozinha —
  // microfone fechado e alto-falante calado. Nada é ouvido nem falado sem a
  // pessoa estar vendo a tela; ao voltar, o microfone reabre.
  useEffect(() => {
    if (!mounted) return;

    const pause = () => {
      void stopSpeaking();
      if (!voiceOpenRef.current) return;
      voiceSuspendedRef.current = true;
      voiceSessionRef.current?.suspend();
    };

    const resume = () => {
      if (!voiceOpenRef.current || !voiceSuspendedRef.current) return;
      voiceSuspendedRef.current = false;
      voiceSessionRef.current?.resume();
      showVoiceNotice("Voltei. Pode continuar falando.");
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") pause();
      else resume();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", resume);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", resume);
    };
  }, [mounted]);

  // O laço de voz lê o estado atual do envio por ref (a sessão vive fora do React).
  useEffect(() => {
    voiceSpeechRef.current = (text, interrupted) => {
      const value = text.trim();
      const session = voiceSessionRef.current;

      if (!value) {
        session?.cancelTurn();
        return;
      }

      if (paywalled) {
        session?.cancelTurn();
        showVoiceNotice("Seu acesso está pausado: não dá para enviar agora.");
        return;
      }

      try {
        navigator.vibrate?.(12);
      } catch {
        // aparelho sem vibração
      }

      // Marca o turno ANTES de calar a voz: se o fim do alto-falante viesse
      // primeiro, ele reabria o microfone por um instante e o navegador podia
      // engolir o canal — a conversa parava de ouvir depois da 1ª mensagem.
      voiceSendingRef.current = true;
      session?.beginThinking();
      void stopSpeaking();
      setInput("");

      // Falou por cima: corta a geração antes de mandar a nova fala.
      if (interrupted) stop();

      const fire = async () => {
        try {
          await sendMessage({ text: value }, { body: { voice: true } });
        } catch {
          voiceSendingRef.current = false;
          session?.cancelTurn();
          showVoiceNotice("Não consegui enviar sua fala. Tente de novo.");
        }
      };

      if (interrupted) setTimeout(() => void fire(), 160);
      else void fire();
    };
  }, [paywalled, sendMessage, stop]);

  // MODO VOZ: o texto do agente vai para o alto-falante conforme chega.
  useEffect(() => {
    if (!voiceOpen) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;

    const full = messageText(last);
    const fed = voiceFedRef.current;
    if (fed.id !== last.id) {
      fed.id = last.id;
      fed.length = 0;
    }
    if (full.length <= fed.length) return;

    const delta = full.slice(fed.length);
    fed.length = full.length;
    voiceSessionRef.current?.pushAssistant(delta);
  }, [messages, voiceOpen]);

  // O stream terminou: fala o resto e volta a ouvir.
  useEffect(() => {
    if (!voiceOpen) return;
    const session = voiceSessionRef.current;
    if (!session) return;

    if (status === "submitted" || status === "streaming") {
      voiceSendingRef.current = false;
      return;
    }
    if (status === "ready") {
      if (voiceSendingRef.current) return;
      session.endAssistant();
      return;
    }
    if (status === "error") {
      voiceSendingRef.current = false;
      session.cancelTurn();
    }
  }, [status, voiceOpen]);

  useEffect(() => {
    voiceSessionRef.current?.setBargeIn(voiceBargeIn);
  }, [voiceBargeIn, voiceOpen]);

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
    // Se o agente estava falando, a nova mensagem interrompe a leitura.
    void stopSpeaking();
    sendMessage({ text: value });
    setInput("");
  }

  function newChat() {
    if (busy) stop();
    setMessages([]);
    setBlocked(false);
    setInput("");
    voiceFedRef.current = { id: "", length: 0 };
    voiceSendingRef.current = false;
    voiceSessionRef.current?.cancelTurn();
    inputRef.current?.focus();
  }

  /* -------------------------------------------------------------- *
   * Voz                                                             *
   * -------------------------------------------------------------- */

  function flashVoice(message: string) {
    setVoiceNote(message);
    setTimeout(() => setVoiceNote(null), 3400);
  }

  async function toggleListening() {
    if (listening) {
      await listenerRef.current?.stop();
      setListening(false);
      return;
    }

    if (busy || paywalled) return;
    if (!recognitionAvailable()) {
      flashVoice("Este navegador não reconhece voz. Use Chrome, Edge, Safari ou o app Android.");
      return;
    }

    // Criado a cada gravação para usar o estado atual da conversa.
    listenerRef.current = createListener({
      onPartial: (text) => setInput(text),
      onFinal: (text) => {
        setInput("");
        submit(text);
      },
      onError: (code) => {
        if (code === "not-allowed" || code === "permission_denied") {
          flashVoice("Libere o microfone para falar comigo.");
        } else if (code === "no-speech") {
          flashVoice("Não ouvi nada. Toque no microfone e fale de novo.");
        } else if (code !== "aborted") {
          flashVoice("Não deu para ouvir agora. Tente de novo.");
        }
      },
      onEnd: () => setListening(false),
    });

    setVoiceNote(null);
    setListening(true);
    await listenerRef.current.start();
  }

  async function toggleVoiceReplies() {
    const next = !voiceReplies;
    setVoiceReplies(next);
    voiceRepliesRef.current = next;
    try {
      window.localStorage.setItem(VOICE_KEY, next ? "on" : "off");
    } catch {
      // localStorage bloqueado: vale só nesta sessão
    }

    if (!next) {
      await stopSpeaking();
      return;
    }
    if (!speechAvailable()) flashVoice("Este aparelho não tem voz para leitura.");
  }

  /* -------------------------------------------------------------- *
   * Modo voz (conversa contínua)                                    *
   * -------------------------------------------------------------- */

  function showVoiceNotice(message: string) {
    setVoiceNotice(message);
    if (voiceNoticeTimer.current) clearTimeout(voiceNoticeTimer.current);
    voiceNoticeTimer.current = setTimeout(() => setVoiceNotice(null), 4200);
  }

  /** Voz e velocidade: vale na hora para a sessão e fica salvo no aparelho. */
  function updateVoicePrefs(next: VoicePrefs) {
    const prefs: VoicePrefs = {
      engine: next.engine === "device" ? "device" : "neural",
      neuralVoice: next.neuralVoice,
      voiceURI: next.voiceURI,
      rate: clampRate(next.rate),
    };
    setVoicePrefs(prefs);
    saveVoicePrefs(prefs);
    voiceSessionRef.current?.setVoicePrefs(prefs);
  }

  function openVoice() {
    if (voiceOpen || paywalled) return;
    if (!recognitionAvailable()) {
      flashVoice("Este navegador não reconhece voz. Use Chrome, Edge, Safari ou o app Android.");
      return;
    }

    // O ditado do compositor e o modo voz não disputam o microfone.
    if (listening) {
      void listenerRef.current?.stop();
      setListening(false);
    }
    void stopSpeaking();

    setVoiceError(null);
    setVoiceNotice(null);
    setVoicePartial("");
    setVoiceMuted(false);
    voiceSuspendedRef.current = false;
    // A conversa que já está na tela não é relida ao entrar no modo voz: quem
    // abre quer falar, não ouvir de novo a última resposta do agente.
    const previous = [...messages].reverse().find((item) => item.role === "assistant");
    voiceFedRef.current = previous
      ? { id: previous.id, length: messageText(previous).length }
      : { id: "", length: 0 };
    voiceSendingRef.current = false;

    const session = createVoiceSession({
      onPhase: (next) => {
        setVoicePhase(next);
        if (next !== "listening") setVoicePartial("");
      },
      onPartial: (text) => setVoicePartial(text),
      onUserSpeech: (text, interrupted) => voiceSpeechRef.current(text, interrupted),
      onInterruptRequest: () => stop(),
      onError: (message) => setVoiceError(message),
      onNotice: (message) => showVoiceNotice(message),
    });

    voiceSessionRef.current = session;
    session.setBargeIn(voiceBargeIn);
    session.setVoicePrefs(voicePrefs);
    setVoiceOpen(true);
    session.open();
  }

  function closeVoice() {
    voiceSessionRef.current?.close();
    voiceSessionRef.current = null;
    voiceFedRef.current = { id: "", length: 0 };
    voiceSendingRef.current = false;
    setVoiceOpen(false);
    setVoicePhase("off");
    setVoicePartial("");
    setVoiceError(null);
    setVoiceNotice(null);
    setVoiceMuted(false);
    voiceSuspendedRef.current = false;
    inputRef.current?.focus();
  }

  function toggleVoiceMute() {
    const next = !voiceMuted;
    setVoiceMuted(next);
    voiceSessionRef.current?.setMuted(next);
  }

  function toggleVoiceBargeIn() {
    const next = !voiceBargeIn;
    setVoiceBargeIn(next);
    voiceSessionRef.current?.setBargeIn(next);
    try {
      window.localStorage.setItem(VOICE_BARGE_KEY, next ? "on" : "off");
    } catch {
      // localStorage bloqueado: vale só nesta sessão
    }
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
              <span className="rounded border border-line/80 bg-surface px-1 py-px text-[8px] tracking-wider text-mist/60 uppercase">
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
          <span className="mr-1 hidden items-center gap-1 rounded-full border border-line/80 bg-surface px-2 py-0.5 text-[9px] tracking-wide text-mist/60 sm:inline-flex">
            <Sparkle className="h-2 w-2 text-accent-2" />
            agente · multi-ia
          </span>
          <HeaderButton
            label={copiedId ? "Copiado" : "Copiar última resposta"}
            onClick={() => lastAssistant && void copyMessage(lastAssistant.id, messageText(lastAssistant))}
            disabled={!messageText(lastAssistant)}
          >
            {copiedId ? <CheckIcon className="h-3.5 w-3.5 text-emerald-300" /> : <CopyIcon className="h-3.5 w-3.5" />}
          </HeaderButton>
          {mounted && recognitionAvailable() && (
            <HeaderButton
              label="Conversar por voz (mãos livres)"
              onClick={openVoice}
              disabled={paywalled}
            >
              <WaveIcon className="h-3.5 w-3.5" />
            </HeaderButton>
          )}
          <HeaderButton label="Nova conversa" onClick={newChat} disabled={messages.length === 0 && !busy}>
            <EraserIcon className="h-3.5 w-3.5" />
          </HeaderButton>
          {onOpenMap && (
            <HeaderButton label="Explorar mapa neural" onClick={onOpenMap}>
              <LayersIcon className="h-3.5 w-3.5" />
            </HeaderButton>
          )}
          {onToggleFull && (
            <HeaderButton
              label={fullHeight ? "Restaurar tamanho do agente" : "Ampliar agente"}
              onClick={onToggleFull}
            >
              {fullHeight ? (
                <CollapseIcon className="h-3.5 w-3.5" />
              ) : (
                <ExpandIcon className="h-3.5 w-3.5" />
              )}
            </HeaderButton>
          )}
          <HeaderButton label="Minimizar agente" onClick={onMinimize}>
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </HeaderButton>
        </div>
      </div>

      {/* Frota: mostra CADA chave de IA trabalhando no pedido, com animação
          própria. O avatar principal do agente continua igual. */}
      <div className="relative z-10 shrink-0 empty:hidden px-3 pt-2 sm:px-4">
        <AgentFleet active={busy && !paywalled} />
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
            <div className="toon-card relative overflow-hidden bg-panel/60 p-4">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(85%_130%_at_50%_-30%,rgba(217,70,239,0.16),transparent_70%)]"
              />
              <Sprinkle />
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
                  <p className="text-[13px] font-bold tracking-tight text-ink">
                    Converse. Eu lembro de tudo.
                  </p>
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
                    className="flex items-center gap-1.5 rounded-lg border-2 border-line/60 bg-surface px-2 py-1.5 text-[9.5px] text-mist"
                  >
                    <Heart className="h-2.5 w-2.5 text-accent-2/80" />
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-0.5 pb-1 text-[9.5px] tracking-[0.2em] text-mist/40 uppercase">
                <Rainbow className="h-4 w-7" />
                comece por aqui
              </div>
              {suggestions.map((suggestion, index) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="toon-pop group flex w-full items-center gap-2.5 rounded-xl border-2 border-line/70 bg-panel/50 px-3 py-2.5 text-left text-[11px] leading-relaxed text-mist hover:bg-surface hover:text-ink"
                >
                  <span className="font-mono text-[10px] text-mist/40 transition group-hover:text-accent-2">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1">{suggestion}</span>
                  <span className="text-mist/30 transition group-hover:translate-x-0.5 group-hover:text-mist">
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
                    <span className="h-1.5 w-1.5 rounded-full bg-ink-soft dot-pulse" />
                    <span className="h-1.5 w-1.5 rounded-full bg-ink-soft dot-pulse [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-ink-soft dot-pulse [animation-delay:300ms]" />
                  </span>
                  <span className="text-[11px] text-mist/50">pensando…</span>
                </div>
              </div>
            )}

            {error && !blocked && quotaBroken && (
              <div className="toon-bubble flex flex-col gap-2 rounded-xl bg-panel/80 px-3 py-2.5 text-[11px] text-mist sm:flex-row sm:items-center sm:justify-between">
                <p className="leading-relaxed">
                  <span className="text-ink">A cota diária está indisponível no servidor.</span> Para não
                  estourar o limite, as mensagens estão pausadas até o administrador conferir.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuotaBroken(false);
                    clearError?.();
                  }}
                  className="toon-btn shrink-0 self-start rounded-full bg-surface-2 px-3 py-1 text-[10.5px] font-semibold text-ink sm:self-auto"
                >
                  entendi
                </button>
              </div>
            )}

            {error && !blocked && !quotaBroken && quotaHit && (
              <div className="toon-bubble flex flex-col gap-2 rounded-xl bg-panel/80 px-3 py-2.5 text-[11px] text-mist sm:flex-row sm:items-center sm:justify-between">
                <p className="leading-relaxed">
                  <span className="text-ink">Limite diário de mensagens atingido.</span> O contador zera à
                  meia-noite (UTC). Se precisar de mais hoje, fale com o administrador.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuotaHit(false);
                    clearError?.();
                  }}
                  className="toon-btn shrink-0 self-start rounded-full bg-surface-2 px-3 py-1 text-[10.5px] font-semibold text-ink sm:self-auto"
                >
                  entendi
                </button>
              </div>
            )}

            {error && !blocked && !quotaHit && !quotaBroken && (
              <div className="toon-bubble flex flex-col gap-2 rounded-xl bg-panel/80 px-3 py-2.5 text-[11px] text-mist sm:flex-row sm:items-center sm:justify-between">
                <p className="leading-relaxed">
                  <span className="text-ink">O agente deu uma pausa pra respirar.</span> As chaves de IA
                  estão no limite agora — a fila já está sendo reorganizada.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    clearError?.();
                    void regenerate?.();
                  }}
                  disabled={busy}
                  className="toon-btn shrink-0 self-start rounded-full bg-surface-2 px-3 py-1 text-[10.5px] font-semibold text-ink disabled:opacity-40 sm:self-auto"
                >
                  tentar de novo
                </button>
              </div>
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
                  className="toon-btn flex shrink-0 items-center gap-1.5 rounded-full bg-panel/60 px-2.5 py-1 text-[10px] font-medium text-mist hover:text-ink disabled:pointer-events-none disabled:opacity-40"
                >
                  <SparkIcon className="h-3 w-3 text-accent-2/70" />
                  {tool.label}
                </button>
              ))}
            </div>

            <div className="toon-input flex items-end gap-2 rounded-2xl bg-panel/90 p-2 pl-3 backdrop-blur">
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
              {mounted && recognitionAvailable() && (
                <button
                  type="button"
                  onClick={() => void toggleListening()}
                  disabled={paywalled}
                  aria-label={listening ? "Parar de ouvir" : "Falar com o agente"}
                  title={listening ? "Parar de ouvir" : "Falar (sua voz vira mensagem)"}
                  className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-30 ${
                    listening
                      ? "border-red-400/70 bg-red-500/20 text-red-200"
                      : "border-line bg-surface-2 text-mist hover:border-line-bright hover:text-ink"
                  }`}
                >
                  {listening && (
                    <span aria-hidden className="absolute inset-0 animate-ping rounded-xl border border-red-400/40" />
                  )}
                  <MicIcon className="h-3.5 w-3.5" />
                </button>
              )}
              {mounted && speechAvailable() && (
                <button
                  type="button"
                  onClick={() => void toggleVoiceReplies()}
                  aria-pressed={voiceReplies}
                  aria-label={voiceReplies ? "Parar de ler respostas" : "Ler respostas em voz alta"}
                  title={voiceReplies ? "Leitura em voz alta ligada" : "Ler respostas em voz alta"}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition ${
                    voiceReplies
                      ? "border-accent-2/60 bg-accent-2/15 text-accent-2"
                      : "border-line bg-surface-2 text-mist hover:border-line-bright hover:text-ink"
                  }`}
                >
                  {voiceReplies ? <SpeakerIcon className="h-3.5 w-3.5" /> : <SpeakerOffIcon className="h-3.5 w-3.5" />}
                </button>
              )}
              {busy ? (
                <button
                  type="button"
                  onClick={() => stop()}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-mist transition hover:border-line-bright hover:text-ink"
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
                  className="toon-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0ea5e9] to-[#7c3aed] text-white disabled:opacity-30"
                >
                  <SendIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {voiceNote && (
              <p className="mt-1.5 px-1 text-[10px] leading-relaxed text-amber-200/90">{voiceNote}</p>
            )}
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

      <VoiceMode
        open={voiceOpen}
        phase={voicePhase}
        partial={voicePartial}
        lastUserText={messageText(lastUser)}
        assistantText={messageText(lastAssistant)}
        muted={voiceMuted}
        bargeIn={voiceBargeIn}
        voices={voices}
        selection={selectionValue(voicePrefs)}
        rate={voicePrefs.rate}
        error={voiceError}
        notice={voiceNotice}
        region={region}
        onClose={closeVoice}
        onToggleMute={toggleVoiceMute}
        onToggleBargeIn={toggleVoiceBargeIn}
        onVoiceChange={(selection) => updateVoicePrefs(applySelection(selection, voicePrefs))}
        onToggleEngine={() =>
          updateVoicePrefs({
            ...voicePrefs,
            engine: voicePrefs.engine === "neural" ? "device" : "neural",
          })
        }
        onRateChange={(rate) => updateVoicePrefs({ ...voicePrefs, rate })}
        onInterrupt={() => voiceSessionRef.current?.interrupt()}
        onRetry={() => {
          setVoiceError(null);
          voiceSessionRef.current?.retry();
        }}
      />
    </div>
  );
}
