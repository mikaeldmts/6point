"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon } from "@/components/icons";

export type SelectOption = { value: string; label: string };

type Props = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
};

type Position = {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  fontSize: string;
};

const GAP = 6;
const VIEWPORT_MARGIN = 10;
const MAX_PANEL_HEIGHT = 300;

/**
 * Select com painel próprio: o popup nativo do navegador (principalmente no
 * Android) ignora o tema do app, então abrimos uma lista estilizada.
 */
export default function Select({
  value,
  options,
  onChange,
  placeholder = "Selecionar…",
  ariaLabel,
  className = "",
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listId = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  const measure = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN - GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;
    const up = spaceBelow < 180 && spaceAbove > spaceBelow;
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - VIEWPORT_MARGIN * 2);
    const left = Math.min(Math.max(rect.left, VIEWPORT_MARGIN), window.innerWidth - width - VIEWPORT_MARGIN);
    setPosition({
      left,
      width,
      top: up ? undefined : rect.bottom + GAP,
      bottom: up ? window.innerHeight - rect.top + GAP : undefined,
      maxHeight: Math.max(132, Math.min(MAX_PANEL_HEIGHT, up ? spaceAbove : spaceBelow)),
      fontSize: window.getComputedStyle(trigger).fontSize,
    });
  }, []);

  const commit = useCallback(
    (next: string) => {
      onChange(next);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [onChange],
  );

  const openPanel = useCallback(() => {
    measure();
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [measure, selectedIndex]);

  // fecha ao tocar fora, ao rolar ou ao redimensionar
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = () => measure();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, measure]);

  // navegação por teclado com o foco parado no gatilho
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((index) => (index + step + options.length) % options.length);
        return;
      }
      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        setActive(event.key === "Home" ? 0 : options.length - 1);
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const option = options[active];
        if (option) commit(option.value);
        return;
      }
      if (event.key === "Tab") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, options, active, commit]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const triggerClass = `group relative flex w-full items-center justify-between gap-2 text-left outline-none ${
    disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
  } ${className}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-opt-${active}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (open) setOpen(false);
          else openPanel();
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (open) return;
          openPanel();
        }}
        style={{ paddingRight: "2rem" }}
        className={triggerClass}
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? "text-ink" : "text-mist/70"}`}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDownIcon
          className={`pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 transition duration-200 ${
            open ? "rotate-180 text-ink" : "text-mist group-hover:text-ink"
          }`}
        />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              left: position.left,
              width: position.width,
              top: position.top,
              bottom: position.bottom,
              maxHeight: position.maxHeight,
              fontSize: position.fontSize,
            }}
            className="rise-in fixed z-[120] overflow-y-auto overscroll-contain rounded-2xl border border-line-bright/60 bg-panel/95 p-1.5 text-ink shadow-[0_28px_70px_-24px_rgba(0,0,0,0.9)] backdrop-blur-xl"
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  ref={(element) => {
                    optionRefs.current[index] = element;
                  }}
                  id={`${listId}-opt-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => commit(option.value)}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                    index === active ? "bg-surface-2 text-ink" : "text-mist"
                  } ${isSelected ? "font-semibold text-ink" : ""}`}
                >
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {isSelected && <CheckIcon className="h-3.5 w-3.5 text-accent-2" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
