"use client";

import { useCallback, useEffect, useState } from "react";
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

const EXIT_MS = 200;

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
  const [closing, setClosing] = useState(false);

  // fecha com a animação de saída antes de desmontar
  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, EXIT_MS);
  }, [closing, onClose]);

  useEffect(() => {
    setTitle(node.title);
    setContent(node.content);
    setSaved(false);
    setConfirmDelete(false);
    setTargetId("");
  }, [node.id, node.title, node.content]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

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
  const draft = node.id.startsWith("temp-");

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
    <div
      className="sheet-backdrop absolute inset-0 z-30 flex flex-col justify-end bg-black/55 p-2 backdrop-blur-[3px]"
      data-closing={closing}
      onClick={close}
    >
      <div
        role="dialog"
        aria-label="Nó de memória"
        data-closing={closing}
        onClick={(event) => event.stopPropagation()}
        className="sheet-panel mx-auto flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-[22px] border border-white/10 bg-panel/95 shadow-[0_40px_90px_-24px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl"
      >
        {/* alça de arrasto, como uma sheet nativa */}
        <div className="flex justify-center pb-0.5 pt-2">
          <span className="h-1 w-9 rounded-full bg-white/15 transition-colors group-hover:bg-white/25" />
        </div>

        <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-2.5">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.055),transparent)]"
          />
          <div className="relative flex min-w-0 items-center gap-2 text-[11px] font-medium tracking-[0.16em] text-mist uppercase">
            <span className="relative flex h-2 w-2 shrink-0 items-center justify-center">
              <span
                className="absolute inset-0 rounded-full opacity-50 blur-[3px]"
                style={{ backgroundColor: region.color }}
              />
              <span
                className="dot-pulse h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: region.color, boxShadow: `0 0 8px ${region.color}` }}
              />
            </span>
            <span className="truncate">Nó de memória</span>
            <span className="hidden shrink-0 rounded-full border border-line bg-white/[0.03] px-2 py-0.5 text-[9px] tracking-wide text-mist/70 normal-case sm:inline">
              {node.emotion ?? region.label}
            </span>
            {draft && (
              <span className="shrink-0 rounded-full border border-accent-2/30 bg-accent-2/10 px-2 py-0.5 text-[9px] tracking-wide text-accent-2 normal-case">
                rascunho
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Fechar"
            className="relative rounded-lg p-1.5 text-mist transition duration-200 hover:bg-white/[0.06] hover:text-ink active:scale-90"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="sheet-body flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
          <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 transition-colors focus-within:border-white/20">
            <label className="block">
              <span className="mb-1 block text-[9.5px] font-medium tracking-[0.18em] text-mist/70 uppercase">
                Título
              </span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="w-full rounded-lg border border-line bg-void/80 px-3 py-2 text-sm outline-none transition duration-200 focus:border-white/25 focus:bg-void focus:shadow-[0_0_0_3px_rgba(139,92,246,0.14)]"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[9.5px] font-medium tracking-[0.18em] text-mist/70 uppercase">
                Conteúdo
              </span>
              <textarea
                value={content}
                onChange={(event) => setContent(event.target.value)}
                rows={5}
                className="w-full resize-y rounded-lg border border-line bg-void/80 px-3 py-2 text-sm leading-relaxed outline-none transition duration-200 focus:border-white/25 focus:bg-void focus:shadow-[0_0_0_3px_rgba(139,92,246,0.14)]"
                placeholder="O que a IA deve lembrar sobre este nó?"
              />
            </label>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-line/70 bg-void/60 px-3 py-2.5">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-24 opacity-40"
              style={{
                background: `linear-gradient(90deg, ${region.color}22, transparent)`,
              }}
            />
            <div className="relative flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: region.color, boxShadow: `0 0 10px ${region.color}` }}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[9px] tracking-[0.18em] text-mist/60 uppercase">energia</p>
                <p className="truncate text-xs text-ink">
                  {node.emotion ?? "não classificada"}
                  <span className="text-mist"> · {region.label}</span>
                </p>
              </div>
              <span className="shrink-0 text-right text-[9px] leading-tight text-mist/50">
                {region.area}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] font-medium tracking-[0.18em] text-mist uppercase">
                Conexões ({connections.length})
              </span>
              <span className="text-[9px] tracking-wide text-mist/40">sinapses</span>
            </div>

            <div className="space-y-1.5">
              {connections.length === 0 && (
                <p className="rounded-xl border border-dashed border-line px-3 py-2.5 text-xs text-mist/70">
                  Nenhuma conexão ainda.
                </p>
              )}
              {connections.map(({ edge, other }) => (
                <div
                  key={edge.id}
                  className="group flex items-center gap-2 rounded-xl border border-line bg-void/60 px-3 py-2 transition duration-200 hover:border-cyan-300/25 hover:bg-cyan-300/[0.04]"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-cyan-300/20 bg-cyan-300/[0.06]">
                    <LinkIcon className="h-3 w-3 text-cyan-300/80" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs text-ink">{other?.title}</p>
                    {edge.label && <p className="truncate text-[10px] text-mist">{edge.label}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteEdge(edge.id)}
                    aria-label="Remover conexão"
                    className="rounded-md p-1 text-mist opacity-60 transition duration-200 hover:bg-red-500/10 hover:text-red-300 active:scale-90 group-hover:opacity-100"
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {candidates.length > 0 && (
              <div className="flex flex-col gap-2 rounded-xl border border-line bg-void/40 p-2 sm:flex-row">
                <select
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-line bg-void px-2 py-1.5 text-xs outline-none transition focus:border-white/25"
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
                  className="w-full rounded-md border border-line bg-void px-2 py-1.5 text-xs outline-none transition focus:border-white/25 sm:w-32"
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
                  className="flex items-center justify-center gap-1 rounded-md bg-gradient-to-r from-violet-500/25 to-cyan-400/20 px-2.5 py-1.5 text-xs font-medium text-violet-100 transition duration-200 hover:from-violet-500/35 hover:to-cyan-400/30 active:scale-95 disabled:opacity-40"
                >
                  <PlusIcon className="h-3.5 w-3.5" /> Ligar
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="relative flex items-center justify-between gap-2 border-t border-white/[0.07] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(0deg,rgba(255,255,255,0.035),transparent)]"
          />
          <button
            type="button"
            onClick={async () => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              await onDelete(node.id);
              close();
            }}
            className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition duration-200 active:scale-95 ${
              confirmDelete
                ? "bg-red-500 text-white shadow-[0_0_24px_-6px_rgba(239,68,68,0.8)]"
                : "text-red-300/80 hover:bg-red-500/10 hover:text-red-300"
            }`}
          >
            <TrashIcon className="h-3.5 w-3.5" />
            {confirmDelete ? "Confirmar exclusão" : "Excluir"}
          </button>

          <div className="relative flex items-center gap-2">
            <span
              className={`text-[11px] text-emerald-300/90 transition-opacity duration-200 ${
                saved ? "opacity-100" : "opacity-0"
              }`}
            >
              Salvo ✓
            </span>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className={`rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 px-4 py-2 text-xs font-semibold text-void shadow-[0_10px_30px_-12px_rgba(139,92,246,0.9)] transition duration-200 hover:brightness-110 active:scale-95 disabled:opacity-60 ${
                saved ? "save-pop" : ""
              }`}
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
