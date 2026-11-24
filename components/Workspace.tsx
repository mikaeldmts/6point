"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GraphCanvas from "@/components/GraphCanvas";
import NodeDrawer from "@/components/NodeDrawer";
import ChatPanel from "@/components/ChatPanel";
import AccessSheet from "@/components/AccessSheet";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { daysLeft } from "@/lib/access";
import { regionUsage } from "@/lib/emotions";
import type { AccessState, MemoryEdge, MemoryNode } from "@/lib/types";
import { ChevronUpIcon, CloseIcon, PlusIcon, SearchIcon, SettingsIcon } from "@/components/icons";

type Props = {
  userId: string;
  email: string;
  initialNodes: MemoryNode[];
  initialEdges: MemoryEdge[];
  access: AccessState;
  price: number;
  checkoutReturn?: boolean;
};

function tempId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Texto do selo "agente trabalhando", por ferramenta em execução.
const workingLabels: Record<string, string> = {
  create_memory_node: "criando nó",
  update_memory_node: "atualizando memória",
  link_memory_nodes: "conectando nós",
  search_memory: "consultando memória",
};

export default function Workspace({
  userId,
  email,
  initialNodes,
  initialEdges,
  access,
  price,
  checkoutReturn = false,
}: Props) {
  const [nodes, setNodes] = useState<MemoryNode[]>(initialNodes);
  const [edges, setEdges] = useState<MemoryEdge[]>(initialEdges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatMinimized, setChatMinimized] = useState(false);
  const [agent, setAgent] = useState<{ busy: boolean; tool: string | null }>({
    busy: false,
    tool: null,
  });
  const [notice, setNotice] = useState<string | null>(
    checkoutReturn ? "Recebemos seu retorno do Mercado Pago. A ativação pode levar alguns instantes." : null,
  );

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/nodes", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { nodes: MemoryNode[]; edges: MemoryEdge[] };
      setNodes(data.nodes ?? []);
      setEdges(data.edges ?? []);
    } catch {
      // silencioso: o grafo atual continua na tela
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => void refresh(), 300);
  }, [refresh]);

  // Realtime: a IA grava nós/arestas => o grafo se atualiza sozinho.
  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof createSupabaseBrowserClient>["channel"]> | null = null;
    try {
      const supabase = createSupabaseBrowserClient();
      channel = supabase
        .channel(`memory-${userId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "memory_nodes", filter: `user_id=eq.${userId}` },
          scheduleRefresh,
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "memory_edges", filter: `user_id=eq.${userId}` },
          scheduleRefresh,
        )
        .subscribe();
    } catch {
      // Realtime indisponível: o refresh após o chat continua funcionando.
    }

    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      if (channel) {
        try {
          createSupabaseBrowserClient().removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [scheduleRefresh, userId]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  const selected = useMemo(
    () => nodes.find((node) => node.id === selectedId) ?? null,
    [nodes, selectedId],
  );

  async function createNode() {
    const optimisticId = tempId("temp");
    const optimistic: MemoryNode = {
      id: optimisticId,
      title: "Novo nó",
      content: "",
      emotion: "interesse",
      emotion_region: "curiosidade",
      created_at: new Date().toISOString(),
    };

    setNodes((previous) => [optimistic, ...previous]);
    setSelectedId(optimisticId);

    try {
      const response = await fetch("/api/nodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Novo nó",
          content: "",
          emotion: "interesse",
          emotion_region: "curiosidade",
        }),
      });
      const data = (await response.json()) as { node?: MemoryNode };
      if (!response.ok || !data.node) throw new Error("create_failed");

      setNodes((previous) => previous.map((node) => (node.id === optimisticId ? data.node! : node)));
      setSelectedId((current) => (current === optimisticId ? data.node!.id : current));
    } catch {
      setNodes((previous) => previous.filter((node) => node.id !== optimisticId));
      setSelectedId(null);
      setNotice("Não foi possível criar o nó.");
    }
  }

  async function saveNode(id: string, patch: { title: string; content: string }) {
    setNodes((previous) =>
      previous.map((node) => (node.id === id ? { ...node, ...patch, updated_at: new Date().toISOString() } : node)),
    );

    if (id.startsWith("temp-")) {
      try {
        const response = await fetch("/api/nodes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = (await response.json()) as { node?: MemoryNode };
        if (!response.ok || !data.node) throw new Error("create_failed");

        setNodes((previous) => previous.map((node) => (node.id === id ? data.node! : node)));
        setSelectedId((current) => (current === id ? data.node!.id : current));
      } catch {
        setNodes((previous) => previous.filter((node) => node.id !== id));
        setSelectedId(null);
        setNotice("Não foi possível salvar o novo nó.");
      }
      return;
    }

    try {
      const response = await fetch(`/api/nodes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error("save_failed");
    } catch {
      setNotice("Falha ao salvar o nó. Recarregando…");
      await refresh();
    }
  }

  async function deleteNode(id: string) {
    setNodes((previous) => previous.filter((node) => node.id !== id));
    setEdges((previous) => previous.filter((edge) => edge.source_id !== id && edge.target_id !== id));
    if (id.startsWith("temp-")) return;

    try {
      const response = await fetch(`/api/nodes/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("delete_failed");
    } catch {
      setNotice("Falha ao excluir o nó.");
      await refresh();
    }
  }

  async function createEdge(sourceId: string, targetId: string, label: string) {
    if (sourceId.startsWith("temp-") || targetId.startsWith("temp-")) {
      setNotice("Salve o nó antes de criar conexões.");
      return;
    }

    const optimisticId = tempId("temp-edge");
    const optimistic: MemoryEdge = {
      id: optimisticId,
      source_id: sourceId,
      target_id: targetId,
      label: label || null,
    };
    setEdges((previous) => [...previous, optimistic]);

    try {
      const response = await fetch("/api/edges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_id: sourceId, target_id: targetId, label: label || null }),
      });
      const data = (await response.json()) as { edge?: MemoryEdge };
      if (!response.ok || !data.edge) throw new Error("edge_failed");

      setEdges((previous) =>
        previous.map((edge) => (edge.id === optimisticId ? data.edge! : edge)),
      );
    } catch {
      setEdges((previous) => previous.filter((edge) => edge.id !== optimisticId));
      setNotice("Não foi possível criar a conexão.");
    }
  }

  async function deleteEdge(id: string) {
    const snapshot = edges;
    setEdges((previous) => previous.filter((edge) => edge.id !== id));
    if (id.startsWith("temp-")) return;

    try {
      const response = await fetch(`/api/edges/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("edge_delete_failed");
    } catch {
      setEdges(snapshot);
      setNotice("Não foi possível remover a conexão.");
    }
  }

  const energies = useMemo(() => regionUsage(nodes), [nodes]);

  const trialDays = daysLeft(access.trialEndsAt);
  const trialLabel =
    access.status === "trial" && trialDays !== null
      ? trialDays > 0
        ? `Teste · ${trialDays}d`
        : "Teste expirado"
      : access.status === "active"
        ? "Pro"
        : "Sem acesso";

  return (
    <main className="flex h-[100dvh] flex-col overflow-hidden overscroll-none bg-void">
      <section
        className={`relative flex min-h-0 flex-col overflow-hidden border-b border-line bg-[radial-gradient(circle_at_50%_40%,rgba(76,29,149,0.16),transparent_70%)] ${
          chatMinimized ? "flex-1" : "h-[45%] min-h-[220px] shrink-0"
        }`}
      >
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          selectedId={selectedId}
          query={query}
          onSelect={(id) => setSelectedId(id)}
        />

        {/* sensação de agente trabalhando: varredura de luz + aura pulsante */}
        {agent.busy && (
          <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
            <div className="agent-aura absolute inset-0" />
            <div className="agent-sweep absolute inset-x-0 top-0 h-1/3" />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-panel/80 px-3 py-1.5 backdrop-blur">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="6point" className="h-4 w-4 rounded-sm object-cover ring-1 ring-white/10" />
            <span className="text-[11px] font-semibold tracking-[0.25em] uppercase">6point</span>
            <span className="h-1 w-1 rounded-full bg-mist/50" />
            <span className="text-[10px] text-mist">
              {nodes.length} nós · {edges.length} conexões
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9px] font-medium ${
                access.hasAccess
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-amber-500/15 text-amber-200"
              }`}
            >
              {trialLabel}
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen((open) => !open)}
              aria-label="Buscar nós"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-panel/80 text-mist backdrop-blur transition hover:text-ink"
            >
              <SearchIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void createNode()}
              aria-label="Criar nó"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
            >
              <PlusIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Configurações"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-panel/80 text-mist backdrop-blur transition hover:text-ink"
            >
              <SettingsIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="pointer-events-auto absolute inset-x-3 top-14 z-20 flex items-center gap-2 rounded-xl border border-line bg-panel/95 px-2.5 py-1.5 backdrop-blur">
            <SearchIcon className="h-3.5 w-3.5 text-mist" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filtrar nós por título ou conteúdo…"
              className="flex-1 bg-transparent text-xs outline-none placeholder:text-mist/50"
            />
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSearchOpen(false);
              }}
              aria-label="Limpar busca"
              className="text-mist transition hover:text-ink"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-8">
            <p className="max-w-[240px] text-center text-[11px] leading-relaxed text-mist/70">
              Sua memória está vazia. Converse com o agente abaixo ou toque em <span className="text-white/80">+</span>{" "}
              para criar o primeiro nó.
            </p>
          </div>
        )}

        {agent.busy && (
          <div className="pointer-events-none absolute bottom-3 right-3 z-20">
            <div className="flex items-center gap-2 rounded-full border border-accent-2/25 bg-panel/85 px-3 py-1.5 font-mono text-[10px] text-mist shadow-[0_12px_36px_-16px_rgba(139,92,246,0.9)] backdrop-blur">
              <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                <span className="absolute inset-0 rounded-full border border-accent-2/20" />
                <span className="agent-orbit absolute inset-0 rounded-full border border-transparent border-t-accent-2 border-r-accent-2/60" />
                <span className="dot-pulse h-1 w-1 rounded-full bg-accent-2" />
              </span>
              <span className="tracking-[0.12em] uppercase">agente trabalhando</span>
              <span className="h-3 w-px bg-line" />
              <span className="text-ink/80">
                {agent.tool ? (workingLabels[agent.tool] ?? "organizando ideias") : "pensando"}
              </span>
            </div>
          </div>
        )}

        {energies.length > 0 && (
          <div className="pointer-events-auto absolute bottom-3 left-3 z-20 hidden max-w-[240px] rounded-xl border border-line/70 bg-panel/70 px-2.5 py-2 backdrop-blur sm:block">
            <div className="mb-1.5 flex items-center gap-1.5 text-[9px] tracking-[0.18em] text-mist/60 uppercase">
              <span className="h-1 w-1 rounded-full bg-white/40" />
              energia dos assuntos
            </div>
            <div className="flex flex-wrap gap-x-2.5 gap-y-1">
              {energies.slice(0, 6).map(({ region, count }) => (
                <span key={region.id} className="flex items-center gap-1 text-[9.5px] text-mist">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: region.color, boxShadow: `0 0 6px ${region.color}` }}
                  />
                  {region.label.split(" ")[0]}
                  <span className="text-mist/40">{count}</span>
                </span>
              ))}
              {energies.length > 6 && (
                <span className="text-[9.5px] text-mist/40">+{energies.length - 6}</span>
              )}
            </div>
          </div>
        )}

        {selected && (
          <NodeDrawer
            node={selected}
            nodes={nodes}
            edges={edges}
            onClose={() => setSelectedId(null)}
            onSave={saveNode}
            onDelete={deleteNode}
            onCreateEdge={createEdge}
            onDeleteEdge={deleteEdge}
          />
        )}
      </section>

      {chatMinimized ? (
        <button
          type="button"
          onClick={() => setChatMinimized(false)}
          className="group flex shrink-0 items-center justify-between gap-3 border-t border-line/60 bg-void px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] font-mono text-[10.5px] text-mist transition hover:bg-white/[0.02] hover:text-ink"
        >
          <span className="flex items-center gap-2 tracking-[0.18em] uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
            agente minimizado
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-line/70 px-2 py-0.5 text-[10px] transition group-hover:border-white/20">
            abrir chat
            <ChevronUpIcon className="h-3 w-3" />
          </span>
        </button>
      ) : (
        <section className="relative min-h-0 flex-1">
          <ChatPanel
            hasAccess={access.hasAccess}
            price={price}
            onMemoryChange={() => void refresh()}
            onOpenSettings={() => setSettingsOpen(true)}
            onMinimize={() => setChatMinimized(true)}
            onActivity={setAgent}
          />
        </section>
      )}

      {notice && (
        <button
          type="button"
          onClick={() => setNotice(null)}
          className="rise-in fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl border border-line bg-panel/95 px-4 py-2.5 text-center text-[11px] text-mist shadow-xl backdrop-blur"
        >
          {notice}
        </button>
      )}

      {settingsOpen && (
        <AccessSheet
          userId={userId}
          email={email}
          access={access}
          price={price}
          onClose={() => setSettingsOpen(false)}
        />
      )}

    </main>
  );
}
