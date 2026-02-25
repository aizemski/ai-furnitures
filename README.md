# AI Furniture Matcher

Upload a furniture image (and optional text query) and get **ranked matches**
from a read‑only MongoDB catalog (~2.5k products). Built with React + Vite
(`client`) and Node.js + Express (`server`). Uses **Google Gemini** (vision,
embeddings, re‑ranking) via a user‑supplied API key kept only in memory.

---

## Running the system locally

**Prerequisites:** Node.js 18+, npm, a
[Google (Gemini) API key](https://aistudio.google.com/apikey), and network
access to the MongoDB Atlas catalog.

1. **Install dependencies**

    ```bash
    cd client && npm install && cd ..
    cd server && npm install && cd ..
    ```

2. **Configure environment (optional)**  
   In `server`, create a `.env` file only if you need to override defaults (look
   at `.env.example` for refrence ):
    - `MONGODB_URI` — MongoDB connection string (default: read‑only Atlas URI in
      .env file).
    - To **prebuild embeddings at backend startup** (so the first search doesn't
      have to build them on-demand), set:
        ```env
        GEMINI_API_KEY=your_operator_key_here
        PREBUILD_EMBEDDINGS=1
        ```
        This key is only used on the server to embed products; the app still
        expects the **user's** Gemini API key from the UI for each search.

3. **Start the backend**

    ```bash
    cd server
    npm run dev
    ```

    Server runs at **http://localhost:4000** and exposes `POST /api/match` and
    `GET/PUT /api/admin/config`.

4. **Start the frontend**

    ```bash
    cd client && npm run dev
    ```

    Open the dev URL (e.g. **http://localhost:5173**). The Vite dev server
    proxies `/api` to the backend.

5. **Use the app**
    - **Search:** Enter your Gemini API key (in memory only), upload an image,
      optionally add a text query, then click **Find relevant matches**. Results
      show scores and, when re‑ranking is on, short explanations.
    - **Admin:** Adjust candidate pool size, result count, dimension filter
      tolerance, and LLM re‑ranking; settings are stored on the server and can
      be overridden per request.

---

## System overview — retrieval and ranking

The pipeline is **vision → filter → rank → optional LLM re‑rank**.

- **Vision / attribute extraction**  
  Gemini (gemini-2.5-flash) analyzes the image (and optional query) and returns
  structured JSON: `description`, `category`, `type`, `priceBand`, and optional
  `widthCm` / `depthCm` / `heightCm`. This turns pixels + text into a queryable
  representation.

- **Candidate filtering**  
  The full catalog is cached in memory (read‑only). Candidates are filtered by
  category/type and, when enabled in Admin, by dimension tolerance (±N% of
  inferred width/depth). The list is capped at `candidateLimit` (default 80).

- **Ranking**
    - **Embedding path:** The query (description + attributes + user text) is
      embedded with `gemini-embedding-001`. Products are embedded from title,
      description, category, type, price, and dimensions; embeddings can be
      cached to a local JSON file or prebuilt at startup. Candidates are scored
      by **cosine similarity** with the query embedding.
    - **Fallback:** If embeddings are missing (e.g. first run without prebuild),
      ranking uses a **heuristic** (category/type match, price band, token
      overlap with query, size similarity).

- **LLM re‑ranking (configurable)**  
  When enabled, a second Gemini call scores the top candidates and returns `id`,
  `score`, and `explanation`. The server merges these with the
  embedding/heuristic order and returns the top `finalResults`.

**Design choices and tradeoffs**

- **Same model for vision and re‑rank** — Simpler integration and a single JSON
  contract; tradeoff is less flexibility to tune each stage separately.
- **Embeddings on disk, not in MongoDB** — Keeps the catalog read‑only; scaling
  would mean a proper vector index (e.g. in DB or a separate service).
- **In‑memory catalog** — Fine for ~2.5k products and low latency; at scale, use
  server-side search and/or vector indexes.
- **Admin-driven parameters** — Candidate limit, dimension filter, re‑rank
  toggle, etc., are tunable without code changes for easier experimentation.
- **User API key in memory only** — Never persisted; users re‑enter on new
  sessions. Prebuild uses an optional operator `GEMINI_API_KEY` in server env.

---

## Architecture (summary)

- **Client:** React SPA with **Search** (image + optional query → ranked
  results) and **Admin** (retrieval config). Sends `multipart/form-data` to
  `POST /api/match` (image, query, apiKey, optional config); Admin also uses
  `GET/PUT /api/admin/config`.
- **Server:** Express + TypeScript, read‑only MongoDB (`catalog.products`),
  in‑memory product cache, `multer` for uploads, `@google/genai` for Gemini
  vision, embeddings, and re‑ranking.

---

## Evaluation strategy

**Qualitative:** Use a curated set of furniture images with known good matches;
run search (with/without text query), check top‑N relevance and LLM
explanations, and compare Admin settings (candidate limit, dimension filter, LLM
rerank).

**Edge cases:** Malformed vision JSON → fallback to empty attributes and
heuristic/embedding scoring. Failed or invalid re‑rank JSON → keep
embedding/heuristic score and fallback explanation. Overly strict filters →
broader candidate set or clear API message for the client.

---

## Future features or enhancements

Recommended next steps:

- **Offline evaluation suite** — Labeled set of (image, query) → relevant
  product IDs; harness to compute precision@k, recall, NDCG across Admin
  configurations.
- **Vector index at scale** — Move from in‑memory cosine over a JSON cache to a
  proper vector store (e.g. MongoDB Atlas Vector Search or a dedicated ANN
  service) for larger catalogs and faster retrieval.
- **Style and color in the pipeline** — Extend vision output with style/color
  tags and use them in filtering and scoring for better match quality and
  explanations.
- **Rate limiting and errors** — Server-side rate limits and clearer error
  responses for Gemini/catalog failures.
- **Admin analytics** — Optional per-result feedback (“Relevant” / “Not a
  match”) and aggregate metrics in Admin to guide tuning.
- **Caching / CDN for static assets** — If the client is deployed, add cache
  headers and optional CDN for built assets.

---

## Scripts

| App    | `npm run dev`   | `npm run build`  | `npm run preview` / `npm start` |
| ------ | --------------- | ---------------- | ------------------------------- |
| Client | Dev server      | Production build | Preview build                   |
| Server | Dev with reload | Compile TS       | Run `dist/index.js`             |
