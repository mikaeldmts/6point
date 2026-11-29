"use client";

import { useEffect, useRef, useState } from "react";
import EmotionAvatar from "@/components/EmotionAvatar";
import Markdown from "@/components/Markdown";
import { CloseIcon, MicIcon, MicOffIcon, WaveIcon } from "@/components/icons";
import Select from "@/components/Select";
import { VOICE_RATE_MAX, VOICE_RATE_MIN, type VoiceOption } from "@/lib/voice";
import type { VoicePhase } from "@/lib/voice-session";

type Props = {
  open: boolean;
  phase: VoicePhase;
  /** Fala do usuário em andamento (texto parcial do reconhecedor). */
  partial: string;
  /** Última frase já enviada pelo usuário. */
  lastUserText: string;
  /** Resposta do agente (cresce durante o streaming). */
  assistantText: string;
  muted: boolean;
  bargeIn: boolean;
  /** Vozes neurais + vozes instaladas no aparelho. */
  voices: VoiceOption[];
  /** Escolha atual: `neural:<id>` ou o `voiceURI` do aparelho ("" = padrão). */
  selection: string;
  /** Velocidade da leitura (1 = normal). */
  rate: number;
  error: string | null;
  notice: string | null;
  region?: string | null;
  onClose: () => void;
  onToggleMute: () => void;
  onToggleBargeIn: () => void;
  onVoiceChange: (selection: string) => void;
  /** Alterna entre voz neural (online) e motor do aparelho (offline). */
  onToggleEngine: () => void;
  onRateChange: (rate: number) => void;
  onInterrupt: () => void;
  onRetry: () => void;
};

const phaseLabel: Record<VoicePhase, string> = {
  off: "",
  listening: "Ouvindo",
  thinking: "Pensando",
  speaking: "Falando",
  muted: "Microfone pausado",
  paused: "Em pausa",
  error: "Voz indisponível",
};

const phaseTone: Record<VoicePhase, string> = {
  off: "text-mist",
  listening: "text-emerald-300",
  thinking: "text-accent-2",
  speaking: "text-sky-300",
  muted: "text-amber-200",
  paused: "text-amber-200",
  error: "text-red-300",
};

/**
 * MODO VOZ — a tela cheia da conversa falada.
 *
 * O componente é só a superfície: quem ouve, pensa e fala é `lib/voice-session`.
 * Isso mantém a interface descartável (fecha e abre sem perder o estado da
 * conversa) e o laço de voz testável fora do React.
 */
export default function VoiceMode({
  open,
  phase,
  partial,
  lastUserText,
  assistantText,
  muted,
  bargeIn,
  voices,
  selection,
  rate,
  error,
  notice,
  region,
  onClose,
  onToggleMute,
  onToggleBargeIn,
  onVoiceChange,
  onToggleEngine,
  onRateChange,
  onInterrupt,
  onRetry,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    if (!open) return;
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [assistantText, open, partial]);

  if (!open) return null;

  const listening = phase === "listening";
  const speaking = phase === "speaking";
  const thinking = phase === "thinking";
  const paused = phase === "paused";
  const glow = listening || speaking;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Conversa por voz"
      className="rise-in fixed inset-0 z-[70] flex flex-col bg-void font-mono text-ink"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_18%,rgba(139,92,246,0.22),transparent_70%)]"
      />
      <div
        aria-hidden
        className="graph-grid pointer-events-none absolute inset-0 opacity-40"
      />

      {/* barra */}
      <div className="relative flex shrink-0 items-center justify-between gap-3 border-b border-line/60 bg-panel/40 px-4 py-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <WaveIcon className="h-4 w-4 text-accent-2" />
          <span className="text-[11px] font-semibold tracking-[0.18em] uppercase">modo voz</span>
          <span className="rounded border border-line/80 bg-surface px-1.5 py-px text-[8.5px] tracking-wider text-mist/70 uppercase">
            mãos livres
          </span>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Encerrar conversa por voz"
          title="Encerrar (Esc)"
          className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[10.5px] text-mist transition hover:border-line-bright hover:text-ink"
        >
          <CloseIcon className="h-3.5 w-3.5" />
          encerrar
        </button>
      </div>

      {/* orbe + estado */}
      <div className="relative flex shrink-0 flex-col items-center px-6 pt-8 pb-4 sm:pt-10">
        <div className="relative flex h-44 w-44 items-center justify-center sm:h-52 sm:w-52">
          {glow && (
            <>
              <span aria-hidden className="voice-ring absolute h-40 w-40 rounded-full border border-accent-2/40 sm:h-48 sm:w-48" />
              <span
                aria-hidden
                className="voice-ring absolute h-40 w-40 rounded-full border border-sky-400/30 sm:h-48 sm:w-48"
                style={{ animationDelay: "0.9s" }}
              />
              <span
                aria-hidden
                className="voice-ring absolute h-40 w-40 rounded-full border border-accent-2/20 sm:h-48 sm:w-48"
                style={{ animationDelay: "1.8s" }}
              />
            </>
          )}
          <span
            aria-hidden
            className={`voice-halo absolute h-32 w-32 rounded-full blur-2xl sm:h-36 sm:w-36 ${
              speaking ? "bg-sky-500/25" : listening ? "bg-emerald-400/20" : "bg-accent/20"
            }`}
          />
          <div className={`voice-orb relative flex h-32 w-32 items-center justify-center rounded-full border-2 border-line/70 bg-panel/70 sm:h-36 sm:w-36 ${thinking ? "dot-pulse" : ""}`}>
            <EmotionAvatar
              region={region}
              size={104}
              state={speaking ? "working" : thinking ? "thinking" : "idle"}
              glow
              followPointer
              label=""
            />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <span
            aria-hidden
            className={`h-2 w-2 rounded-full ${
              listening ? "bg-emerald-400 dot-pulse" : speaking ? "bg-sky-400 dot-pulse" : thinking ? "bg-accent-2 dot-pulse" : muted ? "bg-amber-300" : "bg-mist/60"
            }`}
          />
          <p aria-live="polite" className={`text-[12.5px] tracking-[0.16em] uppercase ${phaseTone[phase]}`}>
            {phaseLabel[phase]}
          </p>
          {(listening || speaking) && (
            <span aria-hidden className="ml-1 flex h-3.5 items-end gap-[2px]">
              {[0, 1, 2, 3, 4].map((index) => (
                <span
                  key={index}
                  className="voice-bar h-3 w-[2px] rounded-full bg-current opacity-70"
                  style={{ animationDelay: `${index * 120}ms` }}
                />
              ))}
            </span>
          )}
        </div>

        <p className="mt-1.5 h-10 max-w-md text-center text-[13px] leading-relaxed text-ink-soft">
          {partial.trim()
            ? `“${partial.trim()}”`
            : paused
              ? "Pausado em segundo plano. Volte para esta aba e eu continuo ouvindo."
              : speaking
                ? "Fale por cima quando quiser interromper."
                : listening
                  ? "Fale naturalmente — eu respondo quando você pausar."
                  : lastUserText
                    ? `Você: ${lastUserText.slice(0, 140)}`
                    : "Toque no microfone para começar."}
        </p>
      </div>

      {/* resposta */}
      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2">
        <div className="mx-auto w-full max-w-xl">
          {assistantText ? (
            <div className="rounded-2xl border border-line/60 bg-panel/60 px-4 py-3 text-[13px] leading-relaxed text-ink-soft backdrop-blur">
              <div className="mb-1.5 flex items-center gap-2 text-[9px] tracking-[0.18em] text-mist/60 uppercase">
                6point
                <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
              </div>
              <Markdown text={assistantText} />
            </div>
          ) : (
            <div className="mx-auto mt-2 max-w-sm rounded-2xl border border-line/50 bg-panel/40 px-4 py-3 text-center text-[11px] leading-relaxed text-mist/70">
              A conversa continua aparecendo aqui. O mapa neural grava o que você
              contar, igual ao chat digitado.
            </div>
          )}
        </div>
      </div>

      {/* voz e velocidade */}
      <div className="relative shrink-0 px-5">
        {settingsOpen && (
          <div className="mx-auto mb-2 w-full max-w-xl rounded-xl border border-line/70 bg-panel/80 px-3 py-2.5 text-[11px] text-mist backdrop-blur">
            <div className="mb-2 flex items-center justify-between gap-2 text-[9px] tracking-[0.18em] text-mist/60 uppercase">
              voz da leitura
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded px-1 text-[10px] tracking-normal text-mist/60 lowercase transition hover:text-ink"
              >
                fechar
              </button>
            </div>

            <label className="flex items-center gap-2">
              <span className="shrink-0 text-mist/70">voz</span>
              <Select
                value={selection}
                onChange={onVoiceChange}
                placeholder="padrão do aparelho"
                ariaLabel="Voz da leitura"
                options={voices.map((voice) => ({
                  value: voice.uri,
                  label:
                    voice.kind === "neural"
                      ? `${voice.name} · online`
                      : `${voice.name} (${voice.lang})`,
                }))}
                className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-ink transition hover:border-line-bright focus:border-accent-2/70"
              />
            </label>

            <p className="mt-1.5 text-[9.5px] leading-relaxed text-mist/45">
              As vozes neurais são gratuitas (Microsoft) e soam naturais; as do
              aparelho funcionam sem internet.
            </p>

            <label className="mt-2.5 flex items-center gap-2">
              <span className="shrink-0 text-mist/70">velocidade</span>
              <input
                type="range"
                min={VOICE_RATE_MIN}
                max={VOICE_RATE_MAX}
                step={0.05}
                value={rate}
                onChange={(event) => onRateChange(Number(event.target.value))}
                aria-label="Velocidade da leitura"
                className="h-1 min-w-0 flex-1 accent-accent-2"
              />
              <span className="w-11 shrink-0 text-right tabular-nums text-ink">
                {rate.toFixed(2)}×
              </span>
            </label>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {[0.9, 1, 1.15, 1.3].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onRateChange(value)}
                  aria-pressed={Math.abs(rate - value) < 0.03}
                  className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                    Math.abs(rate - value) < 0.03
                      ? "border-accent-2/60 bg-accent-2/10 text-accent-2"
                      : "border-line bg-surface text-mist/70 hover:text-ink"
                  }`}
                >
                  {value.toFixed(2)}×
                </button>
              ))}
            </div>

            <p className="mt-2 text-[9.5px] leading-relaxed text-mist/45">
              Vale para as próximas frases e fica salvo neste aparelho.
            </p>
          </div>
        )}
      </div>

      {/* avisos */}
      <div className="relative shrink-0 px-5">
        {error && (
          <div className="mx-auto mb-2 flex w-full max-w-xl flex-col gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2.5 text-[11px] text-red-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="leading-relaxed">{error}</p>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="toon-btn rounded-full bg-surface-2 px-3 py-1 text-[10.5px] font-semibold text-ink"
              >
                tentar de novo
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-line px-3 py-1 text-[10.5px] text-mist"
              >
                voltar ao chat
              </button>
            </div>
          </div>
        )}

        {!error && notice && (
          <p className="mx-auto mb-2 w-full max-w-xl rounded-xl border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
            {notice}
          </p>
        )}
      </div>

      {/* controles */}
      <div className="relative shrink-0 border-t border-line/60 bg-gradient-to-t from-void via-void to-void/30 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-xl items-center justify-center gap-4">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? "Ligar o microfone" : "Pausar o microfone"}
            className={`flex h-14 w-14 items-center justify-center rounded-full border-2 transition active:scale-95 ${
              muted
                ? "border-amber-300/60 bg-amber-500/15 text-amber-200"
                : "border-emerald-400/50 bg-emerald-500/15 text-emerald-300"
            }`}
          >
            {muted ? <MicOffIcon className="h-5 w-5" /> : <MicIcon className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={onInterrupt}
            disabled={!speaking && !thinking}
            aria-label="Interromper o agente"
            title="Interromper (o que já foi dito é mantido)"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-mist transition hover:border-line-bright hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-30"
          >
            <span className="h-3 w-3 rounded-[3px] bg-current" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Encerrar conversa por voz"
            className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-line bg-surface-2 text-ink transition hover:border-line-bright active:scale-95"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="mx-auto mt-3 flex w-full max-w-xl flex-wrap items-center justify-center gap-2 text-[10px]">
          <button
            type="button"
            onClick={() => setSettingsOpen((current) => !current)}
            aria-expanded={settingsOpen}
            className={`rounded-full border px-2.5 py-1 transition ${
              settingsOpen
                ? "border-accent-2/50 bg-accent-2/10 text-accent-2"
                : "border-line bg-surface text-mist/70 hover:text-ink"
            }`}
          >
            voz e velocidade
          </button>
          <button
            type="button"
            onClick={onToggleEngine}
            title={
              selection.startsWith("neural:")
                ? "Trocar para a voz do aparelho (offline, sem atraso)"
                : "Trocar para a voz neural (online, mais natural)"
            }
            className="rounded-full border border-line bg-surface px-2.5 py-1 text-mist/70 transition hover:text-ink"
          >
            {selection.startsWith("neural:") ? "voz neural · trocar" : "voz do aparelho · trocar"}
          </button>
          <button
            type="button"
            onClick={onToggleBargeIn}
            aria-pressed={bargeIn}
            className={`rounded-full border px-2.5 py-1 transition ${
              bargeIn
                ? "border-accent-2/50 bg-accent-2/10 text-accent-2"
                : "border-line bg-surface text-mist/70"
            }`}
          >
            {bargeIn ? "interromper falando: ligado" : "interromper falando: desligado"}
          </button>
          <span className="rounded-full border border-line/70 bg-surface px-2.5 py-1 text-mist/60">
            “para” cala sem enviar mensagem
          </span>
          <span className="rounded-full border border-line/70 bg-surface px-2.5 py-1 text-mist/60">
            esc encerra
          </span>
        </div>

        <p className="mx-auto mt-2 max-w-xl text-center text-[9.5px] leading-relaxed text-mist/40">
          Voz neural gratuita: só o texto que já seria lido é enviado para gerar o
          áudio. Se a rede falhar, a voz do aparelho assume.
          Em ambientes barulhentos, fones melhoram o reconhecimento.
        </p>
      </div>
    </div>
  );
}
