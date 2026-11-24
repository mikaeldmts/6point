/** Cliente mínimo da Bot API do Telegram (HTTP, sem SDK). */

const TELEGRAM_API = "https://api.telegram.org";
/** Limite do Telegram é 4096 caracteres; deixamos folga. */
const MAX_MESSAGE_CHARS = 3800;

export type TelegramUser = {
  id: number;
  is_bot?: boolean;
  username?: string;
  first_name?: string;
};

export type TelegramChat = {
  id: number;
  type?: string;
};

export type TelegramMessage = {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  date?: number;
};

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
};

export function telegramToken() {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

/** Usuário do bot (sem @), usado nos links t.me/... */
export function telegramBotUsername() {
  return (process.env.TELEGRAM_BOT_USERNAME?.trim() || "remember6point_bot").replace(/^@/, "");
}

/** URL pública do app (nunca a URL de um deployment de preview). */
export function appUrl() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!configured) return "http://localhost:3000";
  return configured.replace(/\/+$/, "");
}

export async function callTelegram<T>(method: string, payload: Record<string, unknown>): Promise<T> {
  const token = telegramToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN não configurado.");

  const response = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | { ok?: boolean; description?: string; result?: T }
    | null;

  if (!response.ok || !data?.ok) {
    throw new Error(`${method}: ${data?.description ?? `HTTP ${response.status}`}`);
  }

  return data.result as T;
}

function chunkText(text: string) {
  if (text.length <= MAX_MESSAGE_CHARS) return [text];

  const chunks: string[] = [];
  let current = "";

  for (const line of text.split("\n")) {
    if (line.length > MAX_MESSAGE_CHARS) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let index = 0; index < line.length; index += MAX_MESSAGE_CHARS) {
        chunks.push(line.slice(index, index + MAX_MESSAGE_CHARS));
      }
      continue;
    }

    if (current.length + line.length + 1 > MAX_MESSAGE_CHARS) {
      chunks.push(current);
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/** Envia texto simples (sem parse_mode: Markdown do modelo apareceria cru). */
export async function sendTelegramMessage(chatId: number, text: string) {
  const body = text.trim() || "Não consegui gerar uma resposta agora. Tente de novo em instantes.";

  for (const chunk of chunkText(body)) {
    await callTelegram("sendMessage", {
      chat_id: chatId,
      text: chunk,
      disable_web_page_preview: true,
    });
  }
}
