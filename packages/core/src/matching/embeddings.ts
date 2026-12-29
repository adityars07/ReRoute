import { debugLog } from "../errors.js";
import type { ReRouteConfig } from "../types.js";

export interface EmbeddingProvider {
  readonly name: string;
  embed(text: string): Promise<Float32Array | null>;
}

/**
 * Lazily load Transformers.js (`@huggingface/transformers`) only when explicitly enabled
 * AND installed locally. Gracefully returns null otherwise so ReRoute stays offline-capable.
 */
export async function createOptionalEmbeddingProvider(
  config: ReRouteConfig,
): Promise<EmbeddingProvider | null> {
  if (!config.embeddings.enabled) {
    return null;
  }
  try {
    const moduleName = "@huggingface/transformers";
    const mod = (await import(moduleName)) as {
      pipeline?: (
        task: string,
        model: string,
      ) => Promise<
        (text: string, opts?: Record<string, unknown>) => Promise<{ data?: Float32Array | number[] }>
      >;
    };
    if (typeof mod.pipeline !== "function") {
      debugLog("embeddings", "@huggingface/transformers does not export pipeline()");
      return null;
    }
    const extractor = await mod.pipeline("feature-extraction", config.embeddings.model);
    return {
      name: `local:${config.embeddings.model}`,
      async embed(text: string): Promise<Float32Array | null> {
        try {
          const out = await extractor(text, { pooling: "mean", normalize: true });
          if (out.data instanceof Float32Array) return out.data;
          if (Array.isArray(out.data)) return Float32Array.from(out.data);
          return null;
        } catch (error) {
          debugLog("embeddings", "Embedding inference failed; falling back:", error);
          return null;
        }
      },
    };
  } catch (error) {
    debugLog("embeddings", "Transformers.js unavailable; using FTS5 keyword matching:", error);
    return null;
  }
}
