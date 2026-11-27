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

/** Remove markdown e encurta o texto: ler tabela, código e link não faz sentido. */
export function cleanForSpeech(text: string, maxLength = 1200) {
  const plain = text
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

export async function speak(text: string, options: { rate?: number } = {}) {
  const content = cleanForSpeech(text);
  if (!content) return;

  if (isNativeApp()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop();
      await TextToSpeech.speak({
        text: content,
        lang: "pt-BR",
        rate: options.rate ?? 1.0,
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
  utterance.lang = "pt-BR";
  utterance.rate = options.rate ?? 1.02;
  utterance.pitch = 1;

  const voices = synth.getVoices();
  const voice =
    voices.find((item) => item.lang === "pt-BR") ??
    voices.find((item) => item.lang?.toLowerCase().startsWith("pt"));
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
