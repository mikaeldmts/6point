"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GraphCanvas from "@/components/GraphCanvas";
import GraphExplorer from "@/components/GraphExplorer";
import NodeDrawer from "@/components/NodeDrawer";
import ChatPanel from "@/components/ChatPanel";
import EmotionAvatar from "@/components/EmotionAvatar";
import ThemeToggle from "@/components/ThemeToggle";
import { Heart, Rainbow, Sparkle, Sprinkle, Sticker } from "@/components/Doodles";
import AccessSheet from "@/components/AccessSheet";
import AgendaBell from "@/components/AgendaBell";
import QuotaBadge from "@/components/QuotaBadge";
import PushSetup from "@/components/PushSetup";
import SupportPrompt from "@/components/SupportPrompt";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { daysLeft } from "@/lib/access";
import { DEFAULT_LOGO_URL } from "@/lib/branding";
import { nodeRegion, regionUsage } from "@/lib/emotions";
import type { GraphCameraCommand } from "@/components/GraphScene3D";
import type { AccessState, MemoryEdge, MemoryNode } from "@/lib/types";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CompassIcon,
  CrosshairIcon,
  DownloadIcon,
  LayersIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@/components/icons";

type Props = {
  userId: string;
  email: string;
  initialNodes: MemoryNode[];
  initialEdges: MemoryEdge[];
  access: AccessState;
  price: number;
  logoUrl?: string;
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
  list_memory_nodes: "revisando o mapa",
  merge_memory_nodes: "mesclando memórias",
  delete_memory_node: "esquecendo assunto",
  create_agenda_event: "anotando compromisso",
  update_agenda_event: "remarcando compromisso",
  cancel_agenda_event: "cancelando compromisso",
  list_agenda: "revisando a agenda",
};

/** Altura do painel do agente, em % da tela (o mapa fica com o resto). */
const DEFAULT_CHAT_RATIO = 54;
const MIN_CHAT_RATIO = 22;
const MAX_CHAT_RATIO = 92;
const FULL_CHAT_RATIO = 92;
const CHAT_RATIO_KEY = "6point:chat-ratio";

function clampRatio(value: number) {
  return Math.min(MAX_CHAT_RATIO, Math.max(MIN_CHAT_RATIO, Math.round(value * 10) / 10));
}

function RailButton({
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
      className="flex h-8 w-8 items-center justify-center rounded-lg text-mist transition hover:bg-surface-2 hover:text-ink active:scale-95 disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

export default function Workspace({
  userId,
  email,
  initialNodes,
  initialEdges,
  access,
  price,
  logoUrl = DEFAULT_LOGO_URL,
  checkoutReturn = false,
}: Props) {
  const [nodes, setNodes] = useState<MemoryNode[]>(initialNodes);
  const [edges, setEdges] = useState<MemoryEdge[]>(initialEdges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState<string | null>(null);
  const [cameraCommand, setCameraCommand] = useState<GraphCameraCommand | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatMinimized, setChatMinimized] = useState(false);
  const [chatRatio, setChatRatio] = useState(DEFAULT_CHAT_RATIO);
  const [chatFull, setChatFull] = useState(false);
  const [dragging, setDragging] = useState(false);
  const ratioRef = useRef(DEFAULT_CHAT_RATIO);
  const splitDrag = useRef<{ startY: number; startRatio: number } | null>(null);
  const effectiveRatio = chatFull ? FULL_CHAT_RATIO : chatRatio;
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

  // O tamanho escolhido para o painel do agente fica salvo no navegador.
  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(CHAT_RATIO_KEY));
      if (Number.isFinite(stored) && stored > 0) {
        const next = clampRatio(stored);
        ratioRef.current = next;
        setChatRatio(next);
      }
    } catch {
      // localStorage bloqueado: mantém o tamanho padrão
    }
  }, []);

  // Atalhos de app: ⌘K / ctrl+K / "/" abrem o explorador, Esc fecha.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        Boolean(target) &&
        (target!.tagName === "INPUT" ||
          target!.tagName === "TEXTAREA" ||
          target!.isContentEditable);
      if ((event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing)) {
        event.preventDefault();
        setExplorerOpen(true);
      }
      if (event.key === "Escape") setExplorerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selected = useMemo(
    () => nodes.find((node) => node.id === selectedId) ?? null,
    [nodes, selectedId],
  );

  const moveCamera = useCallback(
    (type: GraphCameraCommand["type"], nodeId?: string | null) => {
      setCameraCommand({ type, nodeId: nodeId ?? null, nonce: Date.now() });
    },
    [],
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

  function exportMemory() {
    const payload = {
      app: "6point",
      exported_at: new Date().toISOString(),
      nodes,
      edges,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `6point-memoria-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("Memória exportada em JSON.");
  }

  function changeRatio(value: number, persist = false) {
    const next = clampRatio(value);
    ratioRef.current = next;
    setChatRatio(next);
    if (persist) {
      try {
        window.localStorage.setItem(CHAT_RATIO_KEY, String(next));
      } catch {
        // sem localStorage o ajuste vale só nesta sessão
      }
    }
  }

  function startSplitDrag(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (chatFull) setChatFull(false);
    splitDrag.current = { startY: event.clientY, startRatio: effectiveRatio };
    setDragging(true);
  }

  function moveSplitDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = splitDrag.current;
    if (!drag) return;
    const height = Math.max(320, window.innerHeight);
    changeRatio(drag.startRatio + ((drag.startY - event.clientY) / height) * 100);
  }

  function endSplitDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!splitDrag.current) return;
    splitDrag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    changeRatio(ratioRef.current, true);
  }

  function openNodeFromExplorer(id: string) {
    setSelectedId(id);
    moveCamera("focus", id);
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      setExplorerOpen(false);
    }
  }

  const energies = useMemo(() => regionUsage(nodes), [nodes]);

  // Região com mais memórias: é o rosto que o agente usa no chat.
  const dominantRegion = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of nodes) {
      const id = nodeRegion(node).id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    let best: string | null = null;
    let bestCount = 0;
    for (const [id, count] of counts) {
      if (count > bestCount) {
        best = id;
        bestCount = count;
      }
    }
    return best;
  }, [nodes]);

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
    <main
      className={`flex h-[100dvh] flex-col overflow-hidden overscroll-none bg-void ${
        dragging ? "select-none" : ""
      }`}
    >
      <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-void">
        {/* barra de aplicativo do mapa */}
        <header className="relative z-30 flex shrink-0 items-center justify-between gap-3 border-b-2 border-line bg-panel/80 py-2 pl-3 pr-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-line-bright/60 bg-panel-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoUrl} alt="6point" className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-semibold tracking-tight text-ink">Mapa neural</span>
                <span className="rotate-[-3deg] rounded-full border-2 border-line bg-surface-2 px-1.5 py-px text-[8.5px] font-bold tracking-wider text-ink uppercase">
                  beta
                </span>
                <Sparkle className="hidden h-2.5 w-2.5 text-accent-2 sm:block" />
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-mist">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    agent.busy ? "bg-accent-2 dot-pulse" : "bg-emerald-400 shadow-[0_0_7px_rgba(52,211,153,0.7)]"
                  }`}
                />
                <span className="truncate">
                  {agent.busy ? "agente gravando memória" : "memória viva · sincronizada"}
                </span>
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-1 lg:flex">
            {[
              { value: nodes.length, label: "nós" },
              { value: edges.length, label: "sinapses" },
              { value: energies.length, label: "regiões" },
            ].map((stat) => (
              <div
                key={stat.label}
                className="flex min-w-[58px] flex-col items-center rounded-xl border-2 border-line/70 bg-surface px-2 py-1"
              >
                <span className="font-mono text-[12px] leading-none font-semibold text-ink/90 tabular-nums">
                  {stat.value}
                </span>
                <span className="mt-0.5 text-[8.5px] tracking-[0.14em] text-mist/60 uppercase">{stat.label}</span>
              </div>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span
              className={`hidden rounded-full px-2 py-0.5 text-[9.5px] font-medium sm:inline ${
                access.hasAccess
                  ? "bg-emerald-500/12 text-emerald-300"
                  : "bg-amber-500/15 text-amber-200"
              }`}
            >
              {trialLabel}
            </span>
            <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-line/80 sm:block" />
            <button
              type="button"
              onClick={() => setExplorerOpen((open) => !open)}
              title="Buscar e explorar nós (⌘K)"
              aria-label="Buscar e explorar nós"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                explorerOpen
                  ? "border-line-bright bg-surface-2 text-ink"
                  : "border-line/70 bg-surface text-mist hover:border-line-bright hover:text-ink"
              }`}
            >
              <SearchIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setExplorerOpen((open) => !open)}
              title="Explorador de memória"
              aria-label="Explorador de memória"
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-line/70 bg-surface text-mist transition hover:border-line-bright hover:text-ink sm:flex"
            >
              <LayersIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void createNode()}
              title="Criar nó"
              aria-label="Criar nó"
              className="toon-btn flex h-8 items-center gap-1.5 rounded-xl bg-surface-2 px-2.5 text-[11px] font-semibold text-ink"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Nó</span>
            </button>
            <QuotaBadge />
            <AgendaBell userId={userId} />
            <PushSetup />
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Configurações"
              aria-label="Configurações"
              className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-line/70 bg-surface text-mist transition hover:-translate-y-px hover:border-line-bright hover:text-ink"
            >
              <SettingsIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div aria-hidden className="graph-grid pointer-events-none absolute inset-0 z-0" />

          <GraphCanvas
            nodes={nodes}
            edges={edges}
            selectedId={selectedId}
            query={query}
            regionFilter={regionFilter}
            cameraCommand={cameraCommand}
            onSelect={(id) => setSelectedId(id)}
          />

          {/* convite de apoio: só para quem entrou e ainda não assina */}
          {access.hasAccess && access.status !== "active" && !access.isAdmin && (
            <SupportPrompt
              price={price}
              nodeCount={nodes.length}
              onSupport={() => setSettingsOpen(true)}
            />
          )}

          {/* sensação de agente trabalhando: varredura de luz + aura pulsante */}
          {agent.busy && (
            <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              <div className="agent-aura absolute inset-0" />
              <div className="agent-sweep absolute inset-x-0 top-0 h-1/3" />
            </div>
          )}

          {/* trilha de ferramentas do mapa */}
          <div className="pointer-events-auto absolute right-3 top-1/2 z-20 -translate-y-1/2">
            <div className="tool-rail flex flex-col items-center gap-0.5 rounded-xl border border-line bg-panel/85 p-1 backdrop-blur-xl">
              <RailButton label="Aproximar" onClick={() => moveCamera("zoom-in")}>
                <ZoomInIcon className="h-3.5 w-3.5" />
              </RailButton>
              <RailButton label="Afastar" onClick={() => moveCamera("zoom-out")}>
                <ZoomOutIcon className="h-3.5 w-3.5" />
              </RailButton>
              <RailButton label="Recentralizar mapa" onClick={() => moveCamera("reset")}>
                <CompassIcon className="h-3.5 w-3.5" />
              </RailButton>
              <RailButton
                label="Focar nó selecionado"
                onClick={() => selectedId && moveCamera("focus", selectedId)}
                disabled={!selectedId}
              >
                <CrosshairIcon className="h-3.5 w-3.5" />
              </RailButton>
              <span aria-hidden className="my-0.5 h-px w-5 bg-line" />
              <RailButton label="Exportar memória" onClick={exportMemory}>
                <DownloadIcon className="h-3.5 w-3.5" />
              </RailButton>
              <RailButton
                label={chatMinimized ? "Mostrar agente" : "Ampliar mapa"}
                onClick={() => setChatMinimized((value) => !value)}
              >
                {chatMinimized ? (
                  <ChevronDownIcon className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUpIcon className="h-3.5 w-3.5" />
                )}
              </RailButton>
            </div>
          </div>

          {regionFilter && (
            <button
              type="button"
              onClick={() => setRegionFilter(null)}
              className="absolute left-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-line-bright bg-panel/85 px-2.5 py-1 text-[10px] text-mist backdrop-blur transition hover:text-ink"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-accent-2" />
              filtrando região
              <span className="text-mist/50">· limpar</span>
            </button>
          )}

          {nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-8">
              <div className="toon-card relative max-w-[280px] bg-panel/90 px-5 py-5 text-center backdrop-blur">
                <Sprinkle />
                <Rainbow className="animate-bob mx-auto mb-1 h-12 w-20" />
                <p className="text-[12.5px] font-bold text-ink">Sua memória está vazia</p>
                <p className="mt-1 text-[11px] leading-relaxed text-mist">
                  Converse com o agente abaixo ou toque em <span className="font-bold text-ink">+</span> para
                  criar o primeiro nó do mapa.
                </p>
                <Sticker className="mt-2.5" alt>
                  <Heart className="h-3 w-3 text-accent-2 heart-pop" /> primeiro nó
                </Sticker>
              </div>
            </div>
          )}

          {agent.busy && (
            <div className="pointer-events-none absolute bottom-3 right-3 z-20">
              <div className="flex items-center gap-2 rounded-full border border-accent-2/25 bg-panel/85 px-3 py-1.5 font-mono text-[10px] text-mist shadow-[0_12px_36px_-16px_rgba(139,92,246,0.9)] backdrop-blur">
                <EmotionAvatar
                  region={dominantRegion}
                  size={20}
                  state={agent.tool ? "working" : "thinking"}
                  label=""
                />
                <span className="tracking-[0.12em] uppercase">agente trabalhando</span>
                <span className="h-3 w-px bg-line" />
                <span className="text-ink/80">
                  {agent.tool ? (workingLabels[agent.tool] ?? "organizando ideias") : "pensando"}
                </span>
              </div>
            </div>
          )}

          {energies.length > 0 && (
            <div className="absolute bottom-3 left-3 z-20 hidden max-w-[250px] rounded-xl border border-line/70 bg-panel/75 px-2.5 py-2 backdrop-blur-md sm:block">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[9px] tracking-[0.18em] text-mist/60 uppercase">
                  <span className="h-1 w-1 rounded-full bg-ink-soft" />
                  energia dos assuntos
                </span>
                <button
                  type="button"
                  onClick={() => setExplorerOpen(true)}
                  className="text-[9px] text-mist/50 transition hover:text-ink"
                >
                  explorar →
                </button>
              </div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                {energies.slice(0, 6).map(({ region, count }) => (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => setRegionFilter(region.id)}
                    title={`Filtrar por ${region.label}`}
                    className={`flex items-center gap-1 text-[9.5px] transition hover:text-ink ${
                      regionFilter === region.id ? "text-ink" : "text-mist"
                    }`}
                  >
                    <EmotionAvatar region={region.id} size={16} lazy still label="" />
                    {region.label.split(" ")[0]}
                    <span className="text-mist/40">{count}</span>
                  </button>
                ))}
                {energies.length > 6 && (
                  <span className="text-[9.5px] text-mist/40">+{energies.length - 6}</span>
                )}
              </div>
            </div>
          )}

          {explorerOpen && (
            <GraphExplorer
              nodes={nodes}
              edges={edges}
              query={query}
              onQuery={setQuery}
              region={regionFilter}
              onRegion={setRegionFilter}
              selectedId={selectedId}
              onSelect={openNodeFromExplorer}
              onFocus={(id) => moveCamera("focus", id)}
              onClose={() => setExplorerOpen(false)}
              onExport={exportMemory}
            />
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
        </div>
      </section>

      {!chatMinimized && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Redimensionar o painel do agente"
          aria-valuemin={MIN_CHAT_RATIO}
          aria-valuemax={MAX_CHAT_RATIO}
          aria-valuenow={Math.round(effectiveRatio)}
          tabIndex={0}
          onPointerDown={startSplitDrag}
          onPointerMove={moveSplitDrag}
          onPointerUp={endSplitDrag}
          onPointerCancel={endSplitDrag}
          onDoubleClick={() => changeRatio(DEFAULT_CHAT_RATIO, true)}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              changeRatio(ratioRef.current + 4, true);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              changeRatio(ratioRef.current - 4, true);
            } else if (event.key === "Home") {
              event.preventDefault();
              changeRatio(DEFAULT_CHAT_RATIO, true);
            }
          }}
          title="Arraste para redimensionar · duplo clique restaura · setas ajustam"
          className={`group relative z-20 flex h-2.5 shrink-0 touch-none cursor-row-resize items-center justify-center border-y border-line/60 transition-colors focus:outline-none focus-visible:bg-surface ${
            dragging ? "bg-surface" : "bg-void hover:bg-surface/70"
          }`}
        >
          <span
            aria-hidden
            className={`h-0.5 w-12 rounded-full transition-colors ${
              dragging ? "bg-accent-2" : "bg-line-bright/60 group-hover:bg-accent-2/70"
            }`}
          />
        </div>
      )}

      {chatMinimized ? (
        <button
          type="button"
          onClick={() => setChatMinimized(false)}
          className="group flex shrink-0 items-center justify-between gap-3 border-t border-line/60 bg-void px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] font-mono text-[10.5px] text-mist transition hover:bg-surface hover:text-ink"
        >
          <span className="flex items-center gap-2 tracking-[0.18em] uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]" />
            agente minimizado
            <Sparkle className="h-2.5 w-2.5 text-accent-2" />
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-line/70 px-2 py-0.5 text-[10px] transition group-hover:border-line-bright">
            abrir chat
            <ChevronUpIcon className="h-3 w-3" />
          </span>
        </button>
      ) : (
        <section
          className="relative min-h-0 shrink-0"
          style={{ height: `${effectiveRatio}%` }}
        >
          <ChatPanel
            hasAccess={access.hasAccess}
            price={price}
            nodeCount={nodes.length}
            region={dominantRegion}
            onMemoryChange={() => void refresh()}
            onOpenSettings={() => setSettingsOpen(true)}
            onMinimize={() => setChatMinimized(true)}
            onActivity={setAgent}
            onOpenMap={() => setExplorerOpen(true)}
            fullHeight={chatFull}
            onToggleFull={() => setChatFull((value) => !value)}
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
