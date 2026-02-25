import type { Product } from "./types";
import type { InferredAttrs } from "./types";

/** Extract the longest JSON string value for a key from raw text (handles truncated/multiple JSON). */
export function extractKeyValueFromRaw(raw: string, key: string): string | null {
  const keyRe = new RegExp(`"${key}"\\s*:\\s*"`, "gi");
  let best: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = keyRe.exec(raw)) !== null) {
    const valueStart = m.index + (m[0]?.length ?? 0);
    let end = valueStart;
    while (end < raw.length) {
      if (raw[end] === "\\") {
        end += 2;
        continue;
      }
      if (raw[end] === '"') break;
      end += 1;
    }
    const val = raw.slice(valueStart, end).replace(/\\"/g, '"').trim();
    if (val.length > (best?.length ?? 0)) best = val;
  }
  if (best) return best;
  const truncated = new RegExp(`"${key}"\\s*:\\s*"([^"]*)`, "gi");
  while ((m = truncated.exec(raw)) !== null) {
    const val = (m[1] ?? "").replace(/\\"/g, '"').trim();
    if (val.length > (best?.length ?? 0)) best = val;
  }
  return best;
}

/** Format inferred object as plain key-value text (no JSON, no LLM). */
export function inferredToKeyValueText(inferred: InferredAttrs): string {
  const lines: string[] = [];
  if (inferred.description != null && inferred.description !== "")
    lines.push(`Description: ${inferred.description}`);
  if (inferred.category != null && inferred.category !== "")
    lines.push(`Category: ${inferred.category}`);
  if (inferred.type != null && inferred.type !== "")
    lines.push(`Type: ${inferred.type}`);
  if (inferred.priceBand != null && inferred.priceBand !== "")
    lines.push(`Price band: ${inferred.priceBand}`);
  if (inferred.widthCm != null && !Number.isNaN(inferred.widthCm))
    lines.push(`Width (cm): ${inferred.widthCm}`);
  if (inferred.depthCm != null && !Number.isNaN(inferred.depthCm))
    lines.push(`Depth (cm): ${inferred.depthCm}`);
  if (inferred.heightCm != null && !Number.isNaN(inferred.heightCm))
    lines.push(`Height (cm): ${inferred.heightCm}`);
  return lines.join("\n") || "No data.";
}

/** Map inferred label (e.g. from vision) to best matching DB value from the allowed list. */
export function matchToCatalogValue(
  inferred: string | undefined,
  allowed: string[]
): string | null {
  if (!inferred?.trim() || allowed.length === 0) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const qNorm = norm(inferred);
  const qTokens = Array.from(
    new Set(qNorm.split(/\s+/).filter((t) => t.length >= 3))
  );
  if (qTokens.length === 0) return null;

  let best: string | null = null;
  let bestScore = 0;

  for (const raw of allowed) {
    const cNorm = norm(raw);
    const cTokens = Array.from(
      new Set(cNorm.split(/\s+/).filter((t) => t.length >= 3))
    );
    if (cTokens.length === 0) continue;

    let overlap = 0;
    for (const t of qTokens) {
      if (cTokens.includes(t)) overlap += 1;
    }

    let bonus = 0;
    if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) bonus += 0.5;
    for (const t of qTokens) {
      if (cNorm.includes(t)) bonus += 0.25;
    }

    const score = overlap + bonus;
    if (score > bestScore) {
      bestScore = score;
      best = raw;
    }
  }

  return bestScore > 0 ? best : null;
}

export function buildHeuristicScore(
  product: Product,
  inferred: InferredAttrs,
  queryText: string | undefined
): number {
  let score = 0;

  if (
    inferred.category &&
    product.category.toLowerCase().includes(inferred.category.toLowerCase())
  ) {
    score += 1.5;
  }

  if (
    inferred.type &&
    product.type.toLowerCase().includes(inferred.type.toLowerCase())
  ) {
    score += 1.2;
  }

  if (inferred.priceBand) {
    if (inferred.priceBand === "low" && product.price <= 250) score += 0.8;
    if (
      inferred.priceBand === "mid" &&
      product.price > 250 &&
      product.price <= 750
    )
      score += 0.8;
    if (inferred.priceBand === "high" && product.price > 750) score += 0.8;
  }

  if (queryText && queryText.trim().length > 0) {
    const q = queryText.toLowerCase();
    let matches = 0;
    for (const token of q.split(/\s+/)) {
      if (!token) continue;
      if (product.title.toLowerCase().includes(token)) matches += 1;
      else if (product.description.toLowerCase().includes(token))
        matches += 0.5;
      else if (product.category.toLowerCase().includes(token)) matches += 0.4;
      else if (product.type.toLowerCase().includes(token)) matches += 0.4;
    }
    score += Math.min(matches, 4) * 0.3;
  }

  if (
    inferred.widthCm &&
    inferred.depthCm &&
    inferred.heightCm &&
    product.width &&
    product.depth &&
    product.height
  ) {
    const volume = product.width * product.depth * product.height;
    const inferredVolume =
      inferred.widthCm * inferred.depthCm * inferred.heightCm;
    const ratio = volume / (inferredVolume || 1);
    const sizeFactor = Math.exp(-Math.abs(Math.log(ratio)));
    score += sizeFactor * 0.8;
  }

  return score;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
