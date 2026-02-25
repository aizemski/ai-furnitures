import React, { useState, useEffect } from "react";
import { MatchResults, MatchResult } from "../routes/MatchResults";
import { AdminPanel, RetrievalConfig } from "../routes/AdminPanel";

type Tab = "search" | "admin";

/** Set VITE_DEBUG=true in .env or add ?debug=1 to the URL to show debug panels. */
const showDebug =
  (import.meta as { env?: { VITE_DEBUG?: string } }).env?.VITE_DEBUG === "true" ||
  (typeof window !== "undefined" && /[?&]debug=1/.test(window.location.search));

export interface ExtractedAttrs {
  category: string | null;
  type: string | null;
  description: string | null;
  priceBand: string | null;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  fallbackUsed?: boolean;
}

export interface VisionDebug {
  rawText: string;
  inferred: Record<string, unknown>;
  inferredAsText?: string;
  queryUsedForSearch: string;
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<Tab>("search");
  const [apiKey, setApiKey] = useState("");
  const [config, setConfig] = useState<RetrievalConfig>({
    candidateLimit: 80,
    finalResults: 12,
    useDimensionFilter: true,
    dimensionTolerancePercent: 25,
    llmRerank: true,
  });
  const [query, setQuery] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<MatchResult[]>([]);
  const [extracted, setExtracted] = useState<ExtractedAttrs | null>(null);
  const [visionDebug, setVisionDebug] = useState<VisionDebug | null>(null);
  const [emptyMessage, setEmptyMessage] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const apiBase = (import.meta as any).env?.VITE_API_ORIGIN ?? "";

  useEffect(() => {
    fetch(`${apiBase}/api/admin/config`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Failed to load config"))))
      .then((data: RetrievalConfig) => setConfig(data))
      .catch(() => setConfigError("Could not load backend config. Using defaults."));
  }, [apiBase]);

  const handleAdminConfigChange = (next: RetrievalConfig) => {
    setConfig(next);
    setConfigError(null);
    fetch(`${apiBase}/api/admin/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Failed to save"))))
      .then((saved: RetrievalConfig) => setConfig(saved))
      .catch(() => setConfigError("Failed to save config to backend."));
  };

  const handleSubmit = async () => {
    setError(null);
    if (!apiKey.trim()) {
      setError("Enter your API key (kept only in memory).");
      return;
    }
    if (!file) {
      setError("Upload a furniture image first.");
      return;
    }

    const form = new FormData();
    form.append("image", file);
    form.append("query", query);
    form.append("apiKey", apiKey);
    form.append("config", JSON.stringify(config));

    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/match`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || `Request failed with ${res.status}`);
      }
      const data = (await res.json()) as {
        results?: MatchResult[];
        message?: string | null;
        extracted?: ExtractedAttrs | null;
        visionDebug?: VisionDebug | null;
      };
      setResults(Array.isArray(data.results) ? data.results : []);
      setEmptyMessage(data.message ?? null);
      setExtracted(data.extracted ?? null);
      setVisionDebug(data.visionDebug ?? null);
    } catch (e: any) {
      setError(e.message ?? "Unexpected error.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "stretch",
        justifyContent: "center",
        padding: "32px 16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 1200,
          borderRadius: 24,
          border: "1px solid var(--border-subtle)",
          background:
            "radial-gradient(circle at top left, rgba(99,102,241,0.35), transparent 55%), rgba(15,23,42,0.94)",
          boxShadow:
            "0 30px 80px rgba(15,23,42,0.9), 0 0 0 1px rgba(148,163,184,0.25)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <header
          style={{
            padding: "18px 22px",
            borderBottom: "1px solid rgba(148,163,184,0.25)",
            display: "flex",
            alignItems: "center",
            gap: 18,
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: "999px",
                background:
                  "radial-gradient(circle at 30% 10%, #e5e7eb, #4f46e5 45%, #020617)",
                border: "1px solid rgba(248,250,252,0.75)",
              }}
            />
            <div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  letterSpacing: 0.02,
                }}
              >
                AI Furniture Matcher
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                Upload an image for relevant matches from the catalog; add an optional query to narrow results.
              </div>
            </div>
          </div>
          <nav
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              background: "rgba(15,23,42,0.9)",
              borderRadius: 999,
              padding: 3,
              border: "1px solid rgba(148,163,184,0.4)",
            }}
          >
            {[
              { id: "search" as const, label: "Search" },
              { id: "admin" as const, label: "Admin" },
            ].map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "6px 14px",
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 500,
                    color: active ? "#0f172a" : "var(--text-muted)",
                    background: active ? "#e5e7eb" : "transparent",
                    transition: "all 0.15s ease-out",
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
        </header>

        {tab === "search" ? (
          <main
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1.1fr) minmax(0, 1.6fr)",
              gap: 24,
              padding: 24,
            }}
          >
            <section
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 16,
              }}
            >
              <div
                style={{
                  padding: 16,
                  borderRadius: 18,
                  border: "1px solid var(--border-subtle)",
                  background:
                    "radial-gradient(circle at top, rgba(15,23,42,0.9), rgba(15,23,42,0.6))",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <label
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    letterSpacing: 0.01,
                  }}
                >
                  API key
                </label>
                <input
                  type="password"
                  placeholder="Enter your API key (in memory only, never persisted to disk)"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  style={{
                    borderRadius: 999,
                    border: "1px solid var(--border-subtle)",
                    padding: "8px 14px",
                    background: "rgba(15,23,42,0.9)",
                    color: "inherit",
                  }}
                />
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  Stored in memory only (client-side). Sent per request; never persisted to disk.
                </div>
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 18,
                  border: "1px solid var(--border-subtle)",
                  background:
                    "radial-gradient(circle at top, rgba(15,23,42,0.9), rgba(15,23,42,0.6))",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <label
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    letterSpacing: 0.01,
                  }}
                >
                  Product image (upload)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  title="Upload a furniture product image"
                  onChange={(e) =>
                    setFile(e.target.files ? e.target.files[0] ?? null : null)
                  }
                  style={{ fontSize: 13 }}
                />
                {file && (
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 12,
                      color: "var(--text-muted)",
                    }}
                  >
                    {file.name} · {(file.size / 1024).toFixed(1)} KB
                  </div>
                )}
              </div>

              <div
                style={{
                  padding: 16,
                  borderRadius: 18,
                  border: "1px solid var(--border-subtle)",
                  background:
                    "radial-gradient(circle at top, rgba(15,23,42,0.9), rgba(15,23,42,0.6))",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <label
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    letterSpacing: 0.01,
                  }}
                >
                  Optional natural-language query (to narrow or adjust results)
                </label>
                <textarea
                  placeholder={'e.g. "Modern light-wood dining chair with fabric seat, under $300"'}
                  title="Optional text to narrow or adjust match results"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  rows={3}
                  style={{
                    resize: "vertical",
                    minHeight: 80,
                    borderRadius: 14,
                    border: "1px solid var(--border-subtle)",
                    padding: "8px 10px",
                    background: "rgba(15,23,42,0.9)",
                    color: "inherit",
                  }}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  marginTop: 4,
                }}
              >
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Analyzes the image and returns ranked matches from the catalog.
                </div>
                <button
                  onClick={handleSubmit}
                  disabled={loading}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "8px 18px",
                    cursor: "pointer",
                    fontSize: 14,
                    fontWeight: 500,
                    background:
                      "linear-gradient(135deg, #4f46e5, #22c55e, #ecfeff)",
                    color: "#020617",
                    boxShadow:
                      "0 12px 30px rgba(79,70,229,0.7), 0 0 0 1px rgba(15,23,42,0.5)",
                    opacity: loading ? 0.7 : 1,
                  }}
                  title="Analyze image and get relevant matches from the catalog"
                >
                  {loading ? "Searching…" : "Find relevant matches"}
                </button>
              </div>

              {error && (
                <div
                  style={{
                    marginTop: 4,
                    padding: "8px 10px",
                    borderRadius: 10,
                    border: "1px solid rgba(248,113,113,0.5)",
                    background: "rgba(30,64,175,0.35)",
                    fontSize: 12,
                    color: "#fecaca",
                  }}
                >
                  {error}
                </div>
              )}
            </section>

            <section
              style={{
                borderRadius: 18,
                border: "1px solid var(--border-subtle)",
                background:
                  "radial-gradient(circle at bottom right, rgba(56,189,248,0.3), rgba(15,23,42,0.9))",
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                minHeight: 260,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 4,
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 500,
                      letterSpacing: 0.01,
                    }}
                  >
                    Relevant matches {results.length > 0 ? `(${results.length})` : ""}
                  </div>
                  <div
                    style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}
                  >
                    Ranked matches from the catalog (optionally refined by your query)
                  </div>
                </div>
              </div>

              {showDebug && visionDebug != null && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    border: "1px solid rgba(34,197,94,0.4)",
                    background: "rgba(15,23,42,0.7)",
                    marginBottom: 12,
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 6, color: "#86efac" }}>
                    [Debug] Description used for search
                  </div>
                  <div
                    style={{
                      padding: "8px 10px",
                      borderRadius: 8,
                      background: "rgba(0,0,0,0.25)",
                      fontStyle: "italic",
                      marginBottom: 10,
                    }}
                  >
                    {visionDebug.queryUsedForSearch || "(no description – using fallback)"}
                  </div>
                  <details style={{ marginTop: 8 }}>
                    <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: 11 }}>
                      Raw AI response from image
                    </summary>
                    <div
                      style={{
                        marginTop: 8,
                        padding: 8,
                        borderRadius: 8,
                        background: "rgba(0,0,0,0.35)",
                        fontSize: 11,
                        fontFamily: "monospace",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        maxHeight: 200,
                        overflow: "auto",
                      }}
                    >
                      <div style={{ marginBottom: 6, fontWeight: 600 }}>Extracted (key–value):</div>
                      <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {visionDebug.inferredAsText ?? "(none)"}
                      </pre>
                      <div style={{ marginTop: 8, marginBottom: 4, fontWeight: 600 }}>
                        Raw text (model response):
                      </div>
                      {visionDebug.rawText || "(empty)"}
                      <div style={{ marginTop: 8, marginBottom: 4, fontWeight: 600 }}>
                        Parsed inferred (JSON):
                      </div>
                      {JSON.stringify(visionDebug.inferred, null, 2)}
                    </div>
                  </details>
                </div>
              )}

              {extracted != null && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    border: "1px solid rgba(148,163,184,0.35)",
                    background: "rgba(15,23,42,0.6)",
                    marginBottom: 12,
                    fontSize: 12,
                  }}
                >
                  <div
                    style={{
                      fontWeight: 600,
                      marginBottom: 4,
                      color: "var(--text-main)",
                    }}
                  >
                    What we detected from your image
                  </div>
                  {extracted.fallbackUsed && (
                    <div
                      style={{
                        marginBottom: 8,
                        padding: "8px 12px",
                        borderRadius: 8,
                        background: "rgba(234,179,8,0.15)",
                        border: "1px solid rgba(234,179,8,0.4)",
                        fontSize: 12,
                        color: "#fef08a",
                      }}
                    >
                      We couldn&apos;t fully recognize the furniture in the image; showing a broader set of matches.
                    </div>
                  )}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
                      gap: "8px 16px",
                    }}
                  >
                    {extracted.category != null && extracted.category !== "" && (
                      <span>
                        <strong>Category:</strong> {extracted.category}
                      </span>
                    )}
                    {extracted.type != null && extracted.type !== "" && (
                      <span>
                        <strong>Type:</strong> {extracted.type}
                      </span>
                    )}
                    {extracted.description != null && extracted.description !== "" && (
                      <span style={{ gridColumn: "1 / -1" }}>
                        <strong>Description:</strong> {extracted.description}
                      </span>
                    )}
                    {extracted.priceBand != null && extracted.priceBand !== "" && (
                      <span>
                        <strong>Price band:</strong> {extracted.priceBand}
                      </span>
                    )}
                    {[extracted.widthCm, extracted.depthCm, extracted.heightCm].some((n) => n != null) && (
                      <span>
                        <strong>Approx. size:</strong>{" "}
                        {[extracted.widthCm, extracted.depthCm, extracted.heightCm]
                          .filter((n) => n != null)
                          .join(" × ")}{" "}
                        cm
                      </span>
                    )}
                    {!extracted.category &&
                      !extracted.type &&
                      !extracted.description &&
                      extracted.priceBand == null &&
                      extracted.widthCm == null &&
                      extracted.depthCm == null &&
                      extracted.heightCm == null && (
                        <span style={{ color: "var(--text-muted)", gridColumn: "1 / -1" }}>
                          No details could be read from the image.
                        </span>
                      )}
                  </div>
                </div>
              )}

              <MatchResults
                results={results}
                emptyMessage={emptyMessage}
              />
            </section>
          </main>
        ) : (
          <>
            {configError && (
              <div
                style={{
                  padding: "8px 12px",
                  marginBottom: 12,
                  borderRadius: 10,
                  background: "rgba(239,68,68,0.2)",
                  border: "1px solid rgba(239,68,68,0.5)",
                  color: "#fca5a5",
                  fontSize: 12,
                }}
              >
                {configError}
              </div>
            )}
            <AdminPanel config={config} onChange={handleAdminConfigChange} />
          </>
        )}
      </div>
    </div>
  );
};

