import { createHash, randomUUID } from "node:crypto";
import WebSocket from "ws";

/**
 * VOZ NEURAL GRATUITA — Microsoft Edge "Read Aloud" (somente servidor).
 *
 * O motor de voz do navegador/aparelho é o que soa robótico (SAPI no Windows,
 * eSpeak no Linux, motores antigos no Android). O Edge fala com um serviço de
 * vozes neurais da Microsoft que é usado pelo próprio navegador para a leitura
 * em voz alta: mesma qualidade das vozes "Natural" do Azure, sem conta, sem
 * chave e sem custo.
 *
 * O que fazemos aqui é o mesmo que o botão "Ler em voz alta" do Edge faz:
 *
 *   1. abrimos um WebSocket no endpoint de leitura, assinando a conexão com o
 *      token `Sec-MS-GEC` (um selo calculado a partir do relógio);
 *   2. enviamos a configuração de áudio e o SSML com o texto;
 *   3. recebemos os quadros binários de MP3 até o `turn.end`.
 *
 * É um endpoint não documentado da Microsoft (o do próprio navegador, não uma
 * API pública). Se ele mudar ou bloquear a conexão, `synthesize` falha e quem
 * chama cai para a voz do aparelho — a conversa nunca fica muda.
 *
 * Cálculo do `Sec-MS-GEC` v2 portado do projeto MIT `msedge-tts`
 * (https://github.com/Migushthe2nd/MsEdgeTTS), a partir da análise do edge-tts
 * (https://github.com/rany2/edge-tts/pull/492).
 */

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const SEC_MS_GEC_VERSION = "2-143.0.3650.96";
const EDGE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const EDGE_ORIGIN = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
const EDGE_WSS = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";

/** Vozes neurais em português do Brasil liberadas para o app. */
export const NEURAL_VOICE_IDS = [
  "pt-BR-FranciscaNeural",
  "pt-BR-ThalitaMultilingualNeural",
  "pt-BR-AntonioNeural",
] as const;

export type NeuralVoiceId = (typeof NEURAL_VOICE_IDS)[number];

export const DEFAULT_NEURAL_VOICE: NeuralVoiceId = "pt-BR-FranciscaNeural";

/** Texto máximo por requisição: o cliente fala em frases curtas. */
export const NEURAL_TEXT_LIMIT = 900;

export function isNeuralVoiceId(value: unknown): value is NeuralVoiceId {
  return typeof value === "string" && (NEURAL_VOICE_IDS as readonly string[]).includes(value);
}

/* ---------------------------------------------------------------- *
 * Sec-MS-GEC                                                       *
 * ---------------------------------------------------------------- */

const EDGE_COPYRIGHT = "Copyright (C) Microsoft Corporation. All rights reserved.";
const WIN_EPOCH_SECONDS = 11_644_473_600;
/** O selo vale 5 minutos: a Microsoft exige um valor alinhado nessa janela. */
const STAMP_WINDOW_SECONDS = 300;

function swapHalves(value: number) {
  return ((value << 16) | (value >>> 16)) >>> 0;
}

type SwapMultipliers = { swappedWord: number; swappedSum: number; swappedProduct: number };

function swapTerm(word: number, key: number, multipliers: SwapMultipliers) {
  const sum = (Math.imul(word, key) + Math.imul(swapHalves(word), multipliers.swappedWord)) >>> 0;
  const product = Math.imul(swapHalves(sum), multipliers.swappedSum) >>> 0;
  return (Math.imul(swapHalves(product), multipliers.swappedProduct) + product) >>> 0;
}

function swapAndMultiply(value: number, multipliers: number[]) {
  let next = value;
  for (const multiplier of multipliers) next = Math.imul(swapHalves(next), multiplier) >>> 0;
  return next;
}

function toUpperHex(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("hex").toUpperCase();
}

/** Checksum CS64 do Edge sobre a mensagem (copyright + ticks + token). */
function cs64(message: Uint8Array, digest: Uint8Array) {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const firstKey = (digestView.getUint32(0, true) | 1) >>> 0;
  const secondKey = (digestView.getUint32(4, true) | 1) >>> 0;

  const padded = Buffer.alloc(Math.max(8, Math.ceil(message.length / 8) * 8));
  Buffer.from(message).copy(padded);

  let swapSum = 0;
  let lastSwap = 0;
  let mix = 0;
  let mixSum = 0;

  for (let offset = 0; offset < padded.length; offset += 8) {
    const firstWord = padded.readUInt32LE(offset);
    const secondWord = padded.readUInt32LE(offset + 4);

    const firstSwap = swapTerm(firstWord, firstKey, {
      swappedWord: 0xef0569fb,
      swappedSum: 0x76f50f34,
      swappedProduct: 0xc3efea97,
    });
    lastSwap = swapTerm(secondWord, secondKey, {
      swappedWord: 0xc31713db,
      swappedSum: 0x1881ce3c,
      swappedProduct: 0x35bd1ec9,
    });
    swapSum = (swapSum + firstSwap + lastSwap) >>> 0;

    mix = swapAndMultiply(Math.imul(mix + firstWord, firstKey), [
      0xcf98b111, 0x87085b9f, 0x12ceb96d, 0x257e1d83,
    ]);
    mixSum = (mixSum + mix) >>> 0;
    mix = swapAndMultiply(Math.imul(mix + secondWord, secondKey), [
      0xa27416f5, 0xd38396ff, 0x7c932b89, 0xbfa49f69,
    ]);
    mixSum = (mixSum + mix) >>> 0;
  }

  const checksum = Buffer.alloc(8);
  checksum.writeUInt32LE((lastSwap ^ mix) >>> 0, 0);
  checksum.writeUInt32LE((swapSum ^ mixSum) >>> 0, 4);
  return checksum;
}

/** Selo de autenticação do endpoint (v2) exigido pelo Edge atual. */
export function secMsGec(now = Date.now()) {
  const window = Math.floor(now / 1000 / STAMP_WINDOW_SECONDS) * STAMP_WINDOW_SECONDS;
  const ticks = BigInt(window + WIN_EPOCH_SECONDS) * 10_000_000n;
  const message = Buffer.from(`${EDGE_COPYRIGHT}${ticks}${TRUSTED_CLIENT_TOKEN}`, "utf8");
  const digest = createHash("sha256").update(message).digest();
  return `${toUpperHex(cs64(message, digest))}-${toUpperHex(digest)}`;
}

/* ---------------------------------------------------------------- *
 * SSML                                                             *
 * ---------------------------------------------------------------- */

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSsml(text: string, voice: NeuralVoiceId, ratePercent: number) {
  const rate = `${ratePercent >= 0 ? "+" : ""}${ratePercent}%`;
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR">` +
    `<voice name="${voice}"><prosody rate="${rate}" pitch="+0Hz">${escapeXml(text)}</prosody></voice></speak>`
  );
}

/** Multiplicador de velocidade (1 = normal) no formato que o SSML aceita. */
export function ratePercent(rate: number) {
  const safe = Number.isFinite(rate) ? rate : 1;
  return Math.max(-40, Math.min(60, Math.round((safe - 1) * 100)));
}

/* ---------------------------------------------------------------- *
 * Síntese                                                          *
 * ---------------------------------------------------------------- */

export type SynthesisRequest = {
  text: string;
  voice?: string;
  rate?: number;
  /** Orçamento para a conexão + áudio (a fala em pedaços precisa ser rápida). */
  timeoutMs?: number;
};

const HEADER_SEPARATOR = Buffer.from("\r\n\r\n");

/**
 * Sintetiza o texto em MP3 (24 kHz mono). Rejeita se o serviço não responder
 * ou não vier áudio — quem chama deve ter uma voz de reserva.
 */
export function synthesize({ text, voice, rate = 1, timeoutMs = 12_000 }: SynthesisRequest): Promise<Buffer> {
  const content = text.replace(/\s+/g, " ").trim();
  if (!content) return Promise.reject(new Error("empty_text"));

  const voiceId = isNeuralVoiceId(voice) ? voice : DEFAULT_NEURAL_VOICE;
  const connectionId = randomUUID().replace(/-/g, "").toUpperCase();
  const url =
    `${EDGE_WSS}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
    `&Sec-MS-GEC=${secMsGec()}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}` +
    `&ConnectionId=${connectionId}`;

  return new Promise<Buffer>((resolve, reject) => {
    const socket = new WebSocket(url, {
      headers: { "User-Agent": EDGE_USER_AGENT, Origin: EDGE_ORIGIN },
    });

    const chunks: Buffer[] = [];
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // já fechado
      }
      if (error) reject(error);
      else resolve(Buffer.concat(chunks));
    };

    const timer = setTimeout(() => finish(new Error("timeout")), timeoutMs);

    socket.on("open", () => {
      const stamp = new Date().toString();
      socket.send(
        `X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" },
                  outputFormat: OUTPUT_FORMAT,
                },
              },
            },
          }),
      );

      socket.send(
        `X-RequestId:${randomUUID().replace(/-/g, "")}\r\nContent-Type:application/ssml+xml\r\n` +
          `X-Timestamp:${stamp}Z\r\nPath:ssml\r\n\r\n${buildSsml(content, voiceId, ratePercent(rate))}`,
      );
    });

    socket.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
      if (!isBinary) {
        if (data.toString().includes("Path:turn.end")) {
          if (chunks.length === 0) finish(new Error("empty_audio"));
          else finish();
        }
        return;
      }

      const frame = Buffer.from(data as Buffer);
      if (frame.length < 2) return;
      const headerLength = frame.readUInt16BE(0);
      const headerEnd = 2 + headerLength;
      if (frame.length <= headerEnd) return;

      const header = frame.subarray(2, headerEnd).toString();
      if (!header.includes("Path:audio")) return;
      chunks.push(frame.subarray(headerEnd));
    });

    socket.on("unexpected-response", (_request, response) => {
      finish(new Error(`handshake_${response.statusCode}`));
    });

    socket.on("error", (error: Error) => finish(error));

    socket.on("close", () => {
      if (!settled && chunks.length > 0) finish();
    });
  });
}

/** Mantém o separador de cabeçalho exportado para quem quiser inspecionar quadros. */
export const EDGE_FRAME_SEPARATOR = HEADER_SEPARATOR;
