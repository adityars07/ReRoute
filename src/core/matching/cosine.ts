/**
 * Vector similarity and SQLite BLOB encoding helpers for optional local embeddings.
 */

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, dot / denom));
}

export function encodeVector(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer.slice(vec.byteOffset, vec.byteOffset + vec.byteLength));
}

export function decodeVector(blob: Uint8Array): Float32Array {
  const copy = blob.slice();
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

/**
 * Character trigram Jaccard similarity for catching minor typos and identifier variants
 * without requiring any external model download.
 */
export function trigramSimilarity(a: string, b: string): number {
  const grams = (text: string): Set<string> => {
    const clean = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const set = new Set<string>();
    if (clean.length < 3) {
      if (clean.length > 0) {
        set.add(clean);
      }
      return set;
    }
    for (let i = 0; i <= clean.length - 3; i += 1) {
      set.add(clean.slice(i, i + 3));
    }
    return set;
  };

  const setA = grams(a);
  const setB = grams(b);
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }

  let intersection = 0;
  for (const g of setA) {
    if (setB.has(g)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
