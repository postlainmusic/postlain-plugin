import test from "node:test";
import assert from "node:assert/strict";
import { searchCrossref, searchFirecrawl, searchResearch, searchWikipedia } from "../../src/core/research-provider";

test("searchResearch rejects blank and oversized queries before network access", async () => {
  await assert.rejects(() => searchResearch("  "), /1 to 300 characters/);
  await assert.rejects(() => searchResearch("x".repeat(301)), /1 to 300 characters/);
});

test("searchResearch rejects duplicate or empty provider selections", async () => {
  await assert.rejects(() => searchResearch("cloudflare", []), /one to three/);
  await assert.rejects(() => searchResearch("cloudflare", ["crossref", "crossref"]), /distinct/);
});

test("searchCrossref normalizes provider records and preserves canonical DOI provenance", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "api.crossref.org");
    assert.equal(url.searchParams.get("query.bibliographic"), "cloudflare workers");
    return new Response(JSON.stringify({
      message: { items: [{
        DOI: "10.1000/example",
        title: ["A research paper"],
        publisher: "Example University Press",
        URL: "https://doi.org/10.1000/example",
        author: [{ given: "Ada", family: "Lovelace" }],
        published: { "date-parts": [[2025, 4, 2]] },
        abstract: "<p>Abstract text.</p>"
      }] }
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const result = await searchCrossref("cloudflare workers", 2);
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].source.id, "crossref:10.1000/example");
    assert.equal(result.results[0].source.url, "https://doi.org/10.1000/example");
    assert.equal(result.results[0].source.sourceType, "academic");
    assert.equal(result.results[0].snippet, "Abstract text.");
    assert.equal(result.results[0].authors?.[0], "Ada Lovelace");
    assert.equal(result.results[0].source.publishedAt, Date.UTC(2025, 3, 2));
    assert.match(result.results[0].source.contentHash || "", /^[a-f0-9]{64}$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("searchWikipedia labels tertiary sources and strips provider HTML from snippets", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    query: { search: [{ pageid: 42, title: "Cloud computing", snippet: "A <span>computing</span> model." }] }
  }), { status: 200 })) as typeof fetch;
  try {
    const result = await searchWikipedia("cloud computing", 1);
    assert.equal(result.results[0].source.url, "https://en.wikipedia.org/?curid=42");
    assert.equal(result.results[0].source.sourceType, "community");
    assert.equal(result.results[0].snippet, "A computing model.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("searchResearch returns partial results when one provider fails", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.hostname === "api.crossref.org") return new Response("unavailable", { status: 503 });
    return new Response(JSON.stringify({ query: { search: [{ pageid: 7, title: "Research", snippet: "Reference." }] } }), { status: 200 });
  }) as typeof fetch;
  try {
    const result = await searchResearch("research", ["crossref", "wikipedia"], 1);
    assert.equal(result.providers.length, 1);
    assert.equal(result.providers[0].provider, "wikipedia");
    assert.ok(result.providers[0].limitations.some((item) => item.includes("crossref")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("searchFirecrawl normalizes web results and records provenance without leaking credentials", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://api.firecrawl.dev/v2/search");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer test-firecrawl-key");
    const request = JSON.parse(String(init?.body));
    assert.equal(request.query, "POSTLAIN plugin");
    assert.equal(request.limit, 2);
    return new Response(JSON.stringify({
      success: true,
      data: { web: [{
        url: "https://example.org/research",
        title: "Research page",
        description: "A useful source excerpt.",
        markdown: "# Research page\\nFull body evidence text.",
        metadata: { siteName: "Example Research", publishedTime: "2026-12-20T00:00:00Z" }
      }] }
    }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const result = await searchFirecrawl("POSTLAIN plugin", "test-firecrawl-key", 2);
    assert.equal(result.provider, "firecrawl");
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].source.url, "https://example.org/research");
    assert.equal(result.results[0].source.publisher, "Example Research");
    assert.equal(result.results[0].source.id.startsWith("firecrawl:"), true);
    assert.equal(result.results[0].snippet, "A useful source excerpt.");
    assert.equal(result.results[0].content, "# Research page Full body evidence text.");
    assert.equal(result.results[0].source.publishedAt, Date.parse("2026-12-20T00:00:00Z"));
    assert.match(result.results[0].source.contentHash || "", /^[a-f0-9]{64}$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("searchResearch allows Firecrawl and isolates an unconfigured Firecrawl provider failure", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    message: { items: [{
      DOI: "10.1000/test",
      title: ["A paper"],
      publisher: "Example University",
      URL: "https://doi.org/10.1000/test"
    }] }
  }), { status: 200 })) as typeof fetch;
  try {
    const result = await searchResearch("research", ["firecrawl", "crossref"], 1);
    assert.equal(result.providers.length, 1);
    assert.equal(result.providers[0].provider, "crossref");
    assert.ok(result.providers[0].limitations.some((item) => item.includes("firecrawl")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
