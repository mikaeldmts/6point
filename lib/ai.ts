import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

/**
 * Cadeia de provedores de IA. Todos os planos abaixo são gratuitos, então o
 * limite de um provedor (rate limit / cota diária) não derruba o chat: a
 * requisição segue para o próximo da lista.
 *
 * Ordem: Groq (GROQ_API_KEY → GROQ_API2 → GROQ_API3 → GROQ_API4) → Gemini →
 * Cloudflare Workers AI.
 */

/** Modelo principal da Groq (o mesmo já usado pelo app). */
export const GROQ_MODEL = "openai/gpt-oss-120b";

/**
 * Gemini free tier: `gemini-3.5-flash-lite` é a versão com mais folga no plano
 * gratuito (na ordem de 15 RPM / 500 requisições por dia). Pode ser trocado
 * por outro modelo free (ex.: `gemini-3.8-flash`) via `GEMINI_MODEL`.
 */
export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

/**
 * Workers AI free tier: 10.000 neurons por dia. O `gpt-oss-120b` é o mesmo
 * modelo da Groq e suporta function calling, necessário para as ferramentas
 * de memória do agente.
 */
export const CLOUDFLARE_MODEL = process.env.CLOUDFLARE_MODEL?.trim() || "@cf/openai/gpt-oss-120b";

/** Conta do Workers AI usada quando `CLOUDFLARE_ACCOUNT_ID` não está definido. */
const CLOUDFLARE_ACCOUNT_FALLBACK = "18659fae769c90993c4cdff11c9ff8c3";

export type AiProvider = {
  /** Identificador curto, usado nos logs. */
  id: string;
  /** Nome legível do provedor + modelo. */
  label: string;
  model: LanguageModel;
};

function groqApiKeys() {
  const keys = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API2,
    process.env.GROQ_API3,
    process.env.GROQ_API4,
  ]
    .map((key) => key?.trim())
    .filter((key): key is string => Boolean(key));

  // Chaves repetidas não ajudam: seriam só mais um 429 igual.
  return [...new Set(keys)];
}

/** Provedores configurados, na ordem em que devem ser tentados. */
export function aiProviders(): AiProvider[] {
  const providers: AiProvider[] = [];

  groqApiKeys().forEach((apiKey, index) => {
    providers.push({
      id: index === 0 ? "groq" : `groq-${index + 1}`,
      label: `Groq (${GROQ_MODEL})`,
      model: createGroq({ apiKey })(GROQ_MODEL),
    });
  });

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    providers.push({
      id: "gemini",
      label: `Gemini (${GEMINI_MODEL})`,
      model: createGoogleGenerativeAI({ apiKey: geminiKey })(GEMINI_MODEL),
    });
  }

  const cloudflareKey = process.env.CLOUDFLARE_API_KEY?.trim();
  const cloudflareAccount =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || CLOUDFLARE_ACCOUNT_FALLBACK;
  if (cloudflareKey && cloudflareAccount) {
    providers.push({
      id: "cloudflare",
      label: `Cloudflare Workers AI (${CLOUDFLARE_MODEL})`,
      model: createOpenAICompatible({
        name: "cloudflare",
        baseURL: `https://api.cloudflare.com/client/v4/accounts/${cloudflareAccount}/ai/v1`,
        apiKey: cloudflareKey,
      })(CLOUDFLARE_MODEL),
    });
  }

  return providers;
}

/**
 * Executa `run` no primeiro provedor que responder. Quem chama deve usar
 * `maxRetries: 0` na chamada do AI SDK: as tentativas extras são feitas aqui,
 * trocando de chave/modelo em vez de repetir o mesmo provedor esgotado.
 */
export async function withAiFallback<T>(
  run: (model: LanguageModel, provider: AiProvider) => Promise<T>,
): Promise<T> {
  const providers = aiProviders();

  if (providers.length === 0) {
    throw new Error(
      "nenhum provedor de IA configurado: defina GROQ_API_KEY, GEMINI_API_KEY ou CLOUDFLARE_API_KEY",
    );
  }

  const failures: string[] = [];

  for (const provider of providers) {
    try {
      return await run(provider.model, provider);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${provider.id}: ${message}`);
      console.warn(`[ai] ${provider.id} falhou, tentando o próximo provedor — ${message}`);
    }
  }

  throw new Error(`todos os provedores de IA falharam — ${failures.join(" | ")}`);
}

/** Chunk de erro do protocolo de UI do AI SDK (`{"type":"error", ...}`). */
const UI_ERROR_CHUNK = /"type":"error"/;
/** Primeiro chunk que já é conteúdo de verdade — a partir dele não dá mais para trocar. */
const UI_CONTENT_CHUNK =
  /"type":"(?:text-delta|reasoning-delta|tool-input-start|tool-input-delta|tool-output-available|file|source-url|source-document|data-[a-z])/;
const UI_FINISH_CHUNK = /"type":"finish"/;

/**
 * Lê o começo do stream antes de devolvê-lo ao navegador. Se o provedor
 * estourou o limite justamente agora, o AI SDK emite um chunk de erro antes de
 * qualquer conteúdo — nesse caso lançamos o erro para que `withAiFallback`
 * tente o próximo provedor. Se o conteúdo já começou, o stream segue normal e o
 * resto é transmitido como veio.
 */
export async function guardStreamStart(response: Response): Promise<Response> {
  const reader = response.body?.getReader();
  if (!reader) return response;

  const decoder = new TextDecoder();
  const buffered: Uint8Array[] = [];
  let seen = "";

  while (buffered.length < 16) {
    const { value, done } = await reader.read();
    if (done) break;

    if (value) {
      buffered.push(value);
      seen += decoder.decode(value, { stream: true });
    }

    if (UI_ERROR_CHUNK.test(seen)) {
      await reader.cancel().catch(() => {});
      throw new Error(`provedor retornou erro no início do stream: ${seen.slice(0, 300)}`);
    }

    if (UI_CONTENT_CHUNK.test(seen) || UI_FINISH_CHUNK.test(seen)) break;
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of buffered) controller.enqueue(chunk);
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (value) controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
