import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import { MongoClient, Db, Collection } from "mongodb";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import { promises as fs } from "fs";
import type { Product, InferredAttrs } from "./types";
import { parseConfig, DEFAULT_CONFIG, type RetrievalConfig } from "./config";
import {
  extractKeyValueFromRaw,
  inferredToKeyValueText,
  matchToCatalogValue,
  buildHeuristicScore,
  cosineSimilarity,
} from "./scoring";

dotenv.config();

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json());

/** Back-office config: source of truth for retrieval/ranking. Admin page reads and updates via GET/PUT. */
let storedRetrievalConfig: RetrievalConfig = { ...DEFAULT_CONFIG };



const EMBED_BATCH_SIZE = 50;
const EMBEDDINGS_CACHE_FILE =
  process.env.EMBEDDINGS_CACHE_PATH ||
  path.join(process.cwd(), "product-embeddings.json");

let cachedDb: Db | null = null;
let cachedProducts: Product[] | null = null;
/** Distinct category and type values from MongoDB (for filtering). */
let catalogCategories: string[] = [];
let catalogTypes: string[] = [];
/** Precomputed embeddings for all products, same order as cachedProducts. Built at startup or on first request. */
let cachedEmbeddings: number[][] | null = null;
let embeddingBuildPromise: Promise<void> | null = null;

async function getDb (): Promise<Db> {
  if (cachedDb) return cachedDb;
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
  const client = new MongoClient(uri);
  await client.connect();
  cachedDb = client.db("catalog");
  return cachedDb;
}

async function getProductsCollection (): Promise<Collection<Product>> {
  const db = await getDb();
  return db.collection<Product>("products");
}

async function loadAllProducts (): Promise<Product[]> {
  if (cachedProducts) return cachedProducts;
  const col = await getProductsCollection();
  const docs = await col
    .find({}, { projection: { title: 1, description: 1, category: 1, type: 1, price: 1, width: 1, height: 1, depth: 1 } })
    .toArray();
  cachedProducts = docs as unknown as Product[];
  const cats = new Set<string>();
  const types = new Set<string>();
  for (const p of cachedProducts) {
    if (p.category?.trim()) cats.add(p.category.trim());
    if (p.type?.trim()) types.add(p.type.trim());
  }
  catalogCategories = [...cats].sort();
  catalogTypes = [...types].sort();
  return cachedProducts;
}

const EMBED_MODEL = "gemini-embedding-001";

async function loadEmbeddingsFromDisk (expectedCount: number): Promise<number[][] | null> {
  try {
    const raw = await fs.readFile(EMBEDDINGS_CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw) as {
      model?: string;
      productCount?: number;
      embeddings?: number[][];
    };
    if (
      parsed &&
      parsed.model === EMBED_MODEL &&
      Array.isArray(parsed.embeddings) &&
      typeof parsed.productCount === "number" &&
      parsed.productCount === expectedCount &&
      parsed.embeddings.length === expectedCount
    ) {
      return parsed.embeddings;
    }
  } catch {
    // ignore – cache miss or unreadable file
  }
  return null;
}

async function saveEmbeddingsToDisk (embeddings: number[][]): Promise<void> {
  try {
    const payload = {
      model: EMBED_MODEL,
      productCount: embeddings.length,
      embeddings,
    };
    await fs.writeFile(
      EMBEDDINGS_CACHE_FILE,
      JSON.stringify(payload),
      "utf8"
    );
  } catch (err) {
    console.warn("Failed to write embeddings cache file:", (err as any)?.message);
  }
}

async function embedImageDescription (
  ai: InstanceType<typeof GoogleGenAI>["models"],
  description: string
): Promise<number[]> {
  const text = description.trim() || "furniture item";
  const res = await ai.embedContent({
    model: EMBED_MODEL,
    contents: [{ role: "user", parts: [{ text }] }],
  });
  const values = res.embeddings?.[0]?.values;
  if (!values?.length) throw new Error("Empty embedding from image description");
  return values;
}

/** Pełny opis produktu z katalogu (wszystkie parametry z bazy) do embeddingu – porównywany z embeddingiem opisu ze zdjęcia (cosine similarity). */
function productToEmbedText (p: Product): string {
  const parts: string[] = [
    p.title || "",
    p.description || "",
    p.category ? `Category: ${ p.category }` : "",
    p.type ? `Type: ${ p.type }` : "",
    p.price != null ? `Price: ${ p.price }` : "",
    [p.width, p.height, p.depth].every((n) => n != null)
      ? `Dimensions: ${ p.width }×${ p.height }×${ p.depth } cm`
      : "",
  ];
  return parts.filter(Boolean).join(". ").trim() || p.title || "furniture";
}

async function embedProductTexts (
  ai: InstanceType<typeof GoogleGenAI>["models"],
  products: Product[]
): Promise<number[][]> {
  if (products.length === 0) return [];
  const oneContent = (p: Product) => ({
    role: "user" as const,
    parts: [{ text: productToEmbedText(p) }],
  });
  try {
    const contents = products.map(oneContent);
    const res = await ai.embedContent({
      model: EMBED_MODEL,
      contents,
    });
    const embeddings = (res.embeddings ?? []).map((e) => e.values ?? []);
    if (embeddings.length === products.length) return embeddings;
  } catch (_) {
    /* batch not supported – fallback to single-item calls */
  }
  const out: number[][] = [];
  for (const p of products) {
    const res = await ai.embedContent({
      model: EMBED_MODEL,
      contents: [oneContent(p)],
    });
    const v = res.embeddings?.[0]?.values;
    if (!v?.length) throw new Error("Empty embedding for product");
    out.push(v);
  }
  return out;
}

/** Build embeddings for all cached products and set cachedEmbeddings. Uses ai.models.embedContent in chunks. */
async function ensureProductEmbeddings (apiKey: string): Promise<void> {
  if (cachedEmbeddings && cachedEmbeddings.length === (cachedProducts?.length ?? 0)) return;
  const products = await loadAllProducts();
  if (products.length === 0) return;
  const disk = await loadEmbeddingsFromDisk(products.length);
  if (disk) {
    cachedEmbeddings = disk;
    return;
  }
  if (embeddingBuildPromise) {
    await embeddingBuildPromise;
    return;
  }
  const run = async (): Promise<void> => {
    const ai = new GoogleGenAI({ apiKey });
    const all: number[][] = [];
    for (let i = 0; i < products.length; i += EMBED_BATCH_SIZE) {
      const chunk = products.slice(i, i + EMBED_BATCH_SIZE);
      const emb = await embedProductTexts(ai.models, chunk);
      all.push(...emb);
    }
    cachedEmbeddings = all;
    await saveEmbeddingsToDisk(all);
    embeddingBuildPromise = null;
    console.log(`Built ${ cachedEmbeddings.length } product embeddings.`);
  };
  embeddingBuildPromise = run();
  await embeddingBuildPromise;
}

app.get("/api/admin/config", (_req, res) => {
  res.json(storedRetrievalConfig);
});

app.put("/api/admin/config", (req, res) => {
  try {
    const next = parseConfig(req.body);
    storedRetrievalConfig = next;
    res.json(storedRetrievalConfig);
  } catch {
    res.status(400).json({ error: "Invalid config" });
  }
});

app.post(
  "/api/match",
  upload.single("image"),
  async (req, res): Promise<void> => {
    try {
      const apiKey = req.body.apiKey as string | undefined;
      const query = (req.body.query as string | undefined) || "";
      const bodyConfig = req.body.config != null ? parseConfig(req.body.config) : null;
      const config = bodyConfig ? { ...storedRetrievalConfig, ...bodyConfig } : storedRetrievalConfig;
      const file = req.file;

      if (!apiKey || !apiKey.trim()) {
        res.status(400).send("Missing API key.");
        return;
      }
      if (!file || !file.buffer) {
        res.status(400).send("Missing image file.");
        return;
      }

      const ai = new GoogleGenAI({ apiKey });

      const base64 = file.buffer.toString("base64");
      const mimeType =
        file.mimetype || `image/${ path.extname(file.originalname || ".jpg").slice(1) }`;

      await loadAllProducts();
      const categoriesHint =
        catalogCategories.length > 0
          ? ` Use one of these exact category values if applicable: ${ catalogCategories.slice(0, 40).join(", ") }.`
          : "";
      const typesHint =
        catalogTypes.length > 0
          ? ` Use one of these exact type values if applicable: ${ catalogTypes.slice(0, 40).join(", ") }.`
          : "";

      const visionPrompt =
        "Context: FURNITURE. The image shows a piece of furniture (home or office). Your job is to identify and describe that furniture item for a furniture catalog search.\n\n" +
        "Assume the photo always contains at least one furniture product (table, chair, sofa, bed, desk, cabinet, shelf, dresser, nightstand, etc.). If multiple items appear, describe the main or most prominent furniture piece.\n\n" +
        "Return ONLY a single JSON object with these exact keys. No other text, no markdown, no code fences.\n\n" +
        "Keys and rules:\n" +
        "- description (REQUIRED): One or two sentences in English describing the FURNITURE in the photo: what kind of furniture it is (e.g. dining table, armchair, bookshelf), style (modern, traditional, industrial, Scandinavian), material (wood, metal, fabric, leather), color, and key features. Always fill this.\n" +
        "- category: Furniture category. Use EXACT value from this list when it matches: " +
        (catalogCategories.length > 0 ? catalogCategories.slice(0, 50).join(", ") : "Tables, Chairs, Sofas, Beds, Desks, Cabinets, Bookshelves, Dressers, Nightstands, TV Stands") +
        ". If the item is clearly furniture but hard to match, pick the closest category (e.g. stool → Chairs, sideboard → Cabinets).\n" +
        "- type: More specific furniture type. Use EXACT value from this list when it matches: " +
        (catalogTypes.length > 0 ? catalogTypes.slice(0, 50).join(", ") : "Dining Table, Armchair, Coffee Table, etc.") +
        ". Otherwise use a short furniture type (e.g. Dining Table, Accent Chair, Bookshelf).\n" +
        "- priceBand: One of: low, mid, high. Estimate for furniture of this kind from appearance.\n" +
        "- widthCm, depthCm, heightCm: Approximate furniture dimensions in cm if estimable from the image, else null.\n" +
        (query?.trim() ? `\nUser preference (consider when describing/categorizing the furniture): \"${ query.trim() }\"\n` : "") +
        "\nOutput only the JSON object, nothing else.";

      const vision = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  data: base64,
                  mimeType: mimeType || "image/jpeg",
                },
              },
              { text: visionPrompt },
            ],
          },
        ],
        config: {
          temperature: 0.1,
          maxOutputTokens: 768,
        },
      });

      const content = (vision.text ?? "").trim();
      let inferred: InferredAttrs = {};

      const normalizedKeys: Record<string, string> = {
        category: "category",
        type: "type",
        priceband: "priceBand",
        widthcm: "widthCm",
        depthcm: "depthCm",
        heightcm: "heightCm",
        description: "description",
        image_description: "description",
        imagedescription: "description",
        desc: "description",
      };

      let snippet = content
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```\s*$/i, "")
        .trim();
      const jsonStart = snippet.indexOf("{");
      const jsonEnd = snippet.lastIndexOf("}");
      if (jsonStart >= 0 && jsonEnd > jsonStart) snippet = snippet.slice(jsonStart, jsonEnd + 1);

      try {
        const parsed = JSON.parse(snippet) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed)) {
            const key = normalizedKeys[k.toLowerCase().trim()] ?? k;
            if (key === "description" && typeof v === "string") inferred.description = v.trim();
            else if (key === "category" && typeof v === "string") inferred.category = v.trim();
            else if (key === "type" && typeof v === "string") inferred.type = v.trim();
            else if (key === "priceBand" && typeof v === "string") inferred.priceBand = v.trim();
            else if (key === "widthCm" && v != null) inferred.widthCm = typeof v === "number" ? v : Number(v);
            else if (key === "depthCm" && v != null) inferred.depthCm = typeof v === "number" ? v : Number(v);
            else if (key === "heightCm" && v != null) inferred.heightCm = typeof v === "number" ? v : Number(v);
          }
        }
      } catch {
        inferred = {};
      }

      const rawDesc = extractKeyValueFromRaw(content, "description");
      const rawCategory = extractKeyValueFromRaw(content, "category");
      const rawType = extractKeyValueFromRaw(content, "type");
      if (rawDesc && rawDesc.length > (inferred.description?.length ?? 0)) inferred.description = rawDesc.slice(0, 400);
      if (rawCategory?.trim()) inferred.category = rawCategory.trim();
      if (rawType?.trim()) inferred.type = rawType.trim();

      if (!inferred.description?.trim()) {
        const firstSentence = content.split(/[.!?]\s+/)[0]?.trim();
        if (firstSentence && firstSentence.length > 20 && !firstSentence.startsWith("{")) {
          inferred.description = firstSentence.replace(/\s+/g, " ").slice(0, 300);
        }
      }
      if (!inferred.description?.trim()) {
        try {
          const descPrompt =
            "This image shows a piece of FURNITURE. Describe in one or two short sentences in English: what furniture item it is (e.g. dining table, armchair, bookshelf), its style, material, and color. No JSON, no quotes, just the description." +
            (query?.trim() ? ` User is looking for: ${ query.trim() }. Mention if relevant.` : "");
          const descRes = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { data: base64, mimeType: mimeType || "image/jpeg" } },
                  { text: descPrompt },
                ],
              },
            ],
            config: { temperature: 0.2, maxOutputTokens: 120 },
          });
          const oneLine = (descRes.text ?? "").trim().replace(/\n/g, " ").slice(0, 300);
          if (oneLine.length > 10) inferred.description = oneLine;
        } catch (_) {
          /* ignore */
        }
      }
      let fallbackUsed = false;
      if (!inferred.category?.trim() && catalogCategories.length > 0) {
        inferred.category = catalogCategories[0] ?? "Furniture";
        fallbackUsed = true;
      }
      if (!inferred.type?.trim()) {
        inferred.type = "Furniture";
        fallbackUsed = true;
      }
      if (!inferred.description?.trim()) {
        inferred.description = "Furniture item from photo.";
        fallbackUsed = true;
      }

      const allProducts = cachedProducts!;

      const matchedCategory = matchToCatalogValue(inferred.category, catalogCategories);
      const matchedType = matchToCatalogValue(inferred.type, catalogTypes);

      let candidateIndices = allProducts.map((_, i) => i);
      if (matchedCategory) {
        candidateIndices = candidateIndices.filter((i) => allProducts[i]?.category === matchedCategory);
      }
      if (matchedType && candidateIndices.length > 0) {
        const withType = candidateIndices.filter((i) => allProducts[i]?.type === matchedType);
        if (withType.length > 0) candidateIndices = withType;
      }

      if (config.useDimensionFilter && inferred.widthCm && inferred.depthCm) {
        const tol = config.dimensionTolerancePercent / 100;
        const minW = inferred.widthCm * (1 - tol);
        const maxW = inferred.widthCm * (1 + tol);
        const minD = inferred.depthCm * (1 - tol);
        const maxD = inferred.depthCm * (1 + tol);
        const sized = candidateIndices.filter((i) => {
          const p = allProducts[i];
          return p != null && p.width != null && p.depth != null && p.width >= minW && p.width <= maxW && p.depth >= minD && p.depth <= maxD;
        });
        if (sized.length >= Math.min(10, candidateIndices.length)) candidateIndices = sized;
      }

      await ensureProductEmbeddings(apiKey);
      const hasEmbeddings = cachedEmbeddings != null && cachedEmbeddings.length === allProducts.length;

      const parts: string[] = [];
      if (inferred.description?.trim()) parts.push(inferred.description.trim());
      if (inferred.category?.trim()) parts.push(`Category: ${ inferred.category.trim() }`);
      if (inferred.type?.trim()) parts.push(`Type: ${ inferred.type.trim() }`);
      if (inferred.priceBand?.trim()) parts.push(`Price band: ${ inferred.priceBand.trim() }`);
      if (
        inferred.widthCm != null &&
        inferred.depthCm != null &&
        inferred.heightCm != null &&
        !Number.isNaN(inferred.widthCm) &&
        !Number.isNaN(inferred.depthCm) &&
        !Number.isNaN(inferred.heightCm)
      ) {
        parts.push(`Dimensions: ${ inferred.widthCm } x ${ inferred.depthCm } x ${ inferred.heightCm } cm`);
      } else if (inferred.widthCm != null && inferred.depthCm != null && !Number.isNaN(inferred.widthCm) && !Number.isNaN(inferred.depthCm)) {
        parts.push(`Dimensions (W x D): ${ inferred.widthCm } x ${ inferred.depthCm } cm`);
      }
      if (query?.trim()) parts.push(`User preference: ${ query.trim() }`);
      const queryTextForEmbed = parts.length > 0 ? parts.join(". ") : "furniture";

      let queryEmbedding: number[] = [];
      try {
        queryEmbedding = await embedImageDescription(ai.models, queryTextForEmbed);
      } catch (embedErr: any) {
        console.warn("Query embedding failed", embedErr?.message);
      }

      let scoredByEmbedding: (Product & { score: number })[];

      if (hasEmbeddings && queryEmbedding.length > 0) {
        const indicesToRank =
          candidateIndices.length > config.candidateLimit
            ? candidateIndices.slice(0, config.candidateLimit)
            : candidateIndices;
        const withScore: (Product & { score: number })[] = indicesToRank.map((idx) => {
          const p = allProducts[idx]!;
          return { ...p, score: cosineSimilarity(queryEmbedding, cachedEmbeddings![idx] ?? []) };
        });
        withScore.sort((a, b) => b.score - a.score);
        scoredByEmbedding = withScore;
      } else {
        const candidates = candidateIndices
          .map((i) => allProducts[i])
          .filter((p): p is Product => p != null);
        const limited =
          candidates.length > config.candidateLimit ? candidates.slice(0, config.candidateLimit) : candidates;
        scoredByEmbedding = limited
          .map((p) => ({ ...p, score: buildHeuristicScore(p, inferred, query) }))
          .sort((a, b) => b.score - a.score);
      }

      const topCandidates = scoredByEmbedding.slice(0, config.finalResults);

      const extracted = {
        category: inferred.category ?? null,
        type: inferred.type ?? null,
        description: inferred.description ?? null,
        priceBand: inferred.priceBand ?? null,
        widthCm: inferred.widthCm ?? null,
        depthCm: inferred.depthCm ?? null,
        heightCm: inferred.heightCm ?? null,
        fallbackUsed,
      };

      const queryUsedForSearch = queryTextForEmbed;

      const visionDebug = {
        rawText: content,
        inferred: { ...inferred },
        inferredAsText: inferredToKeyValueText(inferred),
        queryUsedForSearch,
      };

      if (topCandidates.length === 0) {
        res.json({
          results: [],
          message:
            "No catalog products matched the image attributes. Try a different image or relax filters in Admin.",
          extracted,
          visionDebug,
        });
        return;
      }

      if (!config.llmRerank) {
        res.json({
          results: topCandidates.map((p) => ({
            ...p,
            _id: String((p as any)._id ?? p.title),
            explanation: undefined,
          })),
          extracted,
          visionDebug,
        });
        return;
      }

      const rerankPrompt =
        "You are a ranking function for furniture search. " +
        "Given an inferred image description and an optional user query, you will score each candidate " +
        "product from 0.0 (not a match) to 1.0 (excellent match). " +
        "Return STRICT JSON with an array: [{ id, score, explanation }].";

      const rerankBody =
        `Inferred attributes from image: ${ JSON.stringify(inferred) }\n` +
        `User query: ${ query || "(none)" }\n\n` +
        "Here are candidate products as JSON array. Use their index as id.\n" +
        JSON.stringify(
          topCandidates.map((c, idx) => ({
            id: idx,
            title: c.title,
            description: c.description,
            category: c.category,
            type: c.type,
            price: c.price,
            width: c.width,
            height: c.height,
            depth: c.depth,
          }))
        ) +
        "\nRespond with JSON only: { \"items\": [{ \"id\": number, \"score\": number, \"explanation\": string }] }";

      const rerank = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [
          { role: "user", parts: [{ text: rerankPrompt + "\n\n" + rerankBody }] },
        ],
        config: {
          temperature: 0.2,
          maxOutputTokens: 600,
        },
      });

      const rerankContent = rerank.text ?? "";
      type RankItem = { id: number; score: number; explanation?: string };
      let rankItems: RankItem[] = [];
      try {
        const start = rerankContent.indexOf("{");
        const end = rerankContent.lastIndexOf("}");
        const snippet =
          start >= 0 && end >= 0
            ? rerankContent.slice(start, end + 1)
            : rerankContent;
        const parsed = JSON.parse(snippet) as { items?: RankItem[] };
        rankItems = parsed.items || [];
      } catch {
        rankItems = [];
      }

      const byId = new Map<number, RankItem>();
      for (const r of rankItems) byId.set(r.id, r);

      const scored = topCandidates
        .map((c, idx) => {
          const r = byId.get(idx);
          return {
            ...c,
            score: r?.score ?? (c as any).score ?? buildHeuristicScore(c, inferred, query),
            explanation: r?.explanation,
          };
        })
        .sort((a, b) => b.score - a.score);

      res.json({
        results: scored.map((p) => ({
          ...p,
          _id: String((p as any)._id ?? p.title),
        })),
        extracted,
        visionDebug,
      });
    } catch (err: any) {
      console.error("Match error", err);
      const raw = err?.message ?? "";
      const lower = raw.toLowerCase();
      let body: string;
      if (
        lower.includes("api") && (lower.includes("key") || lower.includes("invalid") || lower.includes("auth"))
      ) {
        body = "Image analysis failed. Please check your API key or try again later.";
      } else if (lower.includes("429") || raw.includes("quota") || raw.includes("rate")) {
        body = "API rate limit exceeded. Please try again later.";
      } else if (lower.includes("econnrefused") || lower.includes("network") || lower.includes("fetch")) {
        body = "Cannot reach the AI service. Please check your connection.";
      } else {
        body = raw || "Unexpected error while matching products.";
      }
      res.status(500).send(body);
    }
  }
);

const port = process.env.PORT || 4000;

const PREBUILD_FLAG = process.env.PREBUILD_EMBEDDINGS === "1" || process.env.PREBUILD_EMBEDDINGS === "true";

app.listen(port, async () => {
  console.log(`Server listening on http://localhost:${ port }`);
  try {
    await loadAllProducts();
    console.log(
      `Catalog: ${ cachedProducts!.length } products, ${ catalogCategories.length } categories, ${ catalogTypes.length } types.`
    );
    if (PREBUILD_FLAG) {
      const key = process.env.GEMINI_API_KEY;
      if (!key?.trim()) {
        console.warn(
          "PREBUILD_EMBEDDINGS=1 set but GEMINI_API_KEY missing; skipping prebuild. Embeddings will be built on first request using the user's API key."
        );
      } else {
        console.log("Prebuilding product embeddings (PREBUILD_EMBEDDINGS=1)...");
        await ensureProductEmbeddings(key);
        console.log("Product embeddings ready. Search will use them.");
      }
    } else {
      console.log(
        "To prebuild embeddings at startup, set PREBUILD_EMBEDDINGS=1 and GEMINI_API_KEY in env."
      );
    }
  } catch (e) {
    console.error("Startup load failed", e);
  }
});

