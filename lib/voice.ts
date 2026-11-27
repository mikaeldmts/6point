"use client";

/**
 * VOZ — fala e escuta, sem serviço pago e sem chave de API.
 *
 * Duas implementações atrás da mesma interface:
 *
 * - **Web/PWA**: Web Speech API do próprio navegador
 *   (`SpeechRecognition` para ouvir, `speechSynthesis` para falar). Chrome,
 *   Edge e Safari suportam; Firefox não ouve (o botão de microfone fica oculto).
 * - **App Android (Capacitor)**: os plugins nativos `speech-recognition`
 *   (SpeechRecognizer do Android, com permissão de microfone) e `text-to-speech`
 *   (motor de voz do aparelho). O WebView do Android não implementa a Web
 *   Speech API — por isso os plugins.
 *
 * O texto que o usuário fala vira mensagem normal do chat; o que o agente
 * escreve é lido em voz alta. Nenhuma chamada extra de IA acontece por causa
 * da voz: o custo de API é exatamente o mesmo da conversa digitada.
 */

import { Capacitor } from "@capacitor/core";

export function isNativeApp() {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

/* ---------------------------------------------------------------- *
 * Reconhecimento de fala (falar → texto)                           *
 * ---------------------------------------------------------------- */

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechResultEventLike = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
};

function webRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** O aparelho/navegador consegue ouvir? */
export function recognitionAvailable() {
  if (typeof window === "undefined") return false;
  return isNativeApp() || webRecognitionCtor() !== null;
}

export type RecognitionOptions = {
  lang?: string;
  /** Texto parcial enquanto a pessoa fala (para mostrar ao vivo). */
  onPartial?: (text: string) => void;
  /** Frase final reconhecida. */
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
};

export type Listener = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

/** Cria um "ouvinte" para a plataforma atual. */
export function createListener(options: RecognitionOptions): Listener {
  const lang = options.lang ?? "pt-BR";

  if (isNativeApp()) {
    let stopRequested = false;
    let best = "";
    let listening = false;

    async function ensurePermission() {
      const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
      const status = await SpeechRecognition.checkPermissions();
      if (status.speechRecognition !== "granted") {
        const asked = await SpeechRecognition.requestPermissions();
        if (asked.speechRecognition !== "granted") {
          throw new Error("permission_denied");
        }
      }
      return SpeechRecognition;
    }

    return {
      async start() {
        try {
          const SpeechRecognition = await ensurePermission();
          const { available } = await SpeechRecognition.available();
          if (!available) throw new Error("unavailable");

          best = "";
          stopRequested = false;
          listening = true;

          await SpeechRecognition.removeAllListeners();

          await SpeechRecognition.addListener("partialResults", (data) => {
            const text = (data as { matches?: string[] }).matches?.[0];
            if (text) {
              // No Android o plugin só entrega o acumulado; guardamos o maior.
              if (text.length >= best.length) best = text;
              options.onPartial?.(text);
            }
          });

          await SpeechRecognition.addListener("listeningState", (data) => {
            const status = (data as { status?: string }).status;
            if (status !== "stopped") return;
            listening = false;
            if (best.trim() && !stopRequested) options.onFinal(best.trim());
            stopRequested = false;
            options.onEnd?.();
          });

          await SpeechRecognition.start({
            language: lang,
            maxResults: 1,
            partialResults: true,
            popup: false,
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : "error";
          options.onError?.(reason);
          options.onEnd?.();
        }
      },
      async stop() {
        if (!listening) return;
        stopRequested = true;
        try {
          const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
          await SpeechRecognition.stop();
        } catch {
          // já parou
        }
      },
    };
  }

  // ---- Web Speech API ----
  const Recognition = webRecognitionCtor();

  if (!Recognition) {
    const unsupported = async () => {
      options.onError?.("unsupported");
      options.onEnd?.();
    };
    return { start: unsupported, stop: async () => {} };
  }

  let recognition: SpeechRecognitionLike | null = null;
  let finalText = "";

  return {
    async start() {
      try {
        recognition?.abort();
      } catch {
        // ignore
      }

      finalText = "";
      const instance = new Recognition();
      recognition = instance;
      instance.lang = lang;
      instance.continuous = false;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onresult = (event) => {
        let interim = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result[0]?.transcript ?? "";
          if (result.isFinal) finalText += `${transcript} `;
          else interim += transcript;
        }
        const preview = `${finalText} ${interim}`.trim();
        if (preview) options.onPartial?.(preview);
      };

      instance.onerror = (event) => {
        const code = event.error ?? "error";
        // "aborted" acontece quando o próprio usuário para: não é erro.
        if (code !== "aborted") options.onError?.(code);
      };

      instance.onend = () => {
        const text = finalText.trim();
        recognition = null;
        if (text) options.onFinal(text);
        options.onEnd?.();
      };

      try {
        instance.start();
      } catch (error) {
        options.onError?.(error instanceof Error ? error.message : "start_failed");
        options.onEnd?.();
      }
    },
    async stop() {
      try {
        // `stop` entrega o que já foi ouvido; `abort` descartaria.
        recognition?.stop();
      } catch {
        // ignore
      }
    },
  };
}

/* ---------------------------------------------------------------- *
 * Síntese de fala (texto → fala)                                   *
 * ---------------------------------------------------------------- */

export function speechAvailable() {
  if (typeof window === "undefined") return false;
  return isNativeApp() || "speechSynthesis" in window;
}

/**
 * Emojis, bandeiras, tons de pele e símbolos decorativos.
 *
 * O motor de voz não ignora esses caracteres: ele lê o NOME do emoji no meio da
 * frase ("carinha sorrindo", "foguete", "levantar a mão"). Por isso eles saem
 * do texto antes de ir para o alto-falante.
 */
const EMOJI_PATTERN =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3\u2B00-\u2BFF]/gu;

/** Remove emojis e símbolos que a voz leria em voz alta. */
export function stripEmoji(text: string) {
  return text.replace(EMOJI_PATTERN, " ");
}

/** Remove markdown e encurta o texto: ler tabela, código e link não faz sentido. */
export function cleanForSpeech(text: string, maxLength = 1200) {
  const plain = stripEmoji(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (plain.length <= maxLength) return plain;

  // Corta no fim de uma frase, não no meio de uma palavra.
  const slice = plain.slice(0, maxLength);
  const lastStop = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  return (lastStop > maxLength * 0.5 ? slice.slice(0, lastStop + 1) : slice).trim();
}

/** Idioma usado em toda a voz do app. */
export const VOICE_LANG = "pt-BR";

/* ---------------------------------------------------------------- *
 * Preferências de voz (voz e velocidade)                           *
 * ---------------------------------------------------------------- */

/** Faixa de velocidade aceita (o motor de voz distorce fora dela). */
export const VOICE_RATE_MIN = 0.6;
export const VOICE_RATE_MAX = 1.8;
export const VOICE_RATE_DEFAULT = 1.05;

/** Voz e velocidade escolhidas pelo usuário — ficam no aparelho. */
export type VoicePrefs = {
  /** `SpeechSynthesisVoice.voiceURI`; `null` = voz padrão do sistema. */
  voiceURI: string | null;
  /** Multiplicador de velocidade (1 = normal). */
  rate: number;
};

/** Preferência usada antes de o usuário escolher (e quando o storage falha). */
export function defaultVoicePrefs(): VoicePrefs {
  return { voiceURI: null, rate: isNativeApp() ? 1 : VOICE_RATE_DEFAULT };
}

export function clampRate(rate: number) {
  if (!Number.isFinite(rate)) return VOICE_RATE_DEFAULT;
  return Math.min(VOICE_RATE_MAX, Math.max(VOICE_RATE_MIN, Math.round(rate * 100) / 100));
}

const VOICE_PREFS_KEY = "6point:voice-prefs";

/** Lê a preferência salva neste aparelho. Nunca lança. */
export function loadVoicePrefs(): VoicePrefs {
  const fallback = defaultVoicePrefs();
  if (typeof window === "undefined") return fallback;

  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
    return {
      voiceURI: typeof parsed.voiceURI === "string" && parsed.voiceURI ? parsed.voiceURI : null,
      rate: typeof parsed.rate === "number" ? clampRate(parsed.rate) : fallback.rate,
    };
  } catch {
    return fallback;
  }
}

/** Salva a preferência neste aparelho (sem quebrar quando o storage é bloqueado). */
export function saveVoicePrefs(prefs: VoicePrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      VOICE_PREFS_KEY,
      JSON.stringify({ voiceURI: prefs.voiceURI, rate: clampRate(prefs.rate) }),
    );
  } catch {
    // localStorage bloqueado: vale só nesta sessão
  }
}

export type VoiceOption = { uri: string; name: string; lang: string };

/**
 * Vozes instaladas, com as do idioma do app na frente.
 *
 * A lista chega vazia na primeira chamada em vários navegadores — quem usa deve
 * ouvir `speechSynthesis.onvoiceschanged` e chamar de novo.
 */
export function listVoices(lang = VOICE_LANG): VoiceOption[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];

  try {
    const base = lang.slice(0, 2).toLowerCase();
    const voices = window.speechSynthesis.getVoices();
    const rank = (item: SpeechSynthesisVoice) => {
      const code = (item.lang || "").toLowerCase();
      if (code === lang.toLowerCase()) return 0;
      if (code.startsWith(base)) return 1;
      if (code.startsWith("en")) return 2;
      return 3;
    };

    return voices
      .map((voice, index) => ({ voice, index }))
      .sort((a, b) => rank(a.voice) - rank(b.voice) || a.index - b.index)
      .map(({ voice }) => ({ uri: voice.voiceURI, name: voice.name, lang: voice.lang }));
  } catch {
    return [];
  }
}

/**
 * Resolve a voz a usar: a escolhida pelo usuário ou a melhor instalada para o
 * idioma. Se a voz salva sumiu (app atualizado, idioma removido), cai na padrão.
 */
function resolveVoice(synth: SpeechSynthesis, lang: string, voiceURI?: string | null) {
  try {
    const voices = synth.getVoices();
    if (voiceURI) {
      const chosen = voices.find((item) => item.voiceURI === voiceURI);
      if (chosen) return chosen;
    }
    return (
      voices.find((item) => item.lang === lang) ??
      voices.find((item) => item.lang?.toLowerCase().startsWith(lang.slice(0, 2))) ??
      null
    );
  } catch {
    return null;
  }
}

export async function speak(
  text: string,
  options: { rate?: number; voiceURI?: string | null } = {},
) {
  const content = cleanForSpeech(text);
  if (!content) return;

  const prefs = loadVoicePrefs();
  const rate = clampRate(options.rate ?? prefs.rate);
  const voiceURI = options.voiceURI ?? prefs.voiceURI;

  if (isNativeApp()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop();
      await TextToSpeech.speak({
        text: content,
        lang: "pt-BR",
        rate,
        pitch: 1.0,
        volume: 1.0,
        category: "ambient",
      });
    } catch {
      // motor de voz indisponível no aparelho
    }
    return;
  }

  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

  const synth = window.speechSynthesis;
  synth.cancel();

  const utterance = new SpeechSynthesisUtterance(content);
  utterance.lang = VOICE_LANG;
  utterance.rate = rate;
  utterance.pitch = 1;

  const voice = resolveVoice(synth, VOICE_LANG, voiceURI);
  if (voice) utterance.voice = voice;

  synth.speak(utterance);
}

export async function stopSpeaking() {
  if (typeof window === "undefined") return;

  if (isNativeApp()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop();
    } catch {
      // ignore
    }
    return;
  }

  try {
    window.speechSynthesis?.cancel();
  } catch {
    // ignore
  }
}

/* ---------------------------------------------------------------- *
 * Fala incremental (modo conversa)                                *
 * ---------------------------------------------------------------- */

/**
 * MODO CONVERSA — o que separa o ditado de uma conversa de verdade.
 *
 * `speak()` fala um texto inteiro de uma vez: serve para ler a resposta depois
 * de pronta, mas numa conversa a pessoa esperaria a resposta completa antes de
 * ouvir a primeira palavra. O `Speaker` abaixo recebe o texto em pedaços (como
 * o stream do agente entrega) e fala assim que uma frase fecha, mantendo o
 * restante em buffer. Também dá para cortar no meio (o usuário falou por cima).
 */
export type Speaker = {
  /** Texto novo do agente; frases completas já vão para a fila de fala. */
  feed: (delta: string) => void;
  /** Fala o que sobrou no buffer (fim da resposta). */
  flush: () => void;
  /** Corta a fala e limpa a fila. */
  cancel: () => void;
  /** Libera o áudio no primeiro gesto (iOS/Safari exige). */
  prime: () => void;
  /** Ainda existe texto na fila ou no buffer. */
  busy: () => boolean;
  /** Troca voz/velocidade: vale para os próximos pedaços já enfileirados. */
  setOptions: (next: { rate?: number; voiceURI?: string | null }) => void;
};

export type SpeakerOptions = {
  lang?: string;
  rate?: number;
  /** Voz escolhida pelo usuário (web); `null` = melhor voz do idioma. */
  voiceURI?: string | null;
  /** Começou a sair som. */
  onStart?: () => void;
  /** A fila esvaziou sozinha (não é chamado em `cancel`). */
  onIdle?: () => void;
  /** Trecho enviado ao alto-falante: usado para ignorar o eco no microfone. */
  onChunk?: (text: string) => void;
};

/** Pedaço máximo de cada utterance (Chrome corta falas longas). */
const SPEECH_CHUNK = 220;

/** Separa um texto longo em pedaços que o motor de voz não corta. */
function splitForSpeech(text: string): string[] {
  const chunks: string[] = [];
  let rest = text.trim();

  while (rest.length > SPEECH_CHUNK) {
    const window = rest.slice(0, SPEECH_CHUNK);
    const cut = Math.max(
      window.lastIndexOf(". "),
      window.lastIndexOf("! "),
      window.lastIndexOf("? "),
      window.lastIndexOf("; "),
      window.lastIndexOf(", "),
      window.lastIndexOf(" "),
    );
    const at = cut > SPEECH_CHUNK * 0.35 ? cut + 1 : SPEECH_CHUNK;
    const piece = rest.slice(0, at).trim();
    if (piece) chunks.push(piece);
    rest = rest.slice(at).trim();
  }

  if (rest) chunks.push(rest);
  return chunks;
}

/**
 * Separa o texto incremental em "pronto para falar" e "ainda incompleto".
 * Só fecha em pontuação seguida de espaço ou em quebra de parágrafo, para não
 * falar meia frase enquanto o modelo ainda está escrevendo.
 */
function takeReady(buffer: string): { ready: string; rest: string } {
  const boundary = /[.!?…][)"'”’\]]*\s+/g;
  let end = 0;
  let match: RegExpExecArray | null;

  while ((match = boundary.exec(buffer)) !== null) {
    end = match.index + match[0].length;
  }

  const paragraph = buffer.lastIndexOf("\n\n");
  if (paragraph >= 0) end = Math.max(end, paragraph + 2);

  // Texto sem pontuação (lista, fala corrida): solta no último espaço.
  if (end === 0 && buffer.length > SPEECH_CHUNK * 1.6) {
    const cut = buffer.lastIndexOf(" ", SPEECH_CHUNK);
    if (cut > SPEECH_CHUNK * 0.5) end = cut;
  }

  if (end <= 0) return { ready: "", rest: buffer };
  return { ready: buffer.slice(0, end), rest: buffer.slice(end) };
}

export function createSpeaker(options: SpeakerOptions = {}): Speaker {
  const lang = options.lang ?? VOICE_LANG;
  const prefs = loadVoicePrefs();
  // Voz e velocidade mudam sem recriar o alto-falante (o usuário ajusta na tela
  // do modo voz no meio da conversa).
  let rate = clampRate(options.rate ?? prefs.rate);
  let voiceURI = options.voiceURI ?? prefs.voiceURI;
  const native = isNativeApp();
  const available = speechAvailable();

  let buffer = "";
  let queue: string[] = [];
  /** Fila ativa: alguma coisa foi falada e ainda não terminou. */
  let active = false;
  /** Um pedaço está em reprodução (web: utterance; nativo: await do plugin). */
  let inflight = false;
  /** Token de cancelamento: callbacks de fala antiga são ignorados. */
  let token = 0;
  let current: SpeechSynthesisUtterance | null = null;
  let watchdog: ReturnType<typeof setInterval> | null = null;
  let silentTicks = 0;

  function stopWatchdog() {
    if (watchdog) {
      clearInterval(watchdog);
      watchdog = null;
    }
  }

  function finish() {
    stopWatchdog();
    current = null;
    inflight = false;
    if (!active) return;
    active = false;
    options.onIdle?.();
  }

  function advance() {
    inflight = false;
    current = null;
    silentTicks = 0;
    pump();
  }

  function startWatchdog() {
    if (watchdog) return;
    watchdog = setInterval(() => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const synth = window.speechSynthesis;
      try {
        // Alguns navegadores pausam a síntese com a aba em segundo plano.
        if (synth.paused) synth.resume();
        if (!current) return;
        if (!synth.speaking && !synth.pending) {
          silentTicks += 1;
          // `onend` perdido (bug conhecido do Chrome): segue depois de 3 s parado.
          if (silentTicks >= 3) {
            silentTicks = 0;
            const stuck = current;
            current = null;
            void stuck;
            inflight = false;
            pump();
          }
        } else {
          silentTicks = 0;
        }
      } catch {
        stopWatchdog();
      }
    }, 1200);
  }

  async function speakNative(text: string, at: number) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      if (at !== token) return;
      await TextToSpeech.speak({
        text,
        lang,
        rate,
        pitch: 1,
        volume: 1,
        category: "ambient",
      });
    } catch {
      // motor de voz indisponível: a conversa continua por texto
    }
    if (at !== token) return;
    advance();
  }

  function speakWeb(text: string, at: number) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      advance();
      return;
    }
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = 1;
    const voice = resolveVoice(synth, lang, voiceURI);
    if (voice) utterance.voice = voice;

    utterance.onend = () => {
      if (at === token) advance();
    };
    utterance.onerror = () => {
      if (at === token) advance();
    };

    current = utterance;
    silentTicks = 0;
    try {
      synth.speak(utterance);
    } catch {
      advance();
      return;
    }
    startWatchdog();
  }

  function pump() {
    if (queue.length === 0) {
      finish();
      return;
    }

    const text = queue.shift();
    if (!text) {
      pump();
      return;
    }

    const at = token;
    inflight = true;
    options.onChunk?.(text);
    if (!active) {
      active = true;
      options.onStart?.();
    }

    if (!available) {
      advance();
      return;
    }

    if (native) {
      void speakNative(text, at);
      return;
    }

    speakWeb(text, at);
  }

  function enqueue(raw: string) {
    const plain = cleanForSpeech(raw, 6000);
    if (!plain) return;
    for (const piece of splitForSpeech(plain)) queue.push(piece);
  }

  function ensurePlaying() {
    if (inflight || queue.length === 0) return;
    // `pump` só é seguro sem utterance em andamento: a fila é sequencial.
    if (native || !current) pump();
  }

  return {
    feed(delta: string) {
      if (!delta) return;
      buffer += delta;
      const { ready, rest } = takeReady(buffer);
      buffer = rest;
      if (!ready) return;
      enqueue(ready);
      ensurePlaying();
    },
    flush() {
      const pending = buffer;
      buffer = "";
      if (pending.trim()) enqueue(pending);
      if (queue.length > 0) ensurePlaying();
      else if (!inflight) finish();
    },
    cancel() {
      token += 1;
      queue = [];
      buffer = "";
      active = false;
      inflight = false;
      current = null;
      silentTicks = 0;
      stopWatchdog();

      if (native) {
        void import("@capacitor-community/text-to-speech")
          .then(({ TextToSpeech }) => TextToSpeech.stop())
          .catch(() => {});
        return;
      }

      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    },
    prime() {
      if (native || typeof window === "undefined" || !("speechSynthesis" in window)) return;
      try {
        const synth = window.speechSynthesis;
        // Popula a lista de vozes e destrava o áudio no primeiro gesto (iOS).
        synth.getVoices();
        const unlock = new SpeechSynthesisUtterance(" ");
        unlock.lang = lang;
        unlock.volume = 0;
        unlock.rate = 2;
        synth.speak(unlock);
      } catch {
        // ignore
      }
    },
    busy() {
      return active || inflight || queue.length > 0 || buffer.trim().length > 0;
    },
    setOptions(next) {
      if (typeof next.rate === "number") rate = clampRate(next.rate);
      if (next.voiceURI !== undefined) voiceURI = next.voiceURI;
    },
  };
}

/* ---------------------------------------------------------------- *
 * Comparação de fala (eco do próprio alto-falante, comandos)        *
 * ---------------------------------------------------------------- */

/** Texto sem acento, sem pontuação e em minúsculas, para comparar falas. */
export function normalizeSpeech(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "para",
  "pare",
  "parar",
  "silencio",
  "silencia",
  "cala",
  "cale",
  "calar",
  "chega",
  "espera",
  "espere",
  "pausa",
  "pausar",
  "stop",
]);

/** Palavras que podem acompanhar um pedido de silêncio ("para um pouco"). */
const STOP_FILLERS = new Set([
  "a",
  "ai",
  "agora",
  "apenas",
  "boca",
  "de",
  "falar",
  "favor",
  "ja",
  "ok",
  "por",
  "pouco",
  "so",
  "ta",
  "tudo",
  "um",
]);

/** "para", "silêncio", "cala a boca" — pedido para calar sem virar mensagem. */
export function isStopCommand(text: string) {
  const words = normalizeSpeech(text).split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 5) return false;
  // Só a primeira palavra manda: "para mim, isso…" é fala, não comando.
  if (!STOP_WORDS.has(words[0])) return false;
  return words.slice(1).every((word) => STOP_FILLERS.has(word));
}

/**
 * O microfone está ouvindo o próprio alto-falante? Compara o que foi ouvido com
 * o que o agente acabou de falar e descarta quando é a mesma coisa.
 */
export function looksLikeEcho(heard: string, spoken: string[]) {
  const captured = normalizeSpeech(heard);
  if (!captured) return true;

  const heardWords = captured.split(" ").filter(Boolean);

  for (const item of spoken) {
    const said = normalizeSpeech(item);
    if (!said) continue;
    if (said === captured || said.includes(captured) || captured.includes(said)) return true;

    const saidWords = new Set(said.split(" "));
    const shared = heardWords.filter((word) => saidWords.has(word)).length;
    if (heardWords.length >= 3 && shared / heardWords.length >= 0.7) return true;
  }

  return false;
}

