"use client";

import { useEffect, useState } from "react";
import type { MemoryEdge, MemoryNode } from "@/lib/types";
import { CloseIcon, LinkIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { nodeRegion } from "@/lib/emotions";

type Props = {
  node: MemoryNode;
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  onClose: () => void;
  onSave: (id: string, patch: { title: string; content: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onCreateEdge: (sourceId: string, targetId: string, label: string) => Promise<void>;
  onDeleteEdge: (id: string) => Promise<void>;
};

export default function NodeDrawer({
  node,
  nodes,
  edges,
  onClose,
  onSave,
  onDelete,
  onCreateEdge,
  onDeleteEdge,
}: Props) {
  const [title, setTitle] = useState(node.title);
  const [content, setContent] = useState(node.content);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [label, setLabel] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setTitle(node.title);
    setContent(node.content);
    setSaved(false);
    setConfirmDelete(false);
    setTargetId("");
  }, [node.id, node.title, node.content]);

  const connections = edges
    .filter((edge) => edge.source_id === node.id || edge.target_id === node.id)
    .map((edge) => {
      const otherId = edge.source_id === node.id ? edge.target_id : edge.source_id;
      const other = nodes.find((item) => item.id === otherId);
      return { edge, other };
    })
    .filter((item) => Boolean(item.other));

  const candidates = nodes.filter((item) => item.id !== node.id && !item.id.startsWith("temp-"));
  const region = nodeRegion(node);

  async function handleSave() {
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onSave(node.id, { title: title.trim(), content });
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end bg-black/45 p-2 backdrop-blur-[2px]">
      <div className="rise-in flex max-h-full flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/70">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-center gap-2 text-xs font-medium tracking-widest text-mist uppercase">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: region.color, boxShadow: `0 0 8px ${region.color}` }}
            />
            <span className="truncate">Nó de memória</span>
            <span className="hidden shrink-0 rounded-full border border-line px-2 py-0.5 text-[9px] tracking-wide text-mist/70 normal-case sm:inline">
              {node.emotion ?? region.label}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-mist transition hover:bg-panel-2 hover:text-ink"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium tracking-wider text-mist uppercase">Título</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded-lg border border-line bg-void px-3 py-2 text-sm outline-none transition focus:border-glow/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[10px] font-medium tracking-wider text-mist uppercase">Conteúdo</span>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={5}
              className="w-full resize-y rounded-lg border border-line bg-void px-3 py-2 text-sm leading-relaxed outline-none transition focus:border-glow/60"
              placeholder="O que a IA deve lembrar sobre este nó?"
            />
          </label>

          <div className="flex items-center gap-2 rounded-lg border border-line/70 bg-void/60 px-3 py-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: region.color, boxShadow: `0 0 8px ${region.color}` }}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] tracking-wider text-mist/60 uppercase">energia</p>
              <p className="truncate text-xs text-ink">
                {node.emotion ?? "não classificada"}
                <span className="text-mist"> · {region.label}</span>
              </p>
            </div>
            <span className="shrink-0 text-right text-[9px] leading-tight text-mist/50">
              {region.area}
            </span>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-medium tracking-wider text-mist uppercase">
                Conexões ({connections.length})
              </span>
            </div>

            <div className="space-y-1.5">
              {connections.length === 0 && (
                <p className="rounded-lg border border-dashed border-line px-3 py-2 text-xs text-mist/70">
                  Nenhuma conexão ainda.
                </p>
              )}
              {connections.map(({ edge, other }) => (
                <div
                  key={edge.id}
                  className="flex items-center gap-2 rounded-lg border border-line bg-void/60 px-3 py-2"
                >
                  <LinkIcon className="h-3.5 w-3.5 shrink-0 text-cyan-300/80" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-ink">{other?.title}</p>
                    {edge.label && <p className="truncate text-[10px] text-mist">{edge.label}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteEdge(edge.id)}
                    aria-label="Remover conexão"
                    className="rounded-md p-1 text-mist transition hover:bg-red-500/10 hover:text-red-300"
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {candidates.length > 0 && (
              <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line bg-void/40 p-2 sm:flex-row">
                <select
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-line bg-void px-2 py-1.5 text-xs outline-none"
                >
                  <option value="">Conectar a…</option>
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.title}
                    </option>
                  ))}
                </select>
                <input
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="rótulo (opcional)"
                  className="w-full rounded-md border border-line bg-void px-2 py-1.5 text-xs outline-none sm:w-32"
                />
                <button
                  type="button"
                  disabled={!targetId}
                  onClick={async () => {
                    if (!targetId) return;
                    await onCreateEdge(node.id, targetId, label.trim());
                    setTargetId("");
                    setLabel("");
                  }}
                  className="flex items-center justify-center gap-1 rounded-md bg-violet-500/20 px-2.5 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/30 disabled:opacity-40"
                >
                  <PlusIcon className="h-3.5 w-3.5" /> Ligar
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={async () => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              await onDelete(node.id);
              onClose();
            }}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
              confirmDelete
                ? "bg-red-500 text-white"
                : "text-red-300/80 hover:bg-red-500/10 hover:text-red-300"
            }`}
          >
            <TrashIcon className="h-3.5 w-3.5" />
            {confirmDelete ? "Confirmar exclusão" : "Excluir"}
          </button>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-emerald-300/90">{saved ? "Salvo ✓" : ""}</span>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-lg bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-2 text-xs font-semibold text-void transition hover:brightness-110 disabled:opacity-60"
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
