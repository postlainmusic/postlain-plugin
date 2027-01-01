export type ResearchSourceType =
  | "official"
  | "academic"
  | "news"
  | "community"
  | "other";

export type ClaimKind =
  | "observed_fact"
  | "user_claim"
  | "proposal"
  | "assumption";

export type ResearchSource = {
  id: string;
  url: string;
  title?: string;
  publisher?: string;
  sourceType: ResearchSourceType;
  retrievedAt: number;
  publishedAt?: number;
  contentHash?: string;
  credibilityNotes?: string;
  content?: string;
};

export type ResearchClaim = {
  id: string;
  statement: string;
  kind: ClaimKind;
  citationIds: string[];
  evidenceQuotes?: Array<{ sourceId: string; quote: string }>;
};

export type ResearchBriefInput = {
  topic: string;
  sources: ResearchSource[];
  claims: ResearchClaim[];
  now: number;
  maxAgeMs?: number;
};

export type CitationValidationResult = {
  valid: boolean;
  missingCitationIds: string[];
  uncitedFactIds: string[];
  duplicateSourceUrls: string[];
};

export type ResearchBriefReview = {
  topic: string;
  uniqueSources: ResearchSource[];
  duplicateSourceUrls: string[];
  staleSourceIds: string[];
  averageCredibility: number;
  citationValidation: CitationValidationResult;
  claimsByKind: Record<ClaimKind, ResearchClaim[]>;
  groundingStatus: "grounded" | "needs_sources" | "stale_sources" | "invalid_sources";
  invalidSourceIds: string[];
  warnings: string[];
};

const DEFAULT_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000; // 180 days

const BASE_CREDIBILITY: Record<ResearchSourceType, number> = {
  official: 0.9,
  academic: 0.85,
  news: 0.65,
  community: 0.45,
  other: 0.3
};

export function normalizeSourceUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    // URL normalizes scheme and hostname while preserving case-sensitive path segments.
    if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(new RegExp("/+$"), "");
    return parsed.toString().replace(new RegExp("/$"), "");
  } catch {
    return url.trim().replace(/#.*$/, "").replace(new RegExp("/+$"), "");
  }
}

export function isSourceFresh(
  source: ResearchSource,
  now: number,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): boolean {
  const referenceTime = source.publishedAt ?? source.retrievedAt;
  if (!Number.isFinite(referenceTime) || !Number.isFinite(now) || maxAgeMs < 0) {
    return false;
  }
  // Future-dated publication metadata must never make a source appear fresh.
  // Allow a small clock-skew window for provider timestamps.
  if (referenceTime > now + 5 * 60 * 1000) return false;
  return now - referenceTime <= maxAgeMs;
}

export function scoreSourceCredibility(
  source: ResearchSource,
  now: number,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): number {
  let score = BASE_CREDIBILITY[source.sourceType] ?? BASE_CREDIBILITY.other;

  if (source.url.trim().toLowerCase().startsWith("https://")) {
    score += 0.03;
  }
  if (source.publisher && source.publisher.trim().length > 0) {
    score += 0.03;
  }
  if (source.contentHash && source.contentHash.trim().length > 0) {
    score += 0.02;
  }
  if (!isSourceFresh(source, now, maxAgeMs)) {
    score -= 0.15;
  }

  return Math.max(0, Math.min(1, Number(score.toFixed(2))));
}

export function deduplicateSources(sources: ResearchSource[]): {
  unique: ResearchSource[];
  duplicateUrls: string[];
} {
  const seen = new Set<string>();
  const unique: ResearchSource[] = [];
  const duplicateUrls: string[] = [];

  for (const source of sources) {
    const normalized = normalizeSourceUrl(source.url);
    if (seen.has(normalized)) {
      duplicateUrls.push(source.url);
      continue;
    }
    seen.add(normalized);
    unique.push(source);
  }

  return { unique, duplicateUrls };
}

export function validateCitations(
  sources: ResearchSource[],
  claims: ResearchClaim[]
): CitationValidationResult {
  const sourceIds = new Set(sources.map((source) => source.id));
  const missingCitationIds = new Set<string>();
  const uncitedFactIds: string[] = [];
  const { duplicateUrls } = deduplicateSources(sources);

  for (const claim of claims) {
    if (claim.kind === "observed_fact" && claim.citationIds.length === 0) {
      uncitedFactIds.push(claim.id);
    }
    for (const cid of claim.citationIds) {
      if (!sourceIds.has(cid)) {
        missingCitationIds.add(cid);
      }
    }
  }

  return {
    valid: missingCitationIds.size === 0 && uncitedFactIds.length === 0,
    missingCitationIds: Array.from(missingCitationIds),
    uncitedFactIds,
    duplicateSourceUrls: duplicateUrls
  };
}

export function reviewResearchBrief(input: ResearchBriefInput): ResearchBriefReview {
  const maxAgeMs = input.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const { unique, duplicateUrls } = deduplicateSources(input.sources);
  const staleSourceIds = unique
    .filter((source) => !isSourceFresh(source, input.now, maxAgeMs))
    .map((source) => source.id);
  const invalidSourceIds = new Set<string>();
  const ids = new Map<string, number>();
  for (const source of unique) {
    ids.set(source.id, (ids.get(source.id) ?? 0) + 1);
    let parsedUrl: URL | undefined;
    try { parsedUrl = new URL(source.url); } catch { /* invalid URL */ }
    if (!parsedUrl || parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      invalidSourceIds.add(source.id);
    }
    if (!Number.isFinite(source.retrievedAt) || source.retrievedAt < 0 ||
        source.retrievedAt > input.now + 5 * 60 * 1000) {
      invalidSourceIds.add(source.id);
    }
    if (source.publishedAt !== undefined &&
        (!Number.isFinite(source.publishedAt) || source.publishedAt < 0 ||
         source.publishedAt > input.now + 24 * 60 * 60 * 1000)) {
      invalidSourceIds.add(source.id);
    }
    if (source.contentHash !== undefined && !/^[a-f0-9]{64}$/i.test(source.contentHash)) {
      invalidSourceIds.add(source.id);
    }
  }
  for (const [id, count] of ids) if (count > 1) invalidSourceIds.add(id);
  const invalidSourceList = [...invalidSourceIds].sort();

  const scores = unique.map((source) => scoreSourceCredibility(source, input.now, maxAgeMs));
  const averageCredibility =
    scores.length === 0
      ? 0
      : Number((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(2));

  const citationValidation = validateCitations(unique, input.claims);

  const claimsByKind: Record<ClaimKind, ResearchClaim[]> = {
    observed_fact: [],
    user_claim: [],
    proposal: [],
    assumption: []
  };
  for (const claim of input.claims) {
    claimsByKind[claim.kind].push(claim);
  }

  const warnings: string[] = [];
  if (duplicateUrls.length > 0) {
    warnings.push(`Removed ${duplicateUrls.length} duplicate source URL(s).`);
  }
  if (invalidSourceList.length > 0) {
    warnings.push(`Invalid or ambiguous source record(s): ${invalidSourceList.join(", ")}.`);
  }
  if (staleSourceIds.length > 0) {
    warnings.push(`${staleSourceIds.length} source(s) exceed the freshness threshold.`);
  }
  if (citationValidation.uncitedFactIds.length > 0) {
    warnings.push(
      `Observed fact claim(s) missing citations: ${citationValidation.uncitedFactIds.join(", ")}.`
    );
  }
  if (citationValidation.missingCitationIds.length > 0) {
    warnings.push(
      `Unknown citation ID(s) referenced: ${citationValidation.missingCitationIds.join(", ")}.`
    );
  }

  let groundingStatus: ResearchBriefReview["groundingStatus"] = "grounded";
  if (unique.length === 0 || !citationValidation.valid) {
    groundingStatus = "needs_sources";
  } else if (invalidSourceList.length > 0) {
    groundingStatus = "invalid_sources";
  } else if (staleSourceIds.length > 0) {
    groundingStatus = "stale_sources";
  }

  return {
    topic: input.topic,
    uniqueSources: unique,
    duplicateSourceUrls: duplicateUrls,
    staleSourceIds,
    averageCredibility,
    citationValidation,
    invalidSourceIds: invalidSourceList,
    claimsByKind,
    groundingStatus,
    warnings
  };
}


export type ClaimQuoteTraceability = {
  claimId: string;
  sourceId: string;
  status: "quote_found" | "quote_not_found" | "source_content_unavailable" | "invalid_quote";
  quote: string;
};

function normalizeEvidenceText(value: string): string {
  return value.normalize("NFKC").replace(/\\s+/g, " ").trim().toLocaleLowerCase();
}

/**
 * Checks whether caller-provided evidence quotations occur verbatim (after
 * whitespace/case normalization) in the supplied source text. This is a
 * traceability check only, not semantic entailment or publisher authentication.
 */
export function verifyClaimQuoteTraceability(
  claims: ResearchClaim[],
  sources: ResearchSource[]
): ClaimQuoteTraceability[] {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const results: ClaimQuoteTraceability[] = [];
  for (const claim of claims) {
    for (const evidence of claim.evidenceQuotes ?? []) {
      const quote = evidence.quote.trim();
      const source = sourceById.get(evidence.sourceId);
      let status: ClaimQuoteTraceability["status"];
      if (!quote || quote.length > 1000) status = "invalid_quote";
      else if (!source?.content?.trim()) status = "source_content_unavailable";
      else status = normalizeEvidenceText(source.content).includes(normalizeEvidenceText(quote))
        ? "quote_found" : "quote_not_found";
      results.push({ claimId: claim.id, sourceId: evidence.sourceId, status, quote });
    }
  }
  return results;
}
