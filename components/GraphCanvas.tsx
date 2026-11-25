"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MemoryEdge, MemoryNode } from "@/lib/types";
import { nodeAnchor, nodeRegion } from "@/lib/emotions";
import { useTheme } from "@/lib/use-theme";
import type {
  Graph3DNode,
  Graph3DLink,
  GraphCameraCommand,
  GraphScene3DProps,
} from "@/components/GraphScene3D";

// three + canvas ficam num chunk carregado só no navegador.
const GraphScene3D = dynamic(() => import("@/components/GraphScene3D"), {
  ssr: false,
}) as unknown as React.ComponentType<GraphScene3DProps>;

type Position = { x: number; y: number; z: number };

type Props = {
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  selectedId: string | null;
  query: string;
  regionFilter?: string | null;
  cameraCommand?: GraphCameraCommand | null;
  onSelect: (id: string | null) => void;
};

export default function GraphCanvas({
  nodes,
  edges,
  selectedId,
  query,
  regionFilter = null,
  cameraCommand = null,
  onSelect,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, Position>());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const theme = useTheme();

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({ width: Math.max(1, rect.width), height: Math.max(1, rect.height) });
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Filtro por região: só as constelações escolhidas ficam no mapa.
  const visibleNodes = useMemo(
    () => (regionFilter ? nodes.filter((node) => nodeRegion(node).id === regionFilter) : nodes),
    [nodes, regionFilter],
  );

  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((node) => node.id)),
    [visibleNodes],
  );

  const matchedIds = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return null;
    return new Set(
      visibleNodes
        .filter(
          (node) =>
            node.title.toLowerCase().includes(term) ||
            node.content.toLowerCase().includes(term),
        )
        .map((node) => node.id),
    );
  }, [query, visibleNodes]);

  /**
   * Os objetos de nó são reaproveitados por id e atualizados no lugar: o
   * force-graph reconstrói as malhas 3D quando o objeto de dados muda, então
   * isso evita recriar o grafo inteiro a cada nó novo, clique ou busca.
   */
  const nodeCache = useRef(new Map<string, Graph3DNode>());

  const graphNodes = useMemo<Graph3DNode[]>(() => {
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.source_id, (degree.get(edge.source_id) ?? 0) + 1);
      degree.set(edge.target_id, (degree.get(edge.target_id) ?? 0) + 1);
    }

    const cache = nodeCache.current;
    const next: Graph3DNode[] = [];
    const alive = new Set(visibleNodes.map((node) => node.id));

    for (const node of visibleNodes) {
      const val = 1 + Math.min(6, degree.get(node.id) ?? 0) * 0.8;
      const cached = cache.get(node.id);

      if (cached) {
        Object.assign(cached, node);
        cached.val = val;
        next.push(cached);
        continue;
      }

      // Cada assunto nasce na região cerebral do seu sentimento.
      const [anchorX, anchorY, anchorZ] = nodeAnchor(node);
      const stored = positions.current.get(node.id);
      const usable =
        stored && Number.isFinite(stored.x) && Math.hypot(stored.x, stored.y, stored.z) < 600
          ? stored
          : null;

      const created: Graph3DNode = {
        ...node,
        val,
        x: usable?.x ?? anchorX,
        y: usable?.y ?? anchorY,
        z: usable?.z ?? anchorZ,
      };

      cache.set(node.id, created);
      next.push(created);
    }

    for (const id of cache.keys()) {
      if (!alive.has(id)) cache.delete(id);
    }

    return next;
  }, [edges, visibleNodes]);

  // Nós otimistas ("temp-") são os que a IA/usuário está criando neste instante.
  const workingIds = useMemo(
    () => new Set(visibleNodes.filter((node) => node.id.startsWith("temp-")).map((node) => node.id)),
    [visibleNodes],
  );

  const graphLinks = useMemo<Graph3DLink[]>(
    () =>
      edges
        .filter((edge) => visibleIds.has(edge.source_id) && visibleIds.has(edge.target_id))
        .map((edge) => ({
          id: edge.id,
          source: edge.source_id,
          target: edge.target_id,
          label: edge.label,
        })),
    [edges, visibleIds],
  );

  // O force-graph muta os objetos de nó no lugar; guardamos x/y/z para o layout não "pular".
  const persistPositions = useCallback(() => {
    for (const node of graphNodes) {
      if (typeof node.x === "number" && typeof node.y === "number" && typeof node.z === "number") {
        positions.current.set(node.id, { x: node.x, y: node.y, z: node.z });
      }
    }
  }, [graphNodes]);

  return (
    <div ref={containerRef} className="absolute inset-0">
      {size.width > 0 && (
        <GraphScene3D
          nodes={graphNodes}
          links={graphLinks}
          matchedIds={matchedIds}
          selectedId={selectedId}
          workingIds={workingIds}
          width={size.width}
          height={size.height}
          light={theme === "light"}
          cameraCommand={cameraCommand}
          onSelect={onSelect}
          onEngineStop={persistPositions}
        />
      )}
    </div>
  );
}
