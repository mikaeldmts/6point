import { NextResponse } from "next/server";
import type { ModelMessage } from "ai";
import { computeAccess, statusLabel } from "@/lib/access";
import { runAgent } from "@/lib/agent";
import { dispatchDueRemindersForUser, shouldDispatchReminders } from "@/lib/agenda";
import { createAdminClient } from "@/lib/supabase/admin";
import { consumeDailyQuota } from "@/lib/quota";
import {
  appUrl,
  sendTelegramMessage,
  telegramBotUsername,
  telegramToken,
  type TelegramUpdate,
  type TelegramUser,
} from "@/lib/telegram";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Quantas mensagens da conversa do Telegram entram como contexto da IA. */
const HISTORY_LIMIT = 20;
const MAX_INPUT_CHARS = 4000;

function helpText() {
  const bot = telegramBotUsername();
  return [
    "6point — seu segundo cérebro no Telegram.",
    "",
    "O que você contar aqui vira memória neural na sua conta: fatos, pessoas, projetos e o sentimento de cada assunto — igual ao chat dentro do app.",
    "",
    "Comandos:",
    "/vincular CODIGO — conecta este Telegram à sua conta do 6point",
    "/entrar — recebe um link para abrir o app já logado",
    "/limpar — apaga o histórico desta conversa (a memória neural continua)",
    "/desvincular — desconecta este Telegram da conta",
    "",
    `Para conectar: abra ${appUrl()}/app, toque em Configurações e gere o código em "Telegram". Depois envie /vincular com esse código aqui.`,
    "",
    `Bot: t.me/${bot}`,
  ].join("\n");
}

async function findLink(telegramUserId: number) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("telegram_links")
    .select("id, user_id")
    .eq("telegram_user_id", telegramUserId)
    .maybeSingle();

  return (data as { id: string; user_id: string } | null) ?? null;
}

async function loadProfile(userId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("id, email, is_admin, subscription_status, trial_ends_at")
    .eq("id", userId)
    .maybeSingle();

  return (data as Profile | null) ?? null;
}

async function linkTelegram(chatId: number, from: TelegramUser, code: string) {
  const admin = createAdminClient();
  const normalized = code.trim();

  if (!normalized) {
    await sendTelegramMessage(chatId, helpText());
    return;
  }

  const { data: linkCode } = await admin
    .from("telegram_link_codes")
    .select("code, user_id, expires_at, used_at")
    .eq("code", normalized)
    .maybeSingle();

  const row = linkCode as
    | { code: string; user_id: string; expires_at: string; used_at: string | null }
    | null;

  if (!row) {
    await sendTelegramMessage(
      chatId,
      "Código não encontrado. Gere um novo em Configurações → Telegram no app e envie /vincular com o código novo.",
    );
    return;
  }

  if (row.used_at) {
    await sendTelegramMessage(
      chatId,
      "Esse código já foi usado. Gere outro em Configurações → Telegram no app.",
    );
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    await sendTelegramMessage(
      chatId,
      "Esse código expirou. Gere outro em Configurações → Telegram no app.",
    );
    return;
  }

  // Um Telegram por conta e uma conta por Telegram: troca de conta sobrescreve.
  await admin.from("telegram_links").delete().eq("telegram_user_id", from.id);
  await admin.from("telegram_links").delete().eq("user_id", row.user_id);

  const { error } = await admin.from("telegram_links").insert({
    telegram_user_id: from.id,
    telegram_username: from.username ?? null,
    user_id: row.user_id,
  });

  if (error) {
    console.error("[telegram] link", error.message);
    await sendTelegramMessage(chatId, "Não consegui conectar agora. Tente novamente em instantes.");
    return;
  }

  await admin
    .from("telegram_link_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("code", row.code);

  const profile = await loadProfile(row.user_id);
  const access = profile ? computeAccess(profile) : null;

  await sendTelegramMessage(
    chatId,
    [
      `Conectado${profile?.email ? ` à conta ${profile.email}` : ""}.`,
      access && !access.hasAccess
        ? `Atenção: seu acesso está ${statusLabel(access.status).toLowerCase()}. Assine em ${appUrl()}/app para conversar com o agente.`
        : "Pode falar: tudo que você contar aqui entra na sua memória neural do 6point.",
      "",
      "Use /entrar para receber um link do app, /limpar para zerar este histórico e /desvincular para sair.",
    ].join("\n"),
  );
}

async function sendLoginLink(chatId: number, telegramUserId: number) {
  const link = await findLink(telegramUserId);
  if (!link) {
    await sendTelegramMessage(
      chatId,
      `Este Telegram ainda não está conectado. Gere o código em ${appUrl()}/app → Configurações → Telegram e envie /vincular CODIGO.`,
    );
    return;
  }

  const admin = createAdminClient();
  const { data: userData } = await admin.auth.admin.getUserById(link.user_id);
  const email = userData?.user?.email;

  if (!email) {
    await sendTelegramMessage(chatId, "Não encontrei o e-mail da sua conta. Fale com o suporte pelo app.");
    return;
  }

  const { data: generated, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = generated?.properties?.hashed_token;

  if (error || !tokenHash) {
    console.error("[telegram] generateLink:", error?.message);
    await sendTelegramMessage(chatId, "Não consegui gerar o link agora. Tente novamente em instantes.");
    return;
  }

  const url =
    `${appUrl()}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}` +
    `&type=magiclink&next=${encodeURIComponent("/app")}`;

  await sendTelegramMessage(
    chatId,
    `Aqui está seu acesso ao 6point (uso único, expira em poucos minutos):\n${url}`,
  );
}

async function replyToChat(chatId: number, from: TelegramUser, text: string) {
  const link = await findLink(from.id);

  if (!link) {
    await sendTelegramMessage(
      chatId,
      `Este Telegram ainda não está conectado ao 6point.\n\nAbra ${appUrl()}/app → Configurações → Telegram, gere o código e envie /vincular CODIGO aqui.`,
    );
    return;
  }

  const profile = await loadProfile(link.user_id);
  if (!profile) {
    await sendTelegramMessage(chatId, "Não encontrei seu perfil. Entre no app para reativar sua conta.");
    return;
  }

  const access = computeAccess(profile);
  if (!access.hasAccess) {
    await sendTelegramMessage(
      chatId,
      `Seu acesso ao 6point está ${statusLabel(access.status).toLowerCase()}. Assine em ${appUrl()}/app para continuar a conversa por aqui.`,
    );
    return;
  }

  // A cota diária do painel admin também vale pelo Telegram. Mesma chamada
  // atômica do app: decide e registra de uma vez.
  const quota = await consumeDailyQuota(profile.id, "telegram");
  if (quota && !quota.allowed) {
    await sendTelegramMessage(
      chatId,
      `Você chegou ao limite de ${quota.limit} mensagens por dia. O contador zera à meia-noite (UTC).`,
    );
    return;
  }
  if (quota && !quota.recorded && !quota.unlimited) {
    await sendTelegramMessage(
      chatId,
      "A cota diária está indisponível no servidor agora. Tente de novo em instantes.",
    );
    return;
  }

  const admin = createAdminClient();
  const { data: history } = await admin
    .from("telegram_messages")
    .select("role, content")
    .eq("telegram_chat_id", chatId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);

  const messages: ModelMessage[] = [];
  for (const row of [...(history ?? [])].reverse()) {
    messages.push({
      role: row.role === "assistant" ? "assistant" : "user",
      content: String(row.content),
    });
  }
  messages.push({ role: "user", content: text });

  await admin.from("telegram_messages").insert({
    user_id: profile.id,
    telegram_chat_id: chatId,
    role: "user",
    content: text,
  });

  // Mensagem no bot também serve de gatilho para lembretes vencidos: é o
  // único sinal de vida de quem só usa o Telegram.
  if (shouldDispatchReminders(profile.id)) {
    void dispatchDueRemindersForUser(profile.id).catch((error) => {
      console.error(
        "[agenda] lembretes (telegram) não enviados:",
        error instanceof Error ? error.message : error,
      );
    });
  }

  const answer = await runAgent(profile.id, messages, "telegram");
  const reply = answer || "Não consegui formular uma resposta agora. Tente novamente em instantes.";

  await admin.from("telegram_messages").insert({
    user_id: profile.id,
    telegram_chat_id: chatId,
    role: "assistant",
    content: reply,
  });

  await sendTelegramMessage(chatId, reply);
}

async function handleMessage(chatId: number, from: TelegramUser, text: string) {
  const [head, ...rest] = text.split(/\s+/);
  const isCommand = head.startsWith("/");
  const command = isCommand ? head.split("@")[0].toLowerCase() : null;
  const argument = rest.join(" ").trim();

  if (command === "/start" && argument) {
    // Deep link t.me/bot?start=CODIGO
    await linkTelegram(chatId, from, argument);
    return;
  }

  if (command === "/vincular" || command === "/conectar") {
    await linkTelegram(chatId, from, argument);
    return;
  }

  if (command === "/start" || command === "/ajuda" || command === "/help") {
    await sendTelegramMessage(chatId, helpText());
    return;
  }

  if (command === "/entrar" || command === "/app") {
    await sendLoginLink(chatId, from.id);
    return;
  }

  if (command === "/desvincular" || command === "/sair") {
    const admin = createAdminClient();
    const { error } = await admin.from("telegram_links").delete().eq("telegram_user_id", from.id);
    await sendTelegramMessage(
      chatId,
      error
        ? "Não consegui desconectar agora. Tente novamente em instantes."
        : "Pronto: este Telegram não está mais ligado à sua conta do 6point.",
    );
    return;
  }

  if (command === "/limpar" || command === "/novo") {
    const admin = createAdminClient();
    await admin.from("telegram_messages").delete().eq("telegram_chat_id", chatId);
    await sendTelegramMessage(chatId, "Histórico desta conversa apagado. Sua memória neural no 6point continua intacta.");
    return;
  }

  if (command) {
    await sendTelegramMessage(chatId, `Não conheço esse comando.\n\n${helpText()}`);
    return;
  }

  await replyToChat(chatId, from, text);
}

export async function POST(request: Request) {
  if (!telegramToken()) {
    console.error("[telegram] TELEGRAM_BOT_TOKEN ausente: webhook não pode responder");
    return NextResponse.json({ ok: false, error: "telegram_not_configured" }, { status: 503 });
  }

  // O secret_token do setWebhook chega neste header e é a única prova de que a
  // chamada é do Telegram (a rota é pública).
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (secret && request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;
  if (!update || typeof update.update_id !== "number") {
    return NextResponse.json({ ok: true });
  }

  // O Telegram reenvia updates quando a resposta demora: update_id único evita
  // processar (e salvar na memória) a mesma mensagem duas vezes.
  const admin = createAdminClient();
  const { error: seenError } = await admin
    .from("telegram_updates")
    .insert({ update_id: update.update_id });

  if (seenError?.code === "23505") {
    return NextResponse.json({ ok: true });
  }

  const message = update.message;
  if (!message?.text || !message.from || message.from.is_bot) {
    return NextResponse.json({ ok: true });
  }

  const chatId = message.chat.id;
  const from = message.from;
  const text = message.text.trim().slice(0, MAX_INPUT_CHARS);

  try {
    await handleMessage(chatId, from, text);
  } catch (error) {
    console.error("[telegram] handleMessage", error);
    await sendTelegramMessage(
      chatId,
      "Tive um problema para responder agora. Tente novamente em instantes.",
    ).catch((sendError) => console.error("[telegram] fallback", sendError));
  }

  return NextResponse.json({ ok: true });
}
