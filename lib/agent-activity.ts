/**
 * Registro dos agentes que estão trabalhando AGORA.
 *
 * Quando um pedido é dividido, várias chaves de IA trabalham em paralelo (e cada
 * uma pode passar a atividade adiante para outra chave). O frontend não vê isso
 * pelo stream — o stream só começa depois que os agentes terminaram. Por isso o
 * coordenador anota aqui quem está trabalhando, em qual atividade e em que fase,
 * e a interface consulta `/api/agents` enquanto o chat está ocupado para mostrar
 * uma animação para cada agente.
 *
 * O estado vive no processo (como o cooldown e o orçamento em `lib/ai.ts`). Em
 * serverless cada instância tem o seu; a interface só mostra o que a instância
 * que atendeu o pedido registrou, e isso some sozinho depois de alguns segundos.
 */

export type AgentRole = "planner" | "worker" | "continuity";

export type AgentPhase = "planning" | "working" | "continuing" | "done" | "failed" | "handoff";

export type AgentSnapshot = {
  id: string;
  /** Chave/provedor que está executando (ex.: `groq-3`). */
  providerId: string;
  /** Nome legível do provedor + modelo. */
  label: string;
  role: AgentRole;
  /** Atividade que este agente está executando (texto curto). */
  task: string;
  phase: AgentPhase;
  /** Quantas chaves já passaram por esta atividade (1 = primeira). */
  hop: number;
  startedAt: number;
  updatedAt: number;
};

/** Quanto tempo um agente terminado continua visível (a animação de saída). */
const LINGER_MS = 2_600;
/** Depois disso o registro é lixo: o processo pode ter perdido o fim do trabalho. */
const MAX_AGE_MS = 120_000;
const MAX_AGENTS = 12;

type Registry = { agents: Map<string, AgentSnapshot> };

const RUNTIME_KEY = "__sixpoint_agent_activity__";
const runtime: Registry = ((
  globalThis as typeof globalThis & { [RUNTIME_KEY]?: Registry }
)[RUNTIME_KEY] ??= { agents: new Map() });

function prune(now: number) {
  for (const [id, agent] of runtime.agents) {
    const finished = agent.phase === "done" || agent.phase === "failed" || agent.phase === "handoff";
    const age = now - agent.updatedAt;
    if ((finished && age > LINGER_MS) || now - agent.startedAt > MAX_AGE_MS) {
      runtime.agents.delete(id);
    }
  }

  if (runtime.agents.size > MAX_AGENTS) {
    const oldest = [...runtime.agents.values()]
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(0, runtime.agents.size - MAX_AGENTS);
    for (const agent of oldest) runtime.agents.delete(agent.id);
  }
}

let counter = 0;

/** Um agente começou a trabalhar. Devolve o id para as atualizações seguintes. */
export function beginAgent(input: {
  providerId: string;
  label: string;
  role: AgentRole;
  task: string;
  hop?: number;
}): string {
  const now = Date.now();
  prune(now);
  counter += 1;
  const id = `agent-${now.toString(36)}-${counter.toString(36)}`;

  runtime.agents.set(id, {
    id,
    providerId: input.providerId,
    label: input.label,
    role: input.role,
    task: input.task.slice(0, 90),
    phase: input.role === "planner" ? "planning" : "working",
    hop: input.hop ?? 1,
    startedAt: now,
    updatedAt: now,
  });

  return id;
}

/** Atualiza a fase/atividade de um agente que já está registrado. */
export function updateAgent(
  id: string,
  patch: Partial<Pick<AgentSnapshot, "phase" | "task" | "hop" | "label" | "providerId">>,
) {
  const agent = runtime.agents.get(id);
  if (!agent) return;
  runtime.agents.set(id, { ...agent, ...patch, updatedAt: Date.now() });
}

/** Fecha o registro. `done`/`failed`/`handoff` somem depois de alguns segundos. */
export function endAgent(id: string, phase: AgentPhase = "done") {
  updateAgent(id, { phase });
}

/** Agentes visíveis agora, do mais antigo para o mais novo (ordem estável na UI). */
export function activeAgents(): AgentSnapshot[] {
  prune(Date.now());
  return [...runtime.agents.values()].sort((a, b) => a.startedAt - b.startedAt);
}
