import type { UIMessage } from "ai";

/**
 * A conversa inteira era reenviada ao provedor a cada mensagem, incluindo os
 * resultados das ferramentas (JSON de nós, conexões, buscas). Isso multiplicava
 * os tokens por mensagem e estourava a cota diária rapidinho.
 *
 * Aqui o histórico enviado à IA fica curto: as últimas mensagens vão completas
 * (com ferramentas) e as anteriores vão só com o texto — que é o que importa
 * para o contexto da conversa. A memória de longo prazo é o grafo, não o chat.
 */

/** Quantas mensagens entram no contexto da IA. */
export const HISTORY_LIMIT = 16;
/** As últimas N mantêm as ferramentas; as anteriores perdem as partes pesadas. */
const FULL_LIMIT = 6;
/** Limite de caracteres por mensagem antiga de texto. */
const OLD_TEXT_LIMIT = 1200;

type TextPart = { type: "text"; text: string };

export function trimUiMessages(messages: UIMessage[], options?: { limit?: number }): UIMessage[] {
  const limit = options?.limit ?? HISTORY_LIMIT;
  const recent = messages.slice(-limit);
  const fullStart = Math.max(0, recent.length - FULL_LIMIT);

  const trimmed: UIMessage[] = [];

  recent.forEach((message, index) => {
    if (index >= fullStart) {
      trimmed.push(message);
      return;
    }

    const parts = message.parts.filter(
      (part): part is TextPart => part.type === "text" && Boolean((part as TextPart).text.trim()),
    );

    // Mensagem antiga que só tinha ferramentas não ajuda o contexto: sai fora.
    if (parts.length === 0) return;

    trimmed.push({
      ...message,
      parts: parts.map((part) => ({
        ...part,
        text: part.text.length > OLD_TEXT_LIMIT ? `${part.text.slice(0, OLD_TEXT_LIMIT)}…` : part.text,
      })),
    });
  });

  return trimmed;
}
