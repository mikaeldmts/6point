import { getAuthUser } from "@/lib/auth";
import {
  DEFAULT_NEURAL_VOICE,
  isNeuralVoiceId,
  NEURAL_TEXT_LIMIT,
  ratePercent,
  synthesize,
} from "@/lib/edge-tts";

/**
 * VOZ NEURAL (texto → MP3) — a voz moderna e gratuita do modo voz.
 *
 * A rota existe porque o endpoint de vozes neurais da Microsoft só funciona no
 * servidor (o navegador não deixa mandar os cabeçalhos que ele exige). O áudio
 * volta em MP3 e é tocado pelo próprio cliente, com a voz do aparelho como
 * reserva se algo falhar.
 *
 * Sem chave, sem custo: é o mesmo serviço que o "Ler em voz alta" do Edge usa.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Frases repetidas (saudações, comandos) saem na hora, sem nova chamada. */
const CACHE_LIMIT = 80;
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { audio: Buffer; at: number }>();

function cacheGet(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.audio;
}

function cacheSet(key: string, audio: Buffer) {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { audio, at: Date.now() });
}

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    text?: string;
    voice?: string;
    rate?: number;
  } | null;

  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return Response.json({ error: "empty_text" }, { status: 400 });
  if (text.length > NEURAL_TEXT_LIMIT) {
    return Response.json({ error: "text_too_long" }, { status: 413 });
  }

  const voice = isNeuralVoiceId(body?.voice) ? body.voice : DEFAULT_NEURAL_VOICE;
  const rate = typeof body?.rate === "number" ? body.rate : 1;
  const key = `${voice}|${ratePercent(rate)}|${text}`;

  const cached = cacheGet(key);
  if (cached) {
    return new Response(new Uint8Array(cached), {
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "private, max-age=86400",
        "x-voice-cache": "hit",
      },
    });
  }

  try {
    const audio = await synthesize({ text, voice, rate });
    cacheSet(key, audio);

    return new Response(new Uint8Array(audio), {
      headers: {
        "content-type": "audio/mpeg",
        "content-length": String(audio.length),
        // Áudio do próprio texto do usuário: privado, sem CDN compartilhada.
        "cache-control": "private, max-age=86400",
        "x-voice-cache": "miss",
      },
    });
  } catch (error) {
    console.warn(
      "[voice] voz neural indisponível:",
      error instanceof Error ? error.message : error,
    );
    // 503 = "use a voz do aparelho": o cliente já sabe cair para ela.
    return Response.json({ error: "neural_unavailable" }, { status: 503 });
  }
}
