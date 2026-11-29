"use client";

/**
 * VOZ — fala e escuta, sem serviço pago e sem chave de API.
 *
 * **Ouvir (fala → texto)**
 *
 * - **Web/PWA**: Web Speech API do próprio navegador (`SpeechRecognition`).
 *   Chrome, Edge e Safari suportam; Firefox não ouve (o microfone fica oculto).
 * - **App Android (Capacitor)**: plugin nativo `speech-recognition`
 *   (SpeechRecognizer do Android, com permissão de microfone). O WebView do
 *   Android não implementa a Web Speech API — por isso o plugin.
 *
 * **Falar (texto → voz)** — dois motores, por ordem de qualidade:
 *
 * - **Neural (padrão)**: `/api/voice/tts` sintetiza o texto em MP3 com as vozes
 *   neurais gratuitas da Microsoft (as mesmas do "Ler em voz alta" do Edge).
 *   É a voz moderna: entonação natural, sem robô. O áudio é tocado aqui no
 *   cliente e sobra pouco para o alto-falante.
 * - **Aparelho (reserva)**: `speechSynthesis` no navegador ou o plugin nativo
 *   `text-to-speech` no Android. Funciona offline, mas soa mais mecânica — é o
 *   que assume quando a voz neural não está disponível (sem rede/endpoint fora).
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
  /** Motor de fala: neural (online, natural) ou o do aparelho (offline). */
  engine: "neural" | "device";
  /**
   * Voz neural escolhida (id tipo `pt-BR-FranciscaNeural`).
   * A lista vive aqui no cliente; o servidor valida em `lib/edge-tts.ts`.
   */
  neuralVoice: string;
  /** `SpeechSynthesisVoice.voiceURI`; `null` = voz padrão do sistema. */
  voiceURI: string | null;
  /** Multiplicador de velocidade (1 = normal). */
  rate: number;
};

/** Voz neural padrão: feminina, brasileira, entonação natural. */
export const DEFAULT_NEURAL_VOICE = "pt-BR-FranciscaNeural";

/**
 * Vozes neurais oferecidas na tela de voz (as mesmas aceitas pelo servidor em
 * `lib/edge-tts.ts` — mantenha as duas listas iguais).
 */
export const NEURAL_VOICES: VoiceOption[] = [
  {
    uri: "neural:pt-BR-FranciscaNeural",
    name: "Francisca · neural",
    lang: "pt-BR",
    kind: "neural",
  },
  {
    uri: "neural:pt-BR-ThalitaMultilingualNeural",
    name: "Thalita · neural",
    lang: "pt-BR",
    kind: "neural",
  },
  {
    uri: "neural:pt-BR-AntonioNeural",
    name: "Antônio · neural",
    lang: "pt-BR",
    kind: "neural",
  },
];

/** Preferência usada antes de o usuário escolher (e quando o storage falha). */
export function defaultVoicePrefs(): VoicePrefs {
  return {
    engine: "neural",
    neuralVoice: DEFAULT_NEURAL_VOICE,
    voiceURI: null,
    rate: isNativeApp() ? 1 : VOICE_RATE_DEFAULT,
  };
}

/** Valor do seletor de voz: `neural:<id>` ou o `voiceURI` do aparelho. */
export function selectionValue(prefs: VoicePrefs) {
  return prefs.engine === "neural" ? `neural:${prefs.neuralVoice}` : prefs.voiceURI ?? "";
}

/** Traduz a escolha do seletor de volta para as preferências. */
export function applySelection(value: string, prefs: VoicePrefs): VoicePrefs {
  if (value.startsWith("neural:")) {
    return { ...prefs, engine: "neural", neuralVoice: value.slice("neural:".length) };
  }
  return { ...prefs, engine: "device", voiceURI: value || null };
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
    // Preferência antiga (só voz do aparelho) vira neural: a voz melhora sem o
    // usuário ter de mexer em nada.
    const engine = parsed.engine === "device" ? "device" : "neural";
    return {
      engine,
      neuralVoice:
        typeof parsed.neuralVoice === "string" && parsed.neuralVoice
          ? parsed.neuralVoice
          : fallback.neuralVoice,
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
      JSON.stringify({
        engine: prefs.engine === "device" ? "device" : "neural",
        neuralVoice: prefs.neuralVoice || DEFAULT_NEURAL_VOICE,
        voiceURI: prefs.voiceURI,
        rate: clampRate(prefs.rate),
      }),
    );
  } catch {
    // localStorage bloqueado: vale só nesta sessão
  }
}

export type VoiceOption = {
  uri: string;
  name: string;
  lang: string;
  /** `neural` = voz online do servidor; `device` = motor do aparelho. */
  kind?: "neural" | "device";
};

/** Lista do seletor: as vozes neurais primeiro, depois as instaladas. */
export function listVoiceChoices(deviceVoices = listVoices()): VoiceOption[] {
  return [...NEURAL_VOICES, ...deviceVoices.map((voice) => ({ ...voice, kind: "device" as const }))];
}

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

/* ---------------------------------------------------------------- *
 * Voz neural (MP3 do servidor, vozes da Microsoft)                 *
 * ---------------------------------------------------------------- */

/**
 * Parada do alto-falante do modo conversa. `stopSpeaking` precisa calar quem
 * está falando (o usuário mandou outra mensagem, fechou a tela…), mas quem
 * sabe limpar fila/áudio é o `Speaker`: ele registra aqui o próprio corte.
 */
let activeSpeakerStop: (() => void) | null = null;

/** Elemento de áudio reaproveitado: criado no primeiro toque (iOS exige). */
let sharedAudio: HTMLAudioElement | null = null;
/** URL do último MP3 tocado, para liberar a memória. */
let sharedAudioUrl: string | null = null;

/**
 * O elemento de áudio nasce no gesto do usuário (`prime`): o iOS só libera
 * som de um elemento que já existia quando a pessoa tocou na tela.
 */
function audioElement() {
  if (typeof window === "undefined") return null;
  if (!sharedAudio) {
    try {
      sharedAudio = new Audio();
      sharedAudio.preload = "auto";
      sharedAudio.setAttribute("playsinline", "true");
    } catch {
      return null;
    }
  }
  return sharedAudio;
}

function releaseAudioUrl() {
  if (!sharedAudioUrl) return;
  try {
    URL.revokeObjectURL(sharedAudioUrl);
  } catch {
    // ignore
  }
  sharedAudioUrl = null;
}

type NeuralClip = { url: string; revoke: () => void };

type NeuralSettings = { voice: string; rate: number };

/** Limite de texto por requisição (o mesmo de `app/api/voice/tts/route.ts`). */
const NEURAL_CLIP_MAX = 900;
/** Nada de requisição pendurada para sempre se a rede engasgar. */
const NEURAL_FETCH_TIMEOUT = 15_000;

/**
 * Pede o MP3 ao servidor. Sem chave de API, sem custo por caractere.
 *
 * Sempre com prazo: uma conexão que não responde não pode deixar a conversa
 * muda esperando um `fetch` que nunca volta.
 */
async function fetchNeuralClip(
  text: string,
  settings: NeuralSettings,
  signal?: AbortSignal,
): Promise<NeuralClip> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, NEURAL_FETCH_TIMEOUT);
  if (signal) {
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort);
  }

  try {
    const response = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: text.slice(0, NEURAL_CLIP_MAX),
        voice: settings.voice,
        rate: settings.rate,
      }),
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`neural_${response.status}`);

    const blob = await response.blob();
    if (blob.size === 0) throw new Error("neural_empty");

    const url = URL.createObjectURL(blob);
    return { url, revoke: () => URL.revokeObjectURL(url) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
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
  options: { rate?: number; voiceURI?: string | null; engine?: "neural" | "device"; neuralVoice?: string } = {},
) {
  const content = cleanForSpeech(text);
  if (!content) return;

  const prefs = loadVoicePrefs();
  const rate = clampRate(options.rate ?? prefs.rate);
  const voiceURI = options.voiceURI ?? prefs.voiceURI;
  const engine = options.engine ?? prefs.engine;
  const neuralVoice = options.neuralVoice ?? prefs.neuralVoice;

  if (engine === "neural") {
    // O motor do aparelho não pode continuar falando por baixo do MP3.
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    const played = await playNeuralText(content, { voice: neuralVoice, rate });
    if (played) return;
    // Sem voz neural (rede/endpoint): segue na voz do aparelho.
  }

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

  // Modo conversa: corta a fila e o MP3 em andamento (e a sessão volta a ouvir).
  try {
    activeSpeakerStop?.();
  } catch {
    // ignore
  }

  try {
    // Cancela a leitura simples em andamento (o `await` de fim de bloco sai).
    plainSpeechToken += 1;
    plainSpeechRelease?.();
    if (sharedAudio) {
      sharedAudio.onended = null;
      sharedAudio.onerror = null;
      sharedAudio.pause();
      sharedAudio.removeAttribute("src");
      sharedAudio.load();
    }
    releaseAudioUrl();
  } catch {
    // ignore
  }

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

/**
 * Leitura simples (botão "ler a resposta"): toca o texto inteiro em sequência.
 *
 * O texto vai em blocos grandes (até o limite do servidor) em vez de uma
 * requisição por frase: a leitura não fica picotada de pausa em pausa.
 * `false` = nem o primeiro bloco saiu (quem chamou usa a voz do aparelho).
 */
let plainSpeechToken = 0;
/** Libera um `waitForPlayback` em andamento quando a leitura é interrompida. */
let plainSpeechRelease: (() => void) | null = null;

function waitForPlayback(audio: HTMLAudioElement) {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      audio.onended = null;
      audio.onerror = null;
      clearTimeout(timer);
      if (plainSpeechRelease === finish) plainSpeechRelease = null;
      resolve();
    };
    // Rede caindo no meio: não deixa a fila de leitura presa no infinito.
    const timer = setTimeout(finish, 120_000);
    plainSpeechRelease = finish;
    audio.onended = finish;
    audio.onerror = finish;
  });
}

async function playNeuralText(text: string, settings: NeuralSettings) {
  const audio = audioElement();
  if (!audio || typeof text !== "string" || !text.trim()) return false;

  const token = (plainSpeechToken += 1);
  const chunks = splitForSpeech(text, NEURAL_CLIP_MAX);
  let started = false;

  for (const chunk of chunks) {
    if (token !== plainSpeechToken) return started;

    let clip: NeuralClip;
    try {
      clip = await fetchNeuralClip(chunk, settings);
    } catch {
      // Sem rede no meio da leitura: o que já tocou vale, o resto fica de fora.
      return started;
    }

    if (token !== plainSpeechToken) {
      clip.revoke();
      return started;
    }

    releaseAudioUrl();
    sharedAudioUrl = clip.url;
    audio.src = clip.url;

    try {
      await audio.play();
    } catch {
      releaseAudioUrl();
      return started;
    }

    started = true;
    await waitForPlayback(audio);
  }

  return true;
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
  setOptions: (next: {
    rate?: number;
    voiceURI?: string | null;
    engine?: "neural" | "device";
    neuralVoice?: string;
  }) => void;
};

export type SpeakerOptions = {
  lang?: string;
  rate?: number;
  /** Voz escolhida pelo usuário (web); `null` = melhor voz do idioma. */
  voiceURI?: string | null;
  /** `neural` (padrão) = voz natural online; `device` = motor do aparelho. */
  engine?: "neural" | "device";
  /** Voz neural escolhida (id da lista `NEURAL_VOICES`). */
  neuralVoice?: string;
  /** Começou a sair som. */
  onStart?: () => void;
  /** A fila esvaziou sozinha (não é chamado em `cancel`). */
  onIdle?: () => void;
  /** Trecho enviado ao alto-falante: usado para ignorar o eco no microfone. */
  onChunk?: (text: string) => void;
  /** A voz neural falhou (sem rede/endpoint): a do aparelho assumiu. */
  onFallback?: () => void;
};

/** Pedaço máximo de cada utterance (Chrome corta falas longas). */
const SPEECH_CHUNK = 220;

/*
 * Separa um texto longo em pedaços que o motor de voz não corta.
 *
 * O limite muda com o motor: a voz do aparelho engasga em falas longas (220),
 * mas a voz neural é um MP3 por pedaço — quanto maior o pedaço, menos pausa
 * entre um e outro. Por isso a leitura neural usa o limite do servidor.
 */
function splitForSpeech(text: string, limit = SPEECH_CHUNK): string[] {
  const chunks: string[] = [];
  let rest = text.trim();

  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const cut = Math.max(
      window.lastIndexOf(". "),
      window.lastIndexOf("! "),
      window.lastIndexOf("? "),
      window.lastIndexOf("; "),
      window.lastIndexOf(", "),
      window.lastIndexOf(" "),
    );
    const at = cut > limit * 0.35 ? cut + 1 : limit;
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
  let engine: "neural" | "device" = options.engine ?? prefs.engine;
  let neuralVoice = options.neuralVoice ?? prefs.neuralVoice;
  const native = isNativeApp();
  const available = speechAvailable();
  /** Voz neural indisponível nesta sessão: não insiste a cada frase. */
  let remoteBroken = false;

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
  /** Áudio neural em reprodução (MP3 do servidor). */
  let remoteAudio: HTMLAudioElement | null = null;
  /** URL do MP3 atual, liberada ao terminar. */
  let remoteUrl: string | null = null;
  /** Próximo bloco já sendo baixado enquanto o atual toca. */
  let prefetched: {
    text: string;
    promise: Promise<NeuralClip>;
    controller: AbortController;
  } | null = null;
  /** Requisição da frase atual: cortada quando a fala é interrompida. */
  let remoteAbort: AbortController | null = null;
  /** Segurança: áudio que nunca dispara `ended` (rede caindo no meio). */
  let remoteGuard: ReturnType<typeof setTimeout> | null = null;

  function stopWatchdog() {
    if (watchdog) {
      clearInterval(watchdog);
      watchdog = null;
    }
  }

  function stopRemoteGuard() {
    if (!remoteGuard) return;
    clearTimeout(remoteGuard);
    remoteGuard = null;
  }

  /**
   * Descarta o bloco adiantado (e o áudio dele, se já chegou).
   * `requeue` devolve o texto à fila: ele saiu da fila para ser baixado, então
   * descartá-lo perderia uma frase quando só a voz/velocidade mudou.
   */
  function dropPrefetched(requeue = false) {
    const stale = prefetched;
    prefetched = null;
    if (!stale) return;
    stale.controller.abort();
    stale.promise.then((clip) => clip.revoke()).catch(() => {});
    if (requeue && stale.text) queue.unshift(stale.text);
  }

  function releaseRemote() {
    stopRemoteGuard();
    remoteAbort?.abort();
    remoteAbort = null;
    if (remoteAudio) {
      remoteAudio.onended = null;
      remoteAudio.onerror = null;
      try {
        remoteAudio.pause();
      } catch {
        // ignore
      }
      remoteAudio = null;
    }
    if (remoteUrl) {
      try {
        URL.revokeObjectURL(remoteUrl);
      } catch {
        // ignore
      }
      remoteUrl = null;
    }
  }

  function finish() {
    stopWatchdog();
    releaseRemote();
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
    releaseRemote();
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

  function neuralSettings(): NeuralSettings {
    return { voice: neuralVoice, rate };
  }

  /**
   * Mesma frase, agora na voz do aparelho. É o que salva a conversa quando a
   * voz neural falha no meio (rede, serviço fora ou `play()` bloqueado).
   */
  function speakFallback(text: string, at: number) {
    remoteBroken = true;
    options.onFallback?.();
    releaseRemote();
    // O bloco já baixado volta para a fila: ele será falado na voz do aparelho.
    dropPrefetched(true);
    if (at !== token) return;
    if (!available) {
      advance();
      return;
    }
    if (native) void speakNative(text, at);
    else speakWeb(text, at);
  }

  /** Voz neural: pede o MP3 e toca. Falhou? A voz do aparelho assume. */
  async function speakNeural(text: string, at: number, ready: typeof prefetched) {
    let clip: NeuralClip;

    try {
      if (ready) {
        clip = await ready.promise;
      } else {
        remoteAbort?.abort();
        const controller = new AbortController();
        remoteAbort = controller;
        clip = await fetchNeuralClip(text, neuralSettings(), controller.signal);
      }
    } catch {
      speakFallback(text, at);
      return;
    }

    if (at !== token) {
      clip.revoke();
      return;
    }

    const audio = audioElement();
    if (!audio) {
      clip.revoke();
      speakFallback(text, at);
      return;
    }

    releaseRemote();
    remoteUrl = clip.url;
    remoteAudio = audio;
    audio.src = clip.url;

    const failed = () => {
      if (at !== token || !inflight) return;
      // Frase que não tocou não pode sumir: a mesma frase segue na reserva.
      audio.onended = null;
      audio.onerror = null;
      speakFallback(text, at);
    };

    audio.onended = () => {
      if (at !== token) return;
      releaseRemote();
      advance();
    };
    audio.onerror = failed;

    // Um MP3 que nunca termina (rede caindo) não pode travar a conversa.
    stopRemoteGuard();
    remoteGuard = setTimeout(() => {
      if (at !== token || !inflight) return;
      releaseRemote();
      advance();
    }, 45_000);

    // Baixa o próximo bloco enquanto este toca: a fala não fica picotada.
    prefetchNext();

    try {
      await audio.play();
    } catch {
      failed();
    }
  }

  /** Bloco seguinte que já cabe numa requisição (não consome a fila). */
  function batchSize() {
    if (queue.length === 0) return { text: "", count: 0 };
    const parts = [queue[0]];
    let length = queue[0].length;
    while (
      parts.length < queue.length &&
      length + queue[parts.length].length + 1 <= NEURAL_CLIP_MAX
    ) {
      length += queue[parts.length].length + 1;
      parts.push(queue[parts.length]);
    }
    return { text: parts.join(" "), count: parts.length };
  }

  /** Tira da fila o bloco descrito por `batchSize`. */
  function takeBatch() {
    const { text, count } = batchSize();
    if (count > 0) queue.splice(0, count);
    return text;
  }

  /**
   * Baixa o próximo bloco enquanto o atual toca.
   *
   * O bloco sai da fila agora (não só é espiado): assim o texto baixado é
   * exatamente o que vai ser falado, mesmo que cheguem mais frases no meio do
   * download — e a espera entre uma frase e outra deixa de existir.
   */
  function prefetchNext() {
    if (engine !== "neural" || remoteBroken || native || prefetched) return;
    const next = takeBatch();
    if (!next) return;

    const controller = new AbortController();
    const promise = fetchNeuralClip(next, neuralSettings(), controller.signal);
    promise.catch(() => {
      // tratado quando o bloco for falado
    });
    prefetched = { text: next, promise, controller };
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
    const at = token;
    const neural = engine === "neural" && !remoteBroken;
    let text = "";
    let ready: typeof prefetched = null;

    // Voz neural: primeiro o bloco já baixado; senão junta as frases prontas num
    // pedido só (menos pausa entre elas). Voz do aparelho: pedaços curtos, que
    // ela engasga com falas longas.
    if (neural && prefetched) {
      ready = prefetched;
      prefetched = null;
      text = ready.text;
    } else if (neural) {
      text = takeBatch();
    } else {
      text = queue.shift() ?? "";
    }

    if (!text) {
      finish();
      return;
    }

    inflight = true;
    options.onChunk?.(text);
    if (!active) {
      active = true;
      options.onStart?.();
    }

    // 1º: voz neural (natural). Se ela falhou nesta sessão, cai para o aparelho.
    if (neural) {
      void speakNeural(text, at, ready);
      return;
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
    // Já tem fala no ar: adianta o próximo bloco em vez de esperar o fim dele.
    // Sem isso, cada frase nova esperava a anterior terminar para começar a
    // baixar — a pausa de ~1 s entre as frases.
    if (inflight) {
      prefetchNext();
      return;
    }
    if (queue.length === 0 && !prefetched) return;
    // `pump` só é seguro sem utterance em andamento: a fila é sequencial.
    if (native || !current) pump();
  }

  const speaker: Speaker = {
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
      if (queue.length > 0 || prefetched) ensurePlaying();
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
      releaseRemote();
      dropPrefetched();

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
      if (typeof window === "undefined") return;
      // O iOS só toca áudio de um elemento criado durante o toque do usuário.
      audioElement();
      if (native || !("speechSynthesis" in window)) return;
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
      return active || inflight || queue.length > 0 || buffer.trim().length > 0 || prefetched !== null;
    },
    setOptions(next) {
      if (typeof next.rate === "number") rate = clampRate(next.rate);
      if (next.voiceURI !== undefined) voiceURI = next.voiceURI;
      if (next.engine) engine = next.engine;
      if (next.neuralVoice) neuralVoice = next.neuralVoice;
      // Trocar de voz/voz neural vale para a próxima frase: o que está no ar
      // termina na voz atual (e o áudio já baixado é descartado, mas o texto
      // volta para a fila para não perder a frase).
      dropPrefetched(true);
    },
  };

  // Parada vinda de fora (`stopSpeaking`): corta e avisa a sessão que a fala
  // terminou, senão ela ficaria presa em "falando" com a fila vazia.
  activeSpeakerStop = () => {
    const wasSpeaking = active || inflight;
    speaker.cancel();
    if (wasSpeaking) options.onIdle?.();
  };

  return speaker;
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

