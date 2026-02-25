import React from "react";

export interface RetrievalConfig {
  candidateLimit: number;
  finalResults: number;
  useDimensionFilter: boolean;
  dimensionTolerancePercent: number;
  llmRerank: boolean;
}

interface Props {
  config: RetrievalConfig;
  onChange: (next: RetrievalConfig) => void;
}

export const AdminPanel: React.FC<Props> = ({ config, onChange }) => {
  const update = <K extends keyof RetrievalConfig> (
    key: K,
    value: RetrievalConfig[K]
  ) => {
    onChange({ ...config, [key]: value });
  };

  return (
    <main
      style={{
        padding: 24,
        display: "grid",
        gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1.2fr)",
        gap: 24,
      }}
      aria-label="Admin configuration for product matching"
    >
      <section
        style={{
          borderRadius: 18,
          border: "1px solid var(--border-subtle)",
          background:
            "radial-gradient(circle at top, rgba(30,64,175,0.6), rgba(15,23,42,0.95))",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div
          style={{
            padding: "8px 12px",
            borderRadius: 10,
            background: "rgba(234,179,8,0.15)",
            border: "1px solid rgba(234,179,8,0.4)",
            marginBottom: 4,
            fontSize: 12,
            color: "#fef08a",
          }}
        >
          Internal / back-office only — not consumer-facing. Configuration surface for product matching.
        </div>
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 600,
              letterSpacing: 0.01,
            }}
          >
            Retrieval & ranking configuration
          </h2>
          <p
            style={{
              margin: "4px 0 0 0",
              fontSize: 12,
              color: "var(--text-muted)",
              maxWidth: 520,
            }}
          >
            All meta-parameters that control retrieval and ranking behavior are exposed here.
            Image-derived attributes and the optional text query are translated into filters and ranking; values are applied per request and never persisted.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 14,
            marginTop: 4,
          }}
        >
          <ConfigCard
            title="Candidate limit"
            subtitle="Max candidates before embedding/heuristic scoring (10–500)."
          >
            <input
              type="number"
              min={10}
              max={500}
              value={config.candidateLimit}
              onChange={(e) => update("candidateLimit", Number(e.target.value))}
              style={{
                width: "100%",
                borderRadius: 999,
                border: "1px solid var(--border-subtle)",
                padding: "6px 10px",
                background: "rgba(15,23,42,0.9)",
                color: "inherit",
                fontSize: 13,
              }}
            />
          </ConfigCard>
          <ConfigCard
            title="Final results"
            subtitle="How many products to return to the client (1–50)."
          >
            <input
              type="number"
              min={1}
              max={50}
              value={config.finalResults}
              onChange={(e) => update("finalResults", Number(e.target.value))}
              style={{
                width: "100%",
                borderRadius: 999,
                border: "1px solid var(--border-subtle)",
                padding: "6px 10px",
                background: "rgba(15,23,42,0.9)",
                color: "inherit",
                fontSize: 13,
              }}
            />
          </ConfigCard>
          <ConfigCard
            title="Dimension filter"
            subtitle="Filter candidates by inferred width/depth when available."
          >
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={config.useDimensionFilter}
                onChange={(e) => update("useDimensionFilter", e.target.checked)}
              />
              Use dimension filter
            </label>
          </ConfigCard>
          <ConfigCard
            title="Dimension tolerance %"
            subtitle="Tolerance for width/depth match (5–100%)."
          >
            <input
              type="number"
              min={5}
              max={100}
              value={config.dimensionTolerancePercent}
              onChange={(e) => update("dimensionTolerancePercent", Number(e.target.value))}
              style={{
                width: "100%",
                borderRadius: 999,
                border: "1px solid var(--border-subtle)",
                padding: "6px 10px",
                background: "rgba(15,23,42,0.9)",
                color: "inherit",
                fontSize: 13,
              }}
            />
          </ConfigCard>
          <ConfigCard
            title="LLM rerank"
            subtitle="Use a second model pass to score and explain top candidates."
          >
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={config.llmRerank}
                onChange={(e) => update("llmRerank", e.target.checked)}
              />
              Enable LLM rerank
            </label>
          </ConfigCard>
        </div>
      </section>

      <section
        style={{
          borderRadius: 18,
          border: "1px solid var(--border-subtle)",
          background:
            "radial-gradient(circle at bottom right, rgba(45,212,191,0.4), rgba(15,23,42,0.95))",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          Retrieval pipeline (high-level)
        </h3>
        <ol
          style={{
            margin: "4px 0 0 18px",
            padding: 0,
            fontSize: 12,
            color: "var(--text-muted)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <li>
            The vision model analyzes the uploaded image (+ optional query) and
            emits structured attributes: description, category, type, price band,
            and optional dimensions (width/depth/height in cm).
          </li>
          <li>
            The server filters the in-memory product cache by category, type, and
            (when enabled) dimension tolerance, then trims to the candidate pool
            size configured here.
          </li>
          <li>
            Candidates are ranked by embedding similarity or a heuristic; then
            an optional second model pass (LLM rerank) assigns a score and
            explanation per product. The top-k are returned to the client.
          </li>
        </ol>
      </section>
    </main>
  );
};

interface CardProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

const ConfigCard: React.FC<CardProps> = ({ title, subtitle, children }) => {
  return (
    <div
      style={{
        borderRadius: 14,
        border: "1px solid rgba(148,163,184,0.6)",
        background: "rgba(15,23,42,0.9)",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div>
        <div
          style={{
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 11,
            color: "var(--text-muted)",
            marginTop: 2,
          }}
        >
          {subtitle}
        </div>
      </div>
      {children}
    </div>
  );
};

