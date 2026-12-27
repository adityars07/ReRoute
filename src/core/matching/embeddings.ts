import { debugLog } from "../errors.js";
import type { ReRouteConfig } from "../types.js";

/**
 * Optional local embedding provider interface.
 * Implementations must run strictly locally (no cloud API calls, no telemetry).
 */
export interface EmbeddingProvider {
  readonly name: string;
  embed(text: string): Promise<Float32Array | null>;
}

/**
 * Lazily load `@huggingface/transformers` only when explicitly enabled in config
 * AND installed by the user. Gracefully returns null otherwise.
 */
export async function createOptionalEmbeddingProvider(
  config: ReRouteConfig,
): Promise<EmbeddingProvider | null> {
  if (!config.embeddings.enabled) {
    return null;
  }

  try {
    // Dynamic specifier prevents TypeScript/bundler from requiring this optional dependency.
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
          if (out.data instanceof Float32Array) {
            return out.data;
          }
          if (Array.isArray(out.data)) {
            return Float32Array.from(out.data);
          }
          return null;
        } catch (error) {
          debugLog("embeddings", "Embedding inference failed; falling back to keyword:", error);
          return null;
        }
      },
    };
  } catch (error) {
    debugLog("embeddings", "Optional embedding backend unavailable; using keyword matching:", error);
    return null;
  }
}
