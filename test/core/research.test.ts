import test from "node:test";
import assert from "node:assert/strict";
import {
  deduplicateSources,
  isSourceFresh,
  reviewResearchBrief,
  scoreSourceMetadataCompleteness,
  validateCitations,
  type ResearchSource
} from "../../src/core/research";

const NOW = 1_700_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeSource(overrides: Partial<ResearchSource> = {}): ResearchSource {
  return {
    id: "s1",
    url: "https://developers.cloudflare.com/workers/",
    title: "Cloudflare Workers Docs",
    publisher: "Cloudflare",
    sourceType: "official",
    retrievedAt: NOW - DAY_MS,
    publishedAt: NOW - 5 * DAY_MS,
    contentHash: "a".repeat(64),
    ...overrides
  };
}

test("scoreSourceMetadataCompleteness measures supplied metadata fields without implying source credibility", () => {
  const official = scoreSourceMetadataCompleteness(makeSource());
  const sparse = scoreSourceMetadataCompleteness(makeSource({ publisher: undefined, contentHash: undefined }));

  assert.equal(official, 1);
  assert.equal(sparse, 1 / 3);
  assert.equal(isSourceFresh(makeSource({ publishedAt: NOW - 300 * DAY_MS }), NOW), false);
});

test("deduplicateSources removes normalized duplicate URLs", () => {
  const { unique, duplicateUrls } = deduplicateSources([
    makeSource({ id: "s1", url: "https://example.com/docs/" }),
    makeSource({ id: "s2", url: "https://EXAMPLE.COM/docs#section" })
  ]);

  assert.equal(unique.length, 1);
  assert.equal(duplicateUrls.length, 1);
});

test("validateCitations detects missing citations and uncited observed facts", () => {
  const result = validateCitations(
    [makeSource({ id: "s1" })],
    [
      { id: "c1", statement: "Fact with citation", kind: "observed_fact", citationIds: ["s1"] },
      { id: "c2", statement: "Fact without citation", kind: "observed_fact", citationIds: [] },
      { id: "c3", statement: "Proposal", kind: "proposal", citationIds: ["missing-id"] }
    ]
  );

  assert.equal(result.valid, false);
  assert.deepEqual(result.uncitedFactIds, ["c2"]);
  assert.deepEqual(result.missingCitationIds, ["missing-id"]);
});

test("reviewResearchBrief groups claims by kind and reports grounded status", () => {
  const review = reviewResearchBrief({
    topic: "Workers MCP routing",
    now: NOW,
    sources: [makeSource()],
    claims: [
      { id: "c1", statement: "Route matches /mcp", kind: "observed_fact", citationIds: ["s1"] },
      { id: "c2", statement: "Owner prefers strict auth", kind: "user_claim", citationIds: [] },
      { id: "c3", statement: "Add retry on smoke test", kind: "proposal", citationIds: [] },
      { id: "c4", statement: "KV propagation settles in seconds", kind: "assumption", citationIds: [] }
    ]
  });

  assert.equal(review.groundingStatus, "grounded");
  assert.equal(review.averageMetadataCompleteness, 1);
  assert.ok(review.warnings.some((warning) => warning.includes("not a source credibility rating")));
  assert.equal(review.claimsByKind.observed_fact.length, 1);
  assert.equal(review.claimsByKind.user_claim.length, 1);
  assert.equal(review.claimsByKind.proposal.length, 1);
  assert.equal(review.claimsByKind.assumption.length, 1);
});

test("reviewResearchBrief marks source-free observed facts as needing sources", () => {
  const review = reviewResearchBrief({
    topic: "Unverified claim",
    now: NOW,
    sources: [],
    claims: [{ id: "c1", statement: "Unsupported fact", kind: "observed_fact", citationIds: [] }]
  });
  assert.equal(review.groundingStatus, "needs_sources");
  assert.deepEqual(review.citationValidation.uncitedFactIds, ["c1"]);
});

test("reviewResearchBrief marks stale source material separately from missing citations", () => {
  const review = reviewResearchBrief({
    topic: "Old information",
    now: NOW,
    sources: [makeSource({ publishedAt: NOW - 300 * DAY_MS })],
    claims: [{ id: "c1", statement: "Previously cited fact", kind: "observed_fact", citationIds: ["s1"] }]
  });
  assert.equal(review.groundingStatus, "stale_sources");
  assert.deepEqual(review.staleSourceIds, ["s1"]);
  assert.equal(review.citationValidation.valid, true);
});


test("reviewResearchBrief rejects future-dated and malformed source metadata", () => {
  const review = reviewResearchBrief({
    topic: "Metadata integrity",
    now: NOW,
    sources: [
      makeSource({ id: "future", url: "https://example.com/future", publishedAt: NOW + 2 * DAY_MS }),
      makeSource({ id: "bad-hash", url: "https://example.com/bad-hash", contentHash: "not-a-sha256" }),
      makeSource({ id: "unsafe-url", url: "http://example.com/source" })
    ],
    claims: [
      { id: "c1", statement: "Claim", kind: "observed_fact", citationIds: ["future"] }
    ]
  });
  assert.equal(review.groundingStatus, "invalid_sources");
  assert.deepEqual(review.invalidSourceIds, ["bad-hash", "future", "unsafe-url"]);
  assert.ok(review.warnings.some((warning) => warning.includes("Invalid or ambiguous")));
});

test("isSourceFresh treats materially future-dated publication metadata as invalid", () => {
  assert.equal(isSourceFresh(makeSource({ publishedAt: NOW + DAY_MS }), NOW), false);
});


test("normalizeSourceUrl preserves case-sensitive paths while removing fragments and trailing slashes", () => {
  const { unique, duplicateUrls } = deduplicateSources([
    makeSource({ id: "upper", url: "https://example.com/Guide/" }),
    makeSource({ id: "same", url: "https://EXAMPLE.com/Guide#intro" }),
    makeSource({ id: "lower", url: "https://example.com/guide" })
  ]);
  assert.equal(unique.length, 2);
  assert.equal(duplicateUrls.length, 1);
});


test("verifyClaimQuoteTraceability checks exact source-text traceability without claiming semantic support", async () => {
  const { verifyClaimQuoteTraceability } = await import("../../src/core/research");
  const sources = [
    makeSource({ id: "s1", content: "The service processed 120 requests during the measured interval." }),
    makeSource({ id: "s2" })
  ];
  const claims = [{
    id: "c1", statement: "The service processed 120 requests.",
    kind: "observed_fact" as const, citationIds: ["s1", "s2"],
    evidenceQuotes: [
      { sourceId: "s1", quote: "processed 120 requests during the measured interval" },
      { sourceId: "s1", quote: "processed 900 requests" },
      { sourceId: "s2", quote: "any quote" },
      { sourceId: "missing", quote: "any quote" }
    ]
  }];
  const result = verifyClaimQuoteTraceability(claims, sources);
  assert.deepEqual(result.map((item) => item.status), [
    "quote_found", "quote_not_found", "source_content_unavailable", "source_content_unavailable"
  ]);
});
