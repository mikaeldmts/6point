import { Fragment, memo, useMemo, type ReactNode } from "react";

/**
 * Markdown mínimo para o chat.
 *
 * O agente responde em Markdown (`**negrito**`, listas, código…), mas o chat
 * mostrava o texto cru — os asteriscos apareciam na tela. Em vez de trazer uma
 * dependência inteira para o bundle, este componente cobre o que o agente usa
 * de verdade: negrito, itálico, riscado, código inline, blocos de código,
 * títulos, listas, citações, links e linhas horizontais.
 *
 * A saída é React puro (sem `dangerouslySetInnerHTML`), então nada do que o
 * modelo escreve vira HTML executável.
 */

type Block =
  | { type: "code"; lang: string; code: string }
  | { type: "heading"; level: number; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "quote"; lines: string[] }
  | { type: "hr" }
  | { type: "paragraph"; lines: string[] };

const HEADING = /^(#{1,4})\s+(.+)$/;
const UL_ITEM = /^[-*+]\s+(.+)$/;
const OL_ITEM = /^\d{1,3}[.)]\s+(.+)$/;
const HR = /^(-{3,}|\*{3,}|_{3,})$/;
const QUOTE = /^>\s?(.*)$/;
const FENCE = /^```/;

function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (FENCE.test(line)) {
      const lang = line.slice(3).trim();
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !FENCE.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1; // fecha o bloco, se ele existir
      blocks.push({ type: "code", lang, code: code.join("\n") });
      continue;
    }

    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (HR.test(line.trim())) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        quote.push(lines[index].replace(QUOTE, "$1"));
        index += 1;
      }
      blocks.push({ type: "quote", lines: quote });
      continue;
    }

    if (UL_ITEM.test(line) || OL_ITEM.test(line)) {
      const ordered = OL_ITEM.test(line);
      const items: string[] = [];
      while (index < lines.length) {
        const match = ordered ? lines[index].match(OL_ITEM) : lines[index].match(UL_ITEM);
        if (!match) break;
        items.push(match[1].trim());
        index += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index];
      if (!current.trim()) break;
      if (FENCE.test(current)) break;
      if (HEADING.test(current) || HR.test(current.trim()) || QUOTE.test(current)) break;
      if (UL_ITEM.test(current) || OL_ITEM.test(current)) break;
      paragraph.push(current);
      index += 1;
    }
    blocks.push({ type: "paragraph", lines: paragraph });
  }

  return blocks;
}

/**
 * `**negrito**`, `*itálico*`, `~~riscado~~`, `` `código` `` e `[texto](url)`.
 * Underscores ficam de fora de propósito: o app fala de `emotion_region`,
 * `source_id` etc., e `_…_` transformaria nomes de campo em itálico.
 */
const INLINE_SOURCE =
  "(\\*\\*(?:[^*\\n]|\\*(?!\\*))+\\*\\*|`[^`\\n]+`|~~[^~\\n]+~~|\\*[^*\\n]+\\*|\\[[^\\]\\n]+\\]\\([^)\\s]+\\))";

function renderInline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Um RegExp por chamada: a função é recursiva (negrito dentro de negrito), e
  // um regex global compartilhado teria o `lastIndex` zerado pela recursão.
  const inline = new RegExp(INLINE_SOURCE, "g");
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = inline.exec(text)) !== null) {
    if (match.index > last) {
      nodes.push(
        <Fragment key={`${prefix}-text-${match.index}`}>{text.slice(last, match.index)}</Fragment>,
      );
    }

    const token = match[0];
    const key = `${prefix}-${match.index}`;

    if (token.startsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-ink">
          {renderInline(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-line/70 bg-surface-2 px-1 py-px font-mono text-[0.9em] text-ink"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("~~")) {
      nodes.push(
        <del key={key} className="text-mist">
          {renderInline(token.slice(2, -2), key)}
        </del>,
      );
    } else if (token.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (link && /^(https?:\/\/|\/|mailto:)/i.test(link[2])) {
        nodes.push(
          <a
            key={key}
            href={link[2]}
            target="_blank"
            rel="noreferrer noopener"
            className="text-accent-2 underline decoration-accent-2/40 underline-offset-2 transition hover:text-ink"
          >
            {renderInline(link[1], key)}
          </a>,
        );
      } else {
        nodes.push(<Fragment key={key}>{token}</Fragment>);
      }
    } else {
      nodes.push(
        <em key={key} className="italic text-ink-soft">
          {renderInline(token.slice(1, -1), key)}
        </em>,
      );
    }

    last = match.index + token.length;
  }

  if (last < text.length) {
    nodes.push(<Fragment key={`${prefix}-end`}>{text.slice(last)}</Fragment>);
  }

  return nodes;
}

const HEADING_CLASS: Record<number, string> = {
  1: "mt-3 mb-1 text-[15px] font-semibold tracking-tight text-ink",
  2: "mt-3 mb-1 text-[14px] font-semibold tracking-tight text-ink",
  3: "mt-2.5 mb-1 text-[13px] font-semibold text-ink",
  4: "mt-2 mb-0.5 text-[12.5px] font-semibold text-ink",
};

function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseBlocks(text), [text]);

  return (
    <div className={`min-w-0 break-words ${className}`}>
      {blocks.map((block, index) => {
        const key = `block-${index}`;

        if (block.type === "code") {
          return (
            <pre
              key={key}
              className="my-2 overflow-x-auto rounded-lg border border-line/70 bg-panel-2/70 p-2.5 font-mono text-[11.5px] leading-relaxed text-ink-soft"
            >
              <code>{block.code}</code>
            </pre>
          );
        }

        if (block.type === "heading") {
          const level = Math.min(4, Math.max(1, block.level));
          return (
            <p key={key} className={HEADING_CLASS[level]}>
              {renderInline(block.text, key)}
            </p>
          );
        }

        if (block.type === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={key}
              className={`my-1.5 space-y-1 pl-5 marker:text-mist/70 ${
                block.ordered ? "list-decimal" : "list-disc"
              }`}
            >
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`} className="break-words">
                  {renderInline(item, `${key}-${itemIndex}`)}
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === "quote") {
          return (
            <blockquote
              key={key}
              className="my-2 border-l-2 border-accent-2/40 pl-2.5 whitespace-pre-wrap text-mist"
            >
              {renderInline(block.lines.join("\n"), key)}
            </blockquote>
          );
        }

        if (block.type === "hr") {
          return <hr key={key} className="my-3 border-line/70" />;
        }

        return (
          <p key={key} className="whitespace-pre-wrap">
            {renderInline(block.lines.join("\n"), key)}
          </p>
        );
      })}
    </div>
  );
}

export default memo(Markdown);
