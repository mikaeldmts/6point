"use client";

/**
 * SESSÃO DE VOZ — o laço da conversa por voz (no estilo ChatGPT).
 *
 * O ditado do chat é um tiro só: fala, vira mensagem, pronto. Aqui o laço é
 * contínuo e tem um estado por vez:
 *
 *   ouvindo → pensando → falando → ouvindo…
 *
 * Regras que fazem a conversa não travar:
 *
 * - **um canal de voz por vez**: enquanto o agente pensa ou fala não existe
 *   reconhecimento aberto (no modo “interromper falando” existe um só para
 *   detectar a interrupção);
 * - **cancelamento por token**: parar de ouvir/falar invalida os callbacks
 *   antigos. Sem isso, a frase que estava sendo reconhecida quando o usuário
 *   enviava a mensagem virava uma segunda mensagem fantasma;
 * - **reinício com folga**: o `SpeechRecognition` do navegador encerra sozinho a
 *   cada silêncio. A sessão reabre o microfone, mas com espera crescente, para
 *   não virar um laço de chamadas quando o serviço de voz está indisponível;
 * - **eco do alto-falante**: o microfone pode ouvir o próprio agente. O que foi
 *   reconhecido é comparado com os últimos trechos falados e descartado;
 * - **fala em pedaços**: a resposta é falada frase por frase, conforme chega no
 *   stream, em vez de esperar o texto inteiro;
 * - **barge-in**: falar por cima corta a fala e a geração e volta a ouvir.
 */

import {
  createListener,
  createSpeaker,
  isNativeApp,
  isStopCommand,
  looksLikeEcho,
  normalizeSpeech,
  recognitionAvailable,
  speechAvailable,
  VOICE_LANG,
  type Listener,
  type VoicePrefs,
} from "@/lib/voice";

export type VoicePhase =
  | "off"
  | "listening"
  | "thinking"
  | "speaking"
  | "muted"
  | "paused"
  | "error";

export type VoiceSessionEvents = {
  /** Mudou de estado (a interface usa para o rótulo e a animação). */
  onPhase: (phase: VoicePhase) => void;
  /** Fala do usuário em andamento (texto parcial). */
  onPartial: (text: string) => void;
  /** Frase final do usuário. `interrupted` = falou por cima do agente. */
  onUserSpeech: (text: string, interrupted: boolean) => void;
  /** A geração em andamento deve ser cortada (barge-in ou botão parar). */
  onInterruptRequest: () => void;
  /** Erro fatal (microfone bloqueado, sem aparelho) ou `null` ao limpar. */
  onError: (message: string | null) => void;
  /** Aviso passageiro (eco ignorado, serviço de voz reiniciando…). */
  onNotice: (message: string) => void;
};

export type VoiceSession = {
  open: () => void;
  close: () => void;
  setMuted: (muted: boolean) => void;
  setBargeIn: (enabled: boolean) => void;
  /** Voz e velocidade escolhidas na tela (vale para as próximas frases). */
  setVoicePrefs: (prefs: VoicePrefs) => void;
  /**
   * Aba/app saiu de foco: cala o alto-falante e fecha o microfone. Nenhum
   * áudio é capturado ou reproduzido em segundo plano.
   */
  suspend: () => void;
  /** Voltou ao foco: retoma a conversa de onde parou. */
  resume: () => void;
  /** O usuário falou: o app vai enviar a mensagem agora. */
  beginThinking: () => void;
  /** Texto novo do agente, conforme chega no stream. */
  pushAssistant: (delta: string) => void;
  /** O stream terminou: fala o que sobrou e volta a ouvir. */
  endAssistant: () => void;
  /** O envio não aconteceu (cota, acesso): volta a ouvir sem esperar resposta. */
  cancelTurn: () => void;
  /** Botão “parar”: corta fala e geração e volta a ouvir. */
  interrupt: () => void;
  /** Tenta de novo depois de um erro fatal (precisa de um toque do usuário). */
  retry: () => void;
  phase: () => VoicePhase;
  isOpen: () => boolean;
};

/** Quanto tempo um trecho falado pode ser confundido com fala do usuário. */
const ECHO_WINDOW_MS = 12_000;
/** Intervalo mínimo entre reaberturas do microfone. */
const RESTART_FLOOR_MS = 400;
/**
 * Canal de reconhecimento aberto e mudo por este tempo = o navegador engoliu o
 * microfone. Acontece no Chrome quando `start()` é chamado logo depois de um
 * `stop()`: o reconhecedor aceita o pedido e nunca dispara evento nenhum — nem
 * fala, nem erro, nem fim. Sem esse vigia, a conversa ouvia só a primeira
 * mensagem e nunca mais.
 */
const LISTEN_STALL_MS = 9_000;
/** Turno parado (nem texto novo, nem fala) por este tempo: destrava. */
const TURN_STALL_MS = 75_000;
/** Ritmo do vigia da sessão. */
const GUARDIAN_TICK_MS = 2_000;

function errorMessage(code: string) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
    case "permission_denied":
      return "O microfone está bloqueado. Libere o acesso nas permissões do navegador e toque em tentar de novo.";
    case "audio-capture":
      return "Não encontrei um microfone disponível neste aparelho.";
    case "unsupported":
      return "Este navegador não reconhece voz. Use Chrome, Edge, Safari ou o app Android.";
    default:
      return null;
  }
}

export function createVoiceSession(events: VoiceSessionEvents): VoiceSession {
  const native = isNativeApp();

  let open = false;
  let muted = false;
  /** Aguardando/gerando a resposta: nada de ouvir. */
  let busy = false;
  let speaking = false;
  /** Interromper falando (no navegador). No Android o motor de voz ocupa o áudio. */
  let bargeIn = !native;
  let phase: VoicePhase = "off";
  let fatal: string | null = null;
  /** Em segundo plano: microfone fechado e alto-falante calado. */
  let suspended = false;
  /** Texto do agente recebido enquanto estava em segundo plano. */
  let suspendedText = "";

  let listener: Listener | null = null;
  let listening = false;
  let listenToken = 0;
  let lastStartAt = 0;
  let restartDelay = RESTART_FLOOR_MS;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  /** Último sinal de vida do reconhecedor (parcial, frase, erro ou fim). */
  let lastListenEventAt = 0;
  /** Último sinal de vida do turno (fala do usuário ou texto do agente). */
  let lastTurnActivityAt = 0;
  /** Vigia que reabre o microfone e destrava turnos mortos. */
  let guardian: ReturnType<typeof setInterval> | null = null;

  let lastFinal = "";
  let lastFinalAt = 0;
  /** Fim da última fala do agente: o eco do alto-falante chega logo depois. */
  let lastSpeechEndAt = 0;

  const spoken: { text: string; at: number }[] = [];

  function setPhase(next: VoicePhase) {
    if (phase === next) return;
    phase = next;
    events.onPhase(next);
  }

  function recentSpoken() {
    const now = Date.now();
    while (spoken.length > 0 && now - spoken[0].at > ECHO_WINDOW_MS) spoken.shift();
    return spoken.map((item) => item.text);
  }

  const speaker = createSpeaker({
    lang: VOICE_LANG,
    onStart: () => {
      speaking = true;
      sync();
    },
    onIdle: () => {
      speaking = false;
      lastSpeechEndAt = Date.now();
      // O canal aberto durante a fala pode ter ficado mudo (o navegador corta o
      // microfone com áudio tocando). Troca por um novo agora, em vez de deixar
      // a próxima fala cair num canal morto.
      if (listener && Date.now() - lastListenEventAt > 4_000) stopListening();
      sync();
    },
    onChunk: (text) => {
      spoken.push({ text, at: Date.now() });
      recentSpoken();
    },
    // Voz neural fora do ar (sem rede ou serviço indisponível): a voz do
    // aparelho assume e a conversa continua, só que mais mecânica.
    onFallback: () => events.onNotice("Sem voz neural agora: usando a voz do aparelho."),
  });

  function clearRestart() {
    if (!restartTimer) return;
    clearTimeout(restartTimer);
    restartTimer = null;
  }

  /**
   * VIGIA DA SESSÃO — a rede de segurança do laço de voz.
   *
   * Sem ele, qualquer um dos casos abaixo deixava a conversa parada para
   * sempre, sem erro na tela: canal de microfone engolido pelo navegador,
   * geração que sumiu no meio e laço que ficou sem ouvir e sem falar.
   */
  function guardianTick() {
    if (!open || fatal || suspended) return;
    const now = Date.now();

    // 1) Microfone aberto que não manda nem um pio: derruba e reabre do zero.
    if (
      listener &&
      !speaking &&
      now - lastStartAt > LISTEN_STALL_MS &&
      now - lastListenEventAt > LISTEN_STALL_MS
    ) {
      stopListening();
      restartDelay = RESTART_FLOOR_MS;
      scheduleRestart(300);
      return;
    }

    // 2) Turno morto: a resposta nunca chegou nem terminou. Volta a ouvir.
    if (busy && !speaking && now - lastTurnActivityAt > TURN_STALL_MS) {
      busy = false;
      events.onNotice("A resposta demorou demais. Pode falar de novo.");
      sync();
      return;
    }

    // 3) Ninguém ouvindo e ninguém falando: religa o laço.
    if (!busy && !speaking && !muted && !listening && !listener && !restartTimer) sync();
  }

  function startGuardian() {
    if (guardian) return;
    guardian = setInterval(guardianTick, GUARDIAN_TICK_MS);
  }

  function stopGuardian() {
    if (!guardian) return;
    clearInterval(guardian);
    guardian = null;
  }

  function stopListening() {
    // Invalida callbacks pendentes desta captura (frase em andamento incluída).
    listenToken += 1;
    clearRestart();
    const channel = listener;
    listener = null;
    listening = false;
    // Fechar de propósito (fim de turno, falar por cima, botão) não é falha:
    // a próxima escuta pode abrir na hora. O atraso crescente é só para canal
    // que morre sozinho, senão o microfone ficava até 4 s sem ouvir depois de
    // cada resposta e a fala do usuário nesse intervalo se perdia.
    restartDelay = RESTART_FLOOR_MS;
    if (channel) void channel.stop();
  }

  function scheduleRestart(delay: number) {
    clearRestart();
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!open || muted || fatal) return;
      if (phase === "thinking" || phase === "error") return;
      ensureListening(true);
    }, Math.max(120, delay));
  }

  function ensureListening(force = false) {
    if (!open || muted || fatal || listening || listener) return;
    if (speaking && !bargeIn) return;

    if (!force) {
      // Espera crescente quando o microfone fecha logo depois de abrir (serviço
      // de voz instável): sem isso o laço abria e fechava sem parar.
      const floor = Math.max(RESTART_FLOOR_MS, restartDelay);
      const since = Date.now() - lastStartAt;
      if (since < floor) {
        scheduleRestart(floor - since);
        return;
      }
    }

    lastStartAt = Date.now();
    lastListenEventAt = lastStartAt;
    const token = ++listenToken;

    const channel = createListener({
      lang: VOICE_LANG,
      onPartial: (text) => {
        if (token !== listenToken) return;
        lastListenEventAt = Date.now();
        events.onPartial(text);
      },
      onFinal: (text) => {
        if (token !== listenToken) return;
        lastListenEventAt = Date.now();
        handleFinal(text);
      },
      onError: (code) => {
        if (token !== listenToken) return;
        lastListenEventAt = Date.now();
        handleError(code);
      },
      onEnd: () => {
        if (token !== listenToken) return;
        lastListenEventAt = Date.now();
        handleEnd();
      },
    });

    listener = channel;
    listening = true;

    void channel
      .start()
      .then(() => {
        // A sessão foi fechada/mudou de estado enquanto o microfone abria.
        if (token !== listenToken) void channel.stop();
      })
      .catch(() => {
        if (token !== listenToken) return;
        listener = null;
        listening = false;
      });
  }

  function handleEnd() {
    listening = false;
    listener = null;
    if (!open || fatal) return;

    const elapsed = Date.now() - lastStartAt;
    restartDelay =
      elapsed < 900 ? Math.min(Math.round(restartDelay * 1.7), 4_000) : RESTART_FLOOR_MS;

    sync();
  }

  function handleError(code: string) {
    if (code === "no-speech" || code === "aborted" || code === "speech-timeout") return;

    if (code === "network") {
      events.onNotice("Sem conexão com o serviço de voz. Tentando de novo…");
      restartDelay = Math.min(restartDelay * 2, 5_000);
      return;
    }

    const message = errorMessage(code);
    if (!message) {
      events.onNotice("Não consegui ouvir agora. Tentando de novo…");
      restartDelay = Math.min(restartDelay * 2, 4_000);
      return;
    }

    fatal = message;
    stopListening();
    setPhase("error");
    events.onError(message);
  }

  function handleFinal(raw: string) {
    const said = raw.trim();
    events.onPartial("");
    if (!said) return;

    if (speaking) {
      // Canal aberto durante a fala: só serve para interromper.
      if (isStopCommand(said)) {
        speaker.cancel();
        speaking = false;
        events.onNotice("Pausado. Pode falar.");
        sync();
        return;
      }
      if (looksLikeEcho(said, recentSpoken())) return;
      if (normalizeSpeech(said).length < 2) return;

      busy = true;
      lastTurnActivityAt = Date.now();
      stopListening();
      speaker.cancel();
      speaking = false;
      sync();
      events.onInterruptRequest();
      events.onUserSpeech(said, true);
      return;
    }

    if (said.length < 2) return;

    // Cauda do eco: o microfone ainda estava aberto quando o agente parou de
    // falar, então a última frase pode chegar como se fosse do usuário.
    if (Date.now() - lastSpeechEndAt < 1_500 && looksLikeEcho(said, recentSpoken())) return;

    if (said === lastFinal && Date.now() - lastFinalAt < 1_500) return;
    lastFinal = said;
    lastFinalAt = Date.now();

    // Marca ocupado ANTES de avisar: o fim do reconhecimento não pode reabrir o
    // microfone no meio do envio da mensagem.
    busy = true;
    lastTurnActivityAt = Date.now();
    stopListening();
    setPhase("thinking");
    events.onUserSpeech(said, false);
  }

  function sync() {
    if (!open) {
      stopListening();
      setPhase("off");
      return;
    }

    if (fatal) {
      stopListening();
      setPhase("error");
      return;
    }

    if (suspended) {
      stopListening();
      setPhase("paused");
      return;
    }

    if (speaking) {
      if (!muted && bargeIn) ensureListening();
      else stopListening();
      setPhase("speaking");
      return;
    }

    if (muted) {
      stopListening();
      setPhase("muted");
      return;
    }

    if (busy) {
      stopListening();
      setPhase("thinking");
      return;
    }

    ensureListening();
    setPhase("listening");
  }

  return {
    open() {
      if (open) return;
      open = true;
      muted = false;
      busy = false;
      speaking = false;
      fatal = null;
      suspended = false;
      suspendedText = "";
      restartDelay = RESTART_FLOOR_MS;
      lastStartAt = 0;
      lastListenEventAt = 0;
      lastTurnActivityAt = Date.now();
      lastFinal = "";
      events.onError(null);

      if (!recognitionAvailable()) {
        fatal = "Este navegador não reconhece voz. Use Chrome, Edge, Safari ou o app Android.";
        setPhase("error");
        events.onError(fatal);
        return;
      }

      // Precisa acontecer no mesmo toque que abriu o modo voz (iOS/Safari).
      speaker.prime();
      if (!speechAvailable()) {
        events.onNotice("Este aparelho não tem voz para falar: as respostas aparecem na tela.");
      }

      startGuardian();
      sync();
    },

    close() {
      open = false;
      busy = false;
      speaking = false;
      suspended = false;
      suspendedText = "";
      stopGuardian();
      stopListening();
      speaker.cancel();
      setPhase("off");
    },

    setMuted(next) {
      muted = next;
      if (muted) stopListening();
      sync();
    },

    setBargeIn(enabled) {
      bargeIn = enabled;
      sync();
    },

    setVoicePrefs(prefs) {
      speaker.setOptions({
        rate: prefs.rate,
        voiceURI: prefs.voiceURI,
        engine: prefs.engine,
        neuralVoice: prefs.neuralVoice,
      });
    },

    suspend() {
      if (!open || suspended) return;
      suspended = true;
      suspendedText = "";
      speaking = false;
      speaker.cancel();
      stopListening();
      setPhase("paused");
    },

    resume() {
      if (!open || !suspended) return;
      suspended = false;
      const pending = suspendedText;
      suspendedText = "";
      // A resposta continuou chegando em segundo plano: o trecho que ninguém
      // ouviu é falado agora, do começo, em vez de entrar no meio de uma frase.
      if (pending.trim()) speaker.feed(pending);
      sync();
    },

    beginThinking() {
      busy = true;
      lastTurnActivityAt = Date.now();
      stopListening();
      setPhase("thinking");
    },

    pushAssistant(delta) {
      if (!open || !delta) return;
      busy = true;
      lastTurnActivityAt = Date.now();
      if (suspended) {
        suspendedText += delta;
        return;
      }
      speaker.feed(delta);
      // `feed` já pode ter disparado onStart/onIdle; se não, mantém “pensando”
      // enquanto o texto não fecha uma frase.
      if (!speaking) setPhase("thinking");
    },

    endAssistant() {
      if (!open) return;
      busy = false;
      lastTurnActivityAt = Date.now();
      if (suspended) {
        // A resposta terminou com a aba fora: ninguém ouviu, não vale ler agora.
        suspendedText = "";
        return;
      }
      speaker.flush();
      if (!speaker.busy()) speaking = false;
      sync();
    },

    cancelTurn() {
      busy = false;
      lastTurnActivityAt = Date.now();
      sync();
    },

    interrupt() {
      speaker.cancel();
      speaking = false;
      lastTurnActivityAt = Date.now();
      if (busy) {
        busy = false;
        events.onInterruptRequest();
      }
      sync();
    },

    retry() {
      fatal = null;
      restartDelay = RESTART_FLOOR_MS;
      events.onError(null);
      sync();
    },

    phase() {
      return phase;
    },

    isOpen() {
      return open;
    },
  };
}
