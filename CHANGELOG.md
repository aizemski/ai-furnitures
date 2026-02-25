**Development note.** This project was developed with AI coding tools. Key instructions given to the coding agent included: build an image-based furniture search application; use a read-only MongoDB catalog and do not modify the database; accept the user's API key at runtime and store it in memory only; expose retrieval and ranking meta-parameters via an internal admin surface; and focus on retrieval and ranking quality with a clear pipeline (vision → filter → rank → optional re-rank).

---

### 0.3.1 – Documentation and UI alignment (no placeholder features)

**Summary:** Aligned docs and Admin copy with the actual implementation. Removed all references to a client-side evaluation widget (Relevant / Not a match, precision@k) that was never implemented; updated README and CHANGELOG to describe only working features. Admin pipeline description now matches backend behavior (in-memory filter, actual vision attributes, no evaluation widget).

---

### 0.1.0 – Initial image‑driven catalog search

**Summary:** First end‑to‑end version of AI Furniture Matcher with React frontend, Node/Express backend, and OpenAI‑powered matching against the read‑only MongoDB catalog.

- **Project scaffolding**
  - Initialized separate **client** (React + TypeScript with a Vite‑style build) and **server** (Node + TypeScript + Express) projects.
  - Added basic TypeScript configs, dev/build scripts, and minimal CSS to support a modern, focused UI.
  - Prompt inspiration: user requested using `npm create vite@latest` (React + TS) and `npm init -y` with Express + TypeScript tooling.

- **Backend: MongoDB integration and matching API**
  - Introduced `server/src/index.ts` with an Express app and a single primary endpoint: `POST /api/match`.
  - Connected to the provided **read‑only MongoDB Atlas** URI, using the `catalog` database and `products` collection with a lightweight **in‑memory cache** of all products.
  - Implemented **image upload** handling with `multer` (memory storage) to avoid temporary files.
  - Integrated **OpenAI GPT‑4o‑mini** via the official Node SDK:
    - First call: vision + text prompt to extract structured attributes from the image (category, type, price band, approximate dimensions).
    - Second call (optional): LLM‑based re‑ranking of a small candidate pool with JSON output containing per‑product scores and explanations.
  - Added a heuristic scoring function combining:
    - Category/type alignment.
    - Price‑band alignment.
    - Token overlap between free‑text query and catalog fields.
    - Rough size similarity based on inferred vs. catalog dimensions.
  - Ensured **no persistence of user API keys**: keys are accepted per request and used only in memory.

- **Frontend: Search and Admin interfaces**
  - Built a responsive, card‑based **Search** view:
    - Inputs for API key, image upload, and optional natural‑language query.
    - Result grid showing product metadata, score, and short textual explanation (when LLM re‑ranking is enabled).
  - Added an **Admin** tab as a dedicated configuration surface:
    - Tunable parameters: candidate pool size, final results limit, dimension filter toggle + tolerance %, and LLM re‑ranking toggle.
    - Explanatory copy describing the multi‑stage retrieval and ranking pipeline.
  - Routed API calls from the client to the backend via a Vite dev‑server proxy (`/api` → `http://localhost:4000`).

- **Evaluation and observability**
  - Documented an evaluation strategy in `README.md` (qualitative assessment using curated examples and manual comparison of Admin settings).
  - Surfaced LLM explanations alongside scores in the UI when re‑ranking is enabled.

- **Key trade‑offs (documented in README)**
  - Chose not to introduce persistent vector storage or schema changes due to the **read‑only catalog** constraint, relying instead on:
    - Attribute extraction + Mongo filtering.
    - Optional LLM re‑ranking on a compact candidate pool.
  - Opted to keep the API key strictly **in memory** (client state + in‑flight requests), never on disk, accepting the trade‑off that users must re‑enter the key across refreshes.

### 0.2.0 – Switch to Google Gemini API

**Summary:** Replaced OpenAI with Google Gemini for vision and re‑ranking. The app now uses a Google (Gemini) API key from [Google AI Studio](https://aistudio.google.com/apikey).

- **Backend**
  - Removed `openai` dependency; added `@google/genai`.
  - Vision step: `ai.models.generateContent()` with `model: "gemini-2.0-flash"`, multimodal `contents` (image as `inlineData` + text prompt), and `config` for temperature/maxOutputTokens.
  - Re‑rank step: same model and SDK with text‑only `contents`; response text parsed as JSON `{ "items": [{ "id", "score", "explanation" }] }`.
  - API key is still passed per request from the client and never persisted.
- **Client**
  - Search tab label and placeholder updated to “Google (Gemini) API key”.
- **Docs**
  - README updated for Gemini, `@google/genai`, and Google AI Studio; CHANGELOG updated with this entry.

### 0.3.0 – Embedding-based retrieval and search pipeline

**Summary:** Added embedding-based ranking using the Gemini embedding model, optional disk cache for product embeddings, and clearer edge-case handling. Search pipeline now combines vision extraction, optional embeddings, heuristic fallback, and LLM re‑ranking.

- **Search functionality**
  - **Embedding-based retrieval:** Vision step now extracts a text `description` of the furniture in addition to category, type, price band, and dimensions. This description (plus attributes and user query) is embedded with `gemini-embedding-001`. Product embeddings are computed from title, description, category, type, price, and dimensions; they can be cached to a local JSON file (`product-embeddings.json` or `EMBEDDINGS_CACHE_PATH`) to avoid recomputation.
  - **Ranking:** When product embeddings exist, candidates are scored by **cosine similarity** between the query embedding and each product embedding, then truncated to `candidateLimit`. When embeddings are unavailable (e.g. first run), ranking falls back to the existing **heuristic score** (category/type, price band, token overlap, size similarity).
  - **Optional prebuild:** Server can prebuild product embeddings at startup by setting `PREBUILD_EMBEDDINGS=1` and `GEMINI_API_KEY` in the server environment (operator key only; the user’s API key is still supplied at runtime via the client and never persisted).
- **Re-ranking**
  - LLM re‑ranking (gemini-2.5-flash) runs on the top candidates produced by the embedding or heuristic path. The model returns per-item scores and explanations; the server merges them and falls back to the pre–re-rank score when needed. Pipeline order: vision → filter → embed/heuristic rank → optional LLM re‑rank → top‑k response.
- **Edge cases and API key**
  - When no candidates remain after filtering, the API returns `results: []` with a clear `message` for the client to display. Vision/API failures return user-friendly error messages. Optional `fallbackUsed` in extracted payload indicates when default category/type/description were used (e.g. unrecognizable image).
  - User API key remains in-memory only; prebuild uses a separate env key for operators.

