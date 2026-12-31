import type { ResearchSource, ResearchSourceType } from "./research";

export type ResearchResult = {
  source: ResearchSource;
  snippet: string;
  authors?: string[];
};

export type ResearchSearchResult = {
  query: string;
  provider: "crossref" | "wikipedia";
  retrievedAt: number;
  results: ResearchResult[];
  limitations: string[];
};

const MAX_QUERY_LENGTH = 300;
const MAX_RESULTS = 10;
const FETCH_TIMEOUT_MS = 8_000;

function cleanText(value: unknown, max = 1200): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function sourceTypeFromPublisher(publisher: string): ResearchSourceType {
  const normalized = publisher.toLowerCase();
  if (/university|institute|society|association|press|research|laborator/.test(normalized)) return "academic";
  return "other";
}

function dateTimestamp(parts: unknown): number | undefined {
  if (!Array.isArray(parts) || !Array.isArray(parts[0])) return undefined;
  const [year, month = 1, day = 1] = parts[0];
  if (![year, month, day].every((part) => Number.isInteger(part))) return undefined;
  const timestamp = Date.UTC(year as number, (month as number) - 1, day as number);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function fetchJson(url: URL): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "POSTLAIN-Plugin/0.1 (source-backed research)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "error"
  });
  if (!response.ok) throw new Error("Research provider returned HTTP " + response.status);
  const body = await response.text();
  if (body.length > 1_500_000) throw new Error("Research provider response exceeded the size limit");
  return JSON.parse(body) as unknown;
}

export async function searchCrossref(query: string, limit = 5): Promise<ResearchSearchResult> {
  const retrievedAt = Date.now();
  const url = new URL("https://api.crossref.org/works");
  url.searchParams.set("query.bibliographic", query);
  url.searchParams.set("rows", String(Math.max(1, Math.min(MAX_RESULTS, limit))));
  url.searchParams.set("select", "DOI,title,publisher,URL,author,published,created,abstract,type");
  const payload = await fetchJson(url) as {
    message?: { items?: Array<Record<string, unknown>> };
  };
  const items = payload.message?.items ?? [];
  const results: ResearchResult[] = [];
  for (const item of items) {
    const title = cleanText(Array.isArray(item.title) ? item.title[0] : item.title, 500);
    const doi = cleanText(item.DOI, 200);
    const sourceUrl = safeHttpUrl(item.URL) ?? (doi ? "https://doi.org/" + encodeURIComponent(doi) : undefined);
    if (!title || !sourceUrl) continue;
    const publisher = cleanText(item.publisher, 200) || "Crossref";
    const abstract = cleanText(item.abstract, 1200);
    const authors = Array.isArray(item.author)
      ? item.author.slice(0, 12).map((author) => cleanText((author as Record<string, unknown>).name || [ (author as Record<string, unknown>).given, (author as Record<string, unknown>).family ].filter(Boolean).join(" "), 120)).filter(Boolean)
      : [];
    const id = "crossref:" + (doi || await digest(sourceUrl)).toLowerCase();
    const publishedAt = dateTimestamp((item.published as Record<string, unknown> | undefined)?.["date-parts"]);
    results.push({
      source: {
        id, url: sourceUrl, title, publisher,
        sourceType: sourceTypeFromPublisher(publisher),
        retrievedAt,
        ...(publishedAt !== undefined ? { publishedAt } : {}),
        contentHash: await digest(title + "\n" + abstract)
      },
      snippet: abstract || "Bibliographic record indexed by Crossref.",
      ...(authors.length ? { authors } : {})
    });
  }
  return {
    query, provider: "crossref", retrievedAt, results,
    limitations: ["Crossref returns bibliographic metadata and abstracts when available, not guaranteed full text.", "Coverage is strongest for scholarly and DOI-registered publications."]
  };
}

export async function searchWikipedia(query: string, limit = 5): Promise<ResearchSearchResult> {
  const retrievedAt = Date.now();
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("list", "search");
  url.searchParams.set("srsearch", query);
  url.searchParams.set("srlimit", String(Math.max(1, Math.min(MAX_RESULTS, limit))));
  url.searchParams.set("format", "json");
  url.searchParams.set("utf8", "1");
  const payload = await fetchJson(url) as {
    query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
  };
  const mapped = await Promise.all((payload.query?.search ?? []).map(async (item) => {
    const title = cleanText(item.title, 300);
    const snippet = cleanText(item.snippet, 1000);
    const pageId = Number(item.pageid);
    if (!title || !Number.isInteger(pageId) || pageId <= 0) return undefined;
    const sourceUrl = "https://en.wikipedia.org/?curid=" + pageId;
    const result: ResearchResult = {
      source: {
        id: "wikipedia:" + pageId,
        url: sourceUrl,
        title,
        publisher: "Wikipedia",
        sourceType: "community",
        retrievedAt,
        contentHash: await digest(title + "\n" + snippet)
      },
      snippet
    };
    return result;
  }));
  const results: ResearchResult[] = [];
  for (const item of mapped) {
    if (item !== undefined) results.push(item);
  }
  return {
    query, provider: "wikipedia", retrievedAt,
    results: results.filter((item): item is ResearchResult => Boolean(item)),
    limitations: ["Wikipedia is a tertiary reference and should not be the sole support for high-impact claims.", "Search snippets are discovery context, not a substitute for reading the cited page."]
  };
}

export async function searchResearch(
  query: string,
  providers: Array<"crossref" | "wikipedia"> = ["crossref", "wikipedia"],
  limit = 5
): Promise<{ query: string; retrievedAt: number; providers: ResearchSearchResult[] }> {
  const normalized = query.trim();
  if (!normalized || normalized.length > MAX_QUERY_LENGTH) {
    throw new Error("Query must contain 1 to " + MAX_QUERY_LENGTH + " characters.");
  }
  if (providers.length === 0 || providers.length > 2 || new Set(providers).size !== providers.length) {
    throw new Error("Select one or two distinct supported research providers.");
  }
  const boundedLimit = Math.max(1, Math.min(MAX_RESULTS, Math.floor(limit)));
  const settled = await Promise.allSettled(providers.map((provider) =>
    provider === "crossref" ? searchCrossref(normalized, boundedLimit) : searchWikipedia(normalized, boundedLimit)
  ));
  const results = settled.flatMap((item) => item.status === "fulfilled" ? [item.value] : []);
  const failures = settled.flatMap((item, index) => item.status === "rejected"
    ? [{ provider: providers[index], error: item.reason instanceof Error ? item.reason.message : "Provider request failed" }]
    : []);
  if (results.length === 0) {
    throw new Error("All selected research providers failed: " + failures.map((item) => item.provider + " (" + item.error + ")").join("; "));
  }
  return {
    query: normalized,
    retrievedAt: Date.now(),
    providers: results.map((item) => failures.length ? { ...item, limitations: [...item.limitations, "A provider failed: " + failures.map((failure) => failure.provider).join(", ") + "."] } : item)
  };
}
