export interface RetrievalConfig {
  candidateLimit: number;
  finalResults: number;
  useDimensionFilter: boolean;
  dimensionTolerancePercent: number;
  llmRerank: boolean;
}

export const DEFAULT_CONFIG: RetrievalConfig = {
  candidateLimit: 80,
  finalResults: 12,
  useDimensionFilter: true,
  dimensionTolerancePercent: 25,
  llmRerank: true,
};

export function parseConfig(raw: unknown): RetrievalConfig {
  try {
    if (!raw) return DEFAULT_CONFIG;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const base = { ...DEFAULT_CONFIG, ...(parsed as Partial<RetrievalConfig>) };
    base.candidateLimit = Math.min(Math.max(base.candidateLimit, 10), 500);
    base.finalResults = Math.min(Math.max(base.finalResults, 1), 50);
    base.dimensionTolerancePercent = Math.min(
      Math.max(base.dimensionTolerancePercent, 5),
      100
    );
    return base;
  } catch {
    return DEFAULT_CONFIG;
  }
}
