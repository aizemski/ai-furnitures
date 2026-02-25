import React from "react";

export interface MatchResult {
  _id: string;
  title: string;
  description: string;
  category: string;
  type: string;
  price: number;
  width: number;
  height: number;
  depth: number;
  score: number;
  explanation?: string;
}

interface Props {
  results: MatchResult[];
  emptyMessage?: string | null;
}

export const MatchResults: React.FC<Props> = ({
  results,
  emptyMessage,
}) => {
  if (!results.length) {
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 13,
          color: "var(--text-muted)",
          borderRadius: 14,
          border: "1px dashed rgba(148,163,184,0.5)",
          padding: 16,
        }}
      >
        {emptyMessage ?? "Upload an image and run a search to see relevant matches here."}
      </div>
    );
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
        gap: 12,
        overflow: "auto",
        paddingRight: 4,
        paddingBottom: 4,
      }}
    >
      {results.map((item, index) => (
          <article
            key={item._id}
            style={{
              borderRadius: 14,
              border: "1px solid rgba(148,163,184,0.4)",
              background:
                "radial-gradient(circle at top left, rgba(30,64,175,0.45), rgba(15,23,42,0.9))",
              padding: 10,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: "var(--text-muted)",
                textTransform: "uppercase",
                letterSpacing: 0.08,
              }}
            >
              #{index + 1} · {item.category} · {item.type}
            </div>

            <h3
              style={{
                fontSize: 13,
                margin: 0,
                fontWeight: 600,
              }}
            >
              {item.title}
            </h3>

            <p
              style={{
                fontSize: 12,
                margin: 0,
                color: "var(--text-muted)",
              }}
            >
              {item.description}
            </p>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 6,
                marginTop: 4,
              }}
            >
              <span
                style={{
                  borderRadius: 999,
                  padding: "2px 7px",
                  fontSize: 11,
                  border: "1px solid rgba(148,163,184,0.6)",
                  background: "rgba(15,23,42,0.9)",
                }}
              >
                ${item.price.toFixed(0)}
              </span>
              <span
                style={{
                  borderRadius: 999,
                  padding: "2px 7px",
                  fontSize: 11,
                  border: "1px solid rgba(148,163,184,0.4)",
                  background: "rgba(30,64,175,0.55)",
                }}
              >
                {item.width}×{item.depth}×{item.height} cm
              </span>
            </div>

            {item.explanation && (
              <p
                style={{
                  fontSize: 11,
                  margin: "4px 0 0 0",
                  color: "rgba(226,232,240,0.9)",
                }}
              >
                {item.explanation}
              </p>
            )}
          </article>
        ))}
    </div>
  );
};

