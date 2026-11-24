"use client";

import { useEffect, useMemo, useRef } from "react";
import type { MemoryEdge, MemoryNode } from "@/lib/types";
import { EMOTION_REGIONS, nodeRegion } from "@/lib/emotions";
import { CloseIcon, DownloadIcon, SearchIcon } from "@/components/icons";

type Props = {
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  query: string;
  onQuery: (value: string) => void;
  region: string | null;
  onRegion: (value: string | null) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onFocus: (id: string) => void;
  onClose: () => void;
  onExport: () => void;
};

function updatedAt(node: MemoryNode) {
  return node.updated_at ?? node.created_at ?? "";
}

export default function GraphExplorer({
  nodes,
  edges,
  query,
  onQuery,
  region,
  onRegion,
  selectedId,
  onSelect,
  onFocus,
  onClose,
  onExport,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const node of nodes) {
      const id = nodeRegion(node).id;
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [nodes]);

  const degree = useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of edges) {
      map.set(edge.source_id, (map.get(edge.source_id) ?? 0) + 1);
      map.set(edge.target_id, (map.get(edge.target_id) ?? 0) + 1);
    }
    return map;
  }, [edges]);

  const regions = useMemo(
    () =>
      EMOTION_REGIONS.filter((item) => counts.has(item.id)).sort(
        (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0),
      ),
    [counts],
  );

  const term = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      nodes
        .filter((node) => {
          if (region && nodeRegion(node).id !== region) return false;
          if (!term) return true;
          return (
            node.title.toLowerCase().includes(term) ||
            node.content.toLowerCase().includes(term)
          );
        })
        .sort((a, b) => updatedAt(b).localeCompare(updatedAt(a)))
        .slice(0, 80),
    [nodes, region, term],
  );

  return (
    <aside
      aria-label="Explorador de memória"
      className="rise-in absolute inset-y-0 right-0 z-30 flex w-full max-w-[330px] flex-col border-l border-line bg-panel/95 shadow-[-30px_0_60px_-30px_rgba(0,0,0,0.9)] backdrop-blur-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line/70 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-tight text-ink">Explorador</p>
          <p className="text-[10px] text-mist">
            {results.length} de {nodes.length} nós · {edges.length} sinapses
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onExport}
            title="Exportar memória em JSON"
            aria-label="Exportar memória"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-line/70 bg-white/[0.02] text-mist transition hover:border-white/20 hover:text-ink"
          >
            <DownloadIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Fechar explorador"
            aria-label="Fechar explorador"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-line/70 bg-white/[0.02] text-mist transition hover:border-white/20 hover:text-ink"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2 border-b border-line/60 px-3 py-2.5">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-void/70 px-2.5 py-1.5 transition focus-within:border-white/25">
          <SearchIcon className="h-3.5 w-3.5 shrink-0 text-mist" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Buscar título ou conteúdo…"
            className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none placeholder:text-mist/50"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQuery("")}
              aria-label="Limpar busca"
              className="text-mist transition hover:text-ink"
            >
              <CloseIcon className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="-mx-0.5 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => onRegion(null)}
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] transition ${
              region === null
                ? "border-white/25 bg-white/10 text-ink"
                : "border-line bg-white/[0.02] text-mist hover:text-ink"
            }`}
          >
            tudo
          </button>
          {regions.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onRegion(region === item.id ? null : item.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] transition ${
                region === item.id
                  ? "border-white/25 bg-white/10 text-ink"
                  : "border-line bg-white/[0.02] text-mist hover:text-ink"
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label.split(" ")[0]}
              <span className="text-mist/50">{counts.get(item.id)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        {results.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[11px] leading-relaxed text-mist/70">
            {nodes.length === 0
              ? "Nenhum nó ainda. Converse com o agente para começar o mapa."
              : "Nenhum nó encontrado com esse filtro."}
          </p>
        ) : (
          <ul className="space-y-1">
            {results.map((node) => {
              const itemRegion = nodeRegion(node);
              const active = selectedId === node.id;
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(node.id);
                      onFocus(node.id);
                    }}
                    className={`group w-full rounded-xl border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-white/20 bg-white/[0.06]"
                        : "border-transparent hover:border-line hover:bg-white/[0.03]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: itemRegion.color,
                          boxShadow: `0 0 7px ${itemRegion.color}`,
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-ink/90">
                        {node.title}
                      </span>
                      <span className="shrink-0 font-mono text-[9px] text-mist/50">
                        {degree.get(node.id) ?? 0}
                      </span>
                    </div>
                    {node.content && (
                      <p className="mt-0.5 line-clamp-2 pl-3.5 text-[10px] leading-snug text-mist/70">
                        {node.content}
                      </p>
                    )}
                    <p className="mt-1 pl-3.5 text-[9px] tracking-wide text-mist/45">
                      {node.emotion ?? itemRegion.label}
                      <span className="text-mist/25"> · {itemRegion.label}</span>
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
