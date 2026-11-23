"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MemoryEdge, MemoryNode } from "@/lib/types";

// Carregado apenas no navegador (canvas + d3), como pede o react-force-graph.
const ForceGraph2D = dynamic(() => import("react-force-graph-2d").then((mod) => mod.default), {
  ssr: false,
}) as unknown as React.ComponentType<Record<string, unknown>>;

type GraphNode = MemoryNode & { val: number; x?: number; y?: number };

type Props = {
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  selectedId: string | null;
  query: string;
  onSelect: (id: string | null) => void;
};

export default function GraphCanvas({ nodes, edges, selectedId, query, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const [size, setSize] = useState({ width: 0, height: 0 });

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

  const matchedIds = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return null;
    return new Set(
      nodes
        .filter((node) => node.title.toLowerCase().includes(term) || node.content.toLowerCase().includes(term))
        .map((node) => node.id),
    );
  }, [nodes, query]);

  const graphData = useMemo(() => {
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.source_id, (degree.get(edge.source_id) ?? 0) + 1);
      degree.set(edge.target_id, (degree.get(edge.target_id) ?? 0) + 1);
    }

    return {
      nodes: nodes.map((node) => ({
        ...node,
        val: 1 + Math.min(6, degree.get(node.id) ?? 0) * 0.8,
        ...(positions.current.get(node.id) ?? {}),
      })) as GraphNode[],
      links: edges.map((edge) => ({
        id: edge.id,
        source: edge.source_id,
        target: edge.target_id,
        label: edge.label,
      })),
    };
  }, [nodes, edges]);

  // O force-graph muta os objetos de nó no lugar; guardamos as posições para o layout não "pular".
  function persistPositions() {
    for (const node of graphData.nodes) {
      if (typeof node.x === "number" && typeof node.y === "number") {
        positions.current.set(node.id, { x: node.x, y: node.y });
      }
    }
  }

  return (
    <div ref={containerRef} className="absolute inset-0">
      {size.width > 0 && (
        <ForceGraph2D
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          nodeRelSize={4}
          nodeId="id"
          nodeVal={(node: GraphNode) => node.val}
          nodeLabel={(node: GraphNode) => node.title}
          nodeColor={() => "#f5f5f5"}
          linkColor={() => "rgba(255,255,255,0.22)"}
          linkWidth={1}
          linkDirectionalParticles={2}
          linkDirectionalParticleWidth={1.6}
          linkDirectionalParticleSpeed={0.004}
          linkDirectionalParticleColor={() => "#a3a3a3"}
          d3VelocityDecay={0.32}
          cooldownTicks={140}
          warmupTicks={20}
          onEngineStop={persistPositions}
          onBackgroundClick={() => onSelect(null)}
          nodeCanvasObject={(node: GraphNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
            const isDimmed = matchedIds ? !matchedIds.has(node.id) : false;
            const isSelected = selectedId === node.id;
            const radius = 2.6 + Math.sqrt(node.val) * 2.6;

            ctx.globalAlpha = isDimmed ? 0.18 : 1;

            // halo
            const glow = ctx.createRadialGradient(node.x ?? 0, node.y ?? 0, 0, node.x ?? 0, node.y ?? 0, radius * 4.2);
            glow.addColorStop(0, isSelected ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.22)");
            glow.addColorStop(1, "rgba(255,255,255,0)");
            ctx.beginPath();
            ctx.arc(node.x ?? 0, node.y ?? 0, radius * 4.2, 0, Math.PI * 2);
            ctx.fillStyle = glow;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(node.x ?? 0, node.y ?? 0, radius, 0, Math.PI * 2);
            ctx.fillStyle = isSelected ? "#ffffff" : "#d4d4d4";
            ctx.fill();

            if (isSelected) {
              ctx.beginPath();
              ctx.arc(node.x ?? 0, node.y ?? 0, radius + 2.4, 0, Math.PI * 2);
              ctx.strokeStyle = "#a3a3a3";
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }

            if (globalScale > 0.9 || isSelected || (matchedIds && matchedIds.has(node.id))) {
              const fontSize = Math.max(9, 11 / globalScale);
              ctx.font = `${fontSize}px ui-sans-serif, system-ui, sans-serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "top";
              ctx.fillStyle = isSelected ? "#ffffff" : "rgba(226,232,240,0.78)";
              const label = node.title.length > 26 ? `${node.title.slice(0, 26)}…` : node.title;
              ctx.fillText(label, node.x ?? 0, (node.y ?? 0) + radius + 4);
            }

            ctx.globalAlpha = 1;
          }}
          onNodeClick={(node: GraphNode) => onSelect(node.id)}
        />
      )}
    </div>
  );
}
