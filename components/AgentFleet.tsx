"use client";

import { useEffect, useState } from "react";
import { Sparkle } from "@/components/Doodles";

/**
 * Frota de agentes: cada chave de IA trabalhando no pedido aparece aqui com a
 * sua própria animação. O avatar do agente principal continua intocado — esta é
 * a camada extra que mostra o time auxiliar (planejador, executores, quem está
 * emendando a resposta).
 *
 * O estado vem de `/api/agents`, consultado a cada 800 ms enquanto o chat está
 * ocupado. Quando o trabalho termina os agentes somem sozinhos.
 */

type AgentRole = "planner" | "worker" | "continuity";
type AgentPhase = "planning" | "working" | "continuing" | "done" | "failed" | "handoff";

type AgentSnapshot = {
  id: string;
  providerId: string;
  label: string;
  role: AgentRole;
  task: string;
  phase: AgentPhase;
  hop: number;
  startedAt: number;
  updatedAt: number;
};

const phaseLabels: Record<AgentPhase, string> = {
  planning: "dividindo o pedido",
  working: "trabalhando",
  continuing: "continuando",
  done: "concluiu",
  failed: "saiu de cena",
  handoff: "passou adiante",
};

/**
 * Quatro animações diferentes (e uma quinta de reserva), revezadas entre os
 * agentes para a frota não parecer um bloco só.
 */
const styles = [
  {
    glyph: "orbit",
    color: "text-cyan-300",
    dot: "bg-cyan-300",
    aura: "from-cyan-400/20",
  },
  {
    glyph: "sonar",
    color: "text-violet-300",
    dot: "bg-violet-300",
    aura: "from-violet-400/20",
  },
  {
    glyph: "wave",
    color: "text-fuchsia-300",
    dot: "bg-fuchsia-300",
    aura: "from-fuchsia-400/20",
  },
  {
    glyph: "comet",
    color: "text-emerald-300",
    dot: "bg-emerald-300",
    aura: "from-emerald-400/20",
  },
  {
    glyph: "blink",
    color: "text-amber-300",
    dot: "bg-amber-300",
    aura: "from-amber-400/20",
  },
] as const;

function providerLabel(agent: AgentSnapshot) {
  if (agent.role === "planner") return "planejador";
  if (agent.role === "continuity") return "continuação";
  if (agent.providerId === "groq") return "groq · chave 1";
  if (agent.providerId.startsWith("groq-")) return `groq · chave ${agent.providerId.slice(5)}`;
  if (agent.providerId === "gemini") return "gemini";
  if (agent.providerId === "cloudflare") return "workers ai";
  return agent.label.split(" (")[0]?.toLowerCase() || "agente";
}

function AgentGlyph({ kind, className }: { kind: string; className: string }) {
  if (kind === "sonar") {
    return (
      <span className={`relative flex h-6 w-6 items-center justify-center ${className}`}>
        <span className="fleet-sonar absolute h-4 w-4 rounded-full border border-current" />
        <span
          className="fleet-sonar absolute h-4 w-4 rounded-full border border-current"
          style={{ animationDelay: "0.65s" }}
        />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
    );
  }

  if (kind === "wave") {
    return (
      <span className={`flex h-6 w-6 items-end justify-center gap-[2px] pb-1 ${className}`}>
        {[0, 1, 2].map((bar) => (
          <span
            key={bar}
            className="fleet-wave h-3.5 w-[2px] rounded-full bg-current"
            style={{ animationDelay: `${bar * 120}ms` }}
          />
        ))}
      </span>
    );
  }

  if (kind === "comet") {
    return (
      <span className={`relative flex h-6 w-6 items-center justify-center ${className}`}>
        <span className="absolute inset-1 rounded-full border border-current/25" />
        <span className="fleet-comet-arm absolute inset-0">
          <span className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-current shadow-[0_0_8px_currentColor]" />
        </span>
        <span className="h-1 w-1 rounded-full bg-current/70" />
      </span>
    );
  }

  if (kind === "blink") {
    return (
      <span className={`relative flex h-6 w-6 items-center justify-center ${className}`}>
        {[0, 1, 2, 3].map((dot) => (
          <span
            key={dot}
            className="fleet-blink absolute h-1 w-1 rounded-full bg-current"
            style={{
              top: `${dot < 2 ? 6 : 15}px`,
              left: `${dot % 2 === 0 ? 6 : 15}px`,
              animationDelay: `${dot * 180}ms`,
            }}
          />
        ))}
      </span>
    );
  }

  return (
    <span className={`relative flex h-6 w-6 items-center justify-center ${className}`}>
      <span className="fleet-ring absolute inset-0.5 rounded-full border border-transparent border-t-current border-r-current/40" />
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
    </span>
  );
}

function AgentCard({ agent, index }: { agent: AgentSnapshot; index: number }) {
  const style = styles[index % styles.length];
  const finished = agent.phase === "done" || agent.phase === "handoff" || agent.phase === "failed";

  return (
    <div
      className={`fleet-card group relative flex min-w-0 items-center gap-1.5 overflow-hidden rounded-xl border border-line/70 bg-surface/70 py-1 pl-1 pr-2 ${
        finished ? "opacity-70" : ""
      }`}
      title={`${agent.label} · ${agent.task}`}
    >
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-0 bg-gradient-to-r ${style.aura} to-transparent opacity-70`}
      />
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line/60 bg-void/40">
        <AgentGlyph kind={style.glyph} className={style.color} />
      </span>
      <span className="relative min-w-0">
        <span className="flex items-center gap-1 text-[8.5px] tracking-[0.16em] text-mist/60 uppercase">
          <span className={`h-1 w-1 rounded-full ${style.dot} ${finished ? "" : "dot-pulse"}`} />
          {providerLabel(agent)}
        </span>
        <span className="mt-0.5 flex max-w-[150px] items-center gap-1 truncate text-[10px] leading-tight text-ink/85">
          {agent.task}
        </span>
        <span className="mt-0.5 block text-[8.5px] text-mist/50">
          {phaseLabels[agent.phase]}
          {agent.hop > 1 ? ` · etapa ${agent.hop}` : ""}
        </span>
      </span>
    </div>
  );
}

export default function AgentFleet({ active }: { active: boolean }) {
  const [agents, setAgents] = useState<AgentSnapshot[]>([]);

  useEffect(() => {
    if (!active) {
      setAgents([]);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      try {
        const response = await fetch("/api/agents", { cache: "no-store" });
        if (response.ok) {
          const data = (await response.json()) as { agents?: AgentSnapshot[] };
          if (!cancelled) setAgents(data.agents ?? []);
        }
      } catch {
        // sem resposta: a próxima leitura tenta de novo
      }

      if (!cancelled) timer = setTimeout(tick, 800);
    }

    void tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active]);

  if (!active || agents.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fleet-strip relative mb-3 overflow-hidden rounded-2xl border border-line/60 bg-panel/50 px-2.5 py-2"
    >
      <span aria-hidden className="agent-shimmer absolute inset-x-0 top-0 h-px" />
      <div className="mb-1.5 flex items-center gap-1.5 text-[9px] tracking-[0.2em] text-mist/50 uppercase">
        <Sparkle className="h-2 w-2 text-accent-2" />
        agentes em campo
        <span className="h-px flex-1 bg-gradient-to-r from-line to-transparent" />
        <span className="text-mist/40">{agents.length} ativo{agents.length > 1 ? "s" : ""}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {agents.map((agent, index) => (
          <AgentCard key={agent.id} agent={agent} index={index} />
        ))}
      </div>
    </div>
  );
}
