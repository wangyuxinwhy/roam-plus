// Unit tests for Exa schemas, validators, request builders, response normalization, and HTTP error handling.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildContentsBody,
	buildFindSimilarBody,
	buildSearchBody,
	callExaContents,
	callExaFindSimilar,
	callExaPing,
	callExaSearch,
	ExaApiError,
	MAX_RESPONSE_BYTES,
	normalizeContentsResponse,
	normalizeFindSimilarResponse,
	normalizeSearchResponse,
} from "../exa-client.ts";
import {
	DEFAULT_BASE_URL,
	DEFAULT_CONNECTION_CONFIG,
	DEFAULT_MAX_CHARACTERS,
	normalizeBaseUrl,
	resolveConnectionConfig,
	validateApiKey,
	validateIsoDate,
	validateWebUrl,
} from "../schemas.ts";

describe("schemas & validators", () => {
	it("normalizes valid HTTPS and loopback HTTP base URLs", () => {
		assert.equal(normalizeBaseUrl("https://api.exa.ai///"), DEFAULT_BASE_URL);
		assert.equal(normalizeBaseUrl("  https://proxy.example.com/exa/  "), "https://proxy.example.com/exa");
		assert.equal(normalizeBaseUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
		assert.equal(normalizeBaseUrl("http://localhost:3000"), "http://localhost:3000");
		assert.equal(normalizeBaseUrl("http://[::1]:4000/v1/"), "http://[::1]:4000/v1");
	});

	it("rejects insecure, credentialed, or malformed base URLs", () => {
		assert.throws(() => normalizeBaseUrl(""), /cannot be empty/);
		assert.throws(() => normalizeBaseUrl("not-a-url"), /Invalid Exa base URL/);
		assert.throws(() => normalizeBaseUrl("http://api.exa.ai"), /must use https:\/\//);
		assert.throws(() => normalizeBaseUrl("https://user:pass@api.exa.ai"), /embedded credentials/);
		assert.throws(() => normalizeBaseUrl("https://api.exa.ai?foo=bar"), /query parameters/);
		assert.throws(() => normalizeBaseUrl("https://api.exa.ai#frag"), /hash fragment/);
		assert.throws(() => normalizeBaseUrl("https://example.org/?"), /query parameters/);
		assert.throws(() => normalizeBaseUrl("https://example.org/#"), /hash fragment/);
	});

	it("validates API keys without echoing secrets in error messages", () => {
		assert.equal(validateApiKey("  exa_live_12345  "), "exa_live_12345");
		assert.throws(() => validateApiKey("   "), /cannot be empty/);
		const badKey = "secret_key_with space";
		assert.throws(
			() => validateApiKey(badKey),
			(err: unknown) => err instanceof Error && !err.message.includes(badKey),
		);
		assert.throws(() => validateApiKey("a".repeat(513)), /too long/);
	});

	it("validates web URLs and ISO dates", () => {
		assert.equal(validateWebUrl("https://example.com/doc"), "https://example.com/doc");
		assert.throws(() => validateWebUrl("file:///etc/passwd"), /only http:\/\/ and https:\/\//);
		assert.throws(() => validateWebUrl("javascript:alert(1)"), /only http:\/\/ and https:\/\//);
		assert.throws(() => validateWebUrl("https://user:pass@example.org"), /embedded credentials/);
		assert.throws(() => validateIsoDate("2026-02-29", "startPublishedDate"), /Invalid calendar date/);
		const leapDay = "2024-02-29T23:30:00-02:00";
		assert.equal(validateIsoDate(leapDay, "endPublishedDate"), leapDay);
		assert.equal(validateIsoDate("2026-01-15", "startPublishedDate"), "2026-01-15");
		assert.equal(validateIsoDate("2026-01-15T12:30:00Z", "startPublishedDate"), "2026-01-15T12:30:00Z");
		assert.throws(() => validateIsoDate("01/15/2026", "startPublishedDate"), /Invalid ISO 8601/);
		assert.throws(() => validateIsoDate("2026-13-99", "startPublishedDate"), /Invalid calendar date/);
	});

	it("resolves partial connection config with range checks", () => {
		assert.deepEqual(resolveConnectionConfig({}), DEFAULT_CONNECTION_CONFIG);
		assert.deepEqual(resolveConnectionConfig({ defaultMaxCharacters: 12_000, timeoutMs: 10_000 }), {
			baseUrl: DEFAULT_BASE_URL,
			defaultMaxCharacters: 12_000,
			timeoutMs: 10_000,
		});
		assert.throws(() => resolveConnectionConfig({ defaultMaxCharacters: 500 }), /defaultMaxCharacters/);
		assert.throws(() => resolveConnectionConfig({ timeoutMs: 500 }), /timeoutMs/);
	});
});

describe("request builders", () => {
	it("builds /search body with lightweight highlights by default", () => {
		const body = buildSearchBody({ query: "  pi roam plugins  " });
		assert.deepEqual(body, {
			query: "pi roam plugins",
			numResults: 8,
			type: "auto",
			contents: { highlights: true },
		});
	});

	it("respects explicit highlights: false and full filter options in /search", () => {
		const body = buildSearchBody({
			query: "exa api",
			type: "deep",
			numResults: 5,
			category: "research paper",
			includeDomains: ["arxiv.org"],
			excludeDomains: ["spam.test"],
			startPublishedDate: "2025-01-01",
			endPublishedDate: "2026-01-01",
			includeText: ["transformer"],
			excludeText: ["sponsored"],
			userLocation: "US",
			highlights: false,
			text: { maxCharacters: 5000, verbosity: "compact" },
			summary: { query: "key findings" },
			maxAgeHours: 24,
		});
		assert.deepEqual(body, {
			query: "exa api",
			numResults: 5,
			type: "deep",
			category: "research paper",
			includeDomains: ["arxiv.org"],
			excludeDomains: ["spam.test"],
			startPublishedDate: "2025-01-01",
			endPublishedDate: "2026-01-01",
			includeText: ["transformer"],
			excludeText: ["sponsored"],
			userLocation: "US",
			contents: {
				text: { maxCharacters: 5000, verbosity: "compact" },
				summary: { query: "key findings" },
				maxAgeHours: 24,
			},
		});
	});

	it("builds /contents body with defaultMaxCharacters when no content flags given", () => {
		const body = buildContentsBody({ urls: ["https://example.com/a"] }, DEFAULT_MAX_CHARACTERS);
		assert.deepEqual(body, {
			urls: ["https://example.com/a"],
			text: { maxCharacters: DEFAULT_MAX_CHARACTERS },
		});
	});

	it("does not force text in /contents when highlights or summary is requested", () => {
		const body = buildContentsBody(
			{
				urls: ["https://example.com/a"],
				highlights: { query: "pricing", maxCharacters: 1500 },
				links: 5,
				maxAgeHours: 0,
			},
			DEFAULT_MAX_CHARACTERS,
		);
		assert.deepEqual(body, {
			urls: ["https://example.com/a"],
			highlights: { query: "pricing", maxCharacters: 1500 },
			maxAgeHours: 0,
			extras: { links: 5 },
		});
	});

	it("enforces subpages fan-out cap and requires at least one content mode", () => {
		assert.throws(
			() =>
				buildContentsBody(
					{
						urls: Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`),
						subpages: 5,
					},
					DEFAULT_MAX_CHARACTERS,
				),
			/exceeds the limit of 50/,
		);
		assert.throws(
			() =>
				buildContentsBody(
					{ urls: ["https://example.com"], text: false, highlights: false, summary: false },
					40_000,
				),
			/At least one of text, highlights, summary, or links/,
		);
	});

	it("builds /findSimilar body with excludeSourceDomain true by default", () => {
		const body = buildFindSimilarBody({ url: "https://example.com/post" });
		assert.deepEqual(body, {
			url: "https://example.com/post",
			numResults: 8,
			excludeSourceDomain: true,
			contents: { highlights: true },
		});
	});
});

describe("response normalization", () => {
	it("normalizes /search response including statuses, subpages, links, and structured warnings", () => {
		const normalized = normalizeSearchResponse({
			requestId: "req_1",
			resolvedSearchType: "neural",
			results: [
				{
					id: "id_1",
					url: "https://example.com/1",
					title: null,
					publishedDate: "2026-02-01",
					author: "Ada",
					score: 0.91,
					highlights: ["highlight A", 42],
					summary: "Short summary",
					extras: { links: ["https://example.com/link"] },
					subpages: [{ url: "https://example.com/1/sub", title: "Sub", text: "Sub body" }],
				},
				{ title: "missing url ignored" },
			],
			statuses: [
				{ id: "https://example.com/1", status: "success", source: "cached" },
				{
					id: "https://example.com/2",
					status: "error",
					error: { tag: "CRAWL_TIMEOUT", httpStatusCode: 504 },
				},
			],
			notices: [{ code: "INFO", message: "Using neural search" }],
			warnings: ["Partial results"],
		});

		assert.deepEqual(normalized, {
			requestId: "req_1",
			resolvedSearchType: "neural",
			results: [
				{
					id: "id_1",
					url: "https://example.com/1",
					title: null,
					publishedDate: "2026-02-01",
					author: "Ada",
					score: 0.91,
					highlights: ["highlight A"],
					summary: "Short summary",
					links: ["https://example.com/link"],
					subpages: [
						{ id: "https://example.com/1/sub", url: "https://example.com/1/sub", title: "Sub", text: "Sub body" },
					],
				},
			],
			statuses: [
				{ id: "https://example.com/1", status: "success", source: "cached" },
				{
					id: "https://example.com/2",
					status: "error",
					error: { tag: "CRAWL_TIMEOUT", httpStatusCode: 504 },
				},
			],
			notices: ["INFO: Using neural search"],
			warnings: ["Partial results"],
		});
	});

	it("normalizes /contents and /findSimilar responses and rejects non-object payloads", () => {
		assert.deepEqual(normalizeContentsResponse({ results: [] }), { results: [] });
		assert.deepEqual(normalizeFindSimilarResponse({ results: [] }), { results: [] });
		assert.throws(() => normalizeSearchResponse("oops"), ExaApiError);
	});
});

describe("HTTP execution & error mapping", () => {
	const baseOpts = {
		baseUrl: "https://api.exa.ai/",
		apiKey: "exa_secret_token_999",
		timeoutMs: 5_000,
	};

	it("sends x-api-key header and parses responses for search, contents, findSimilar, and ping", async () => {
		const seen: Array<{ url: string; apiKey: string | null; body: unknown }> = [];
		const mockFetch: typeof fetch = async (input, init) => {
			const headers = new Headers(init?.headers);
			seen.push({
				url: String(input),
				apiKey: headers.get("x-api-key"),
				body: JSON.parse(String(init?.body)),
			});
			return new Response(
				JSON.stringify({
					requestId: "r1",
					resolvedSearchType: "fast",
					results: [{ id: "1", url: "https://example.com", title: "Example", text: "Hello" }],
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		};

		const searchRes = await callExaSearch({ query: "hello" }, { ...baseOpts, fetch: mockFetch });
		const contentsRes = await callExaContents({ urls: ["https://example.com"] }, 15_000, {
			...baseOpts,
			fetch: mockFetch,
		});
		const similarRes = await callExaFindSimilar({ url: "https://example.com" }, { ...baseOpts, fetch: mockFetch });
		const pingRes = await callExaPing({ ...baseOpts, fetch: mockFetch });

		assert.equal(searchRes.results[0]?.title, "Example");
		assert.equal(contentsRes.results[0]?.text, "Hello");
		assert.equal(similarRes.results[0]?.url, "https://example.com");
		assert.deepEqual(pingRes, { resolvedSearchType: "fast" });
		assert.deepEqual(
			seen.map((s) => s.url),
			[
				"https://api.exa.ai/search",
				"https://api.exa.ai/contents",
				"https://api.exa.ai/findSimilar",
				"https://api.exa.ai/search",
			],
		);
		assert.ok(seen.every((s) => s.apiKey === "exa_secret_token_999"));
	});

	it("refuses redirects without following them or exposing the destination", async () => {
		const mockFetch: typeof fetch = async (_url, init) => {
			assert.equal(init?.redirect, "manual");
			return new Response(null, { status: 307, headers: { location: `https://example.org/${baseOpts.apiKey}` } });
		};
		await assert.rejects(
			() => callExaPing({ ...baseOpts, fetch: mockFetch }),
			(err: unknown) =>
				err instanceof ExaApiError &&
				err.httpStatus === 307 &&
				!err.retryable &&
				!err.message.includes(baseOpts.apiKey),
		);
	});

	it("rejects a 200 error envelope instead of reporting a successful connection", async () => {
		await assert.rejects(
			() => callExaPing({ ...baseOpts, fetch: async () => Response.json({ error: "bad gateway" }) }),
			/missing a results array/,
		);
	});

	it("redacts decoded key echoes in successful results and diagnostics", async () => {
		const fetch: typeof globalThis.fetch = async () =>
			Response.json({
				resolvedSearchType: baseOpts.apiKey,
				warnings: [`header: ${baseOpts.apiKey}`],
				results: [{ url: "https://example.org", highlights: [baseOpts.apiKey] }],
			});
		const result = await callExaSearch({ query: "hello" }, { ...baseOpts, fetch });
		assert.deepEqual(result.results[0]?.highlights, ["[REDACTED]"]);
		assert.ok(!JSON.stringify(result).includes(baseOpts.apiKey));
	});

	it("maps HTTP 401/402/429/500/400 accurately and redacts API key from error text", async () => {
		const cases: Array<{ status: number; body: string; retryable: boolean; pattern: RegExp }> = [
			{
				status: 401,
				body: `{"error":"invalid key ${baseOpts.apiKey}"}`,
				retryable: false,
				pattern: /rejected the API key/,
			},
			{ status: 402, body: `{"error":"out of credits"}`, retryable: false, pattern: /credits exhausted/ },
			{ status: 429, body: `{"error":"slow down"}`, retryable: true, pattern: /rate limit/ },
			{ status: 503, body: `upstream down`, retryable: true, pattern: /service error/ },
			{
				status: 400,
				body: `{"message":"bad filter ${baseOpts.apiKey}"}`,
				retryable: false,
				pattern: /bad filter \[REDACTED\]/,
			},
		];

		for (const c of cases) {
			const mockFetch: typeof fetch = async () => new Response(c.body, { status: c.status });
			await assert.rejects(
				() => callExaSearch({ query: "test" }, { ...baseOpts, fetch: mockFetch }),
				(err: unknown) => {
					assert.ok(err instanceof ExaApiError);
					assert.equal(err.httpStatus, c.status);
					assert.equal(err.retryable, c.retryable);
					assert.match(err.message, c.pattern);
					assert.ok(!err.message.includes(baseOpts.apiKey), "API key must never leak in error messages");
					return true;
				},
			);
		}
	});

	it("rejects oversized responses (via Content-Length and streaming body)", async () => {
		const headerTooBig: typeof fetch = async () =>
			new Response("{}", {
				status: 200,
				headers: { "content-length": String(MAX_RESPONSE_BYTES + 1) },
			});
		await assert.rejects(() => callExaSearch({ query: "big" }, { ...baseOpts, fetch: headerTooBig }), /safety limit/);

		const chunk = new Uint8Array(1024 * 1024);
		const streamTooBig: typeof fetch = async () =>
			new Response(
				new ReadableStream({
					start(controller) {
						for (let i = 0; i < 11; i++) controller.enqueue(chunk);
						controller.close();
					},
				}),
				{ status: 200 },
			);
		await assert.rejects(
			() => callExaSearch({ query: "big stream" }, { ...baseOpts, fetch: streamTooBig }),
			/safety limit/,
		);
	});

	it("reports timeout as retryable ExaApiError and propagates caller abort", async () => {
		const hangingFetch: typeof fetch = (_url, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")));
			});

		await assert.rejects(
			() => callExaSearch({ query: "slow" }, { ...baseOpts, timeoutMs: 25, fetch: hangingFetch }),
			(err: unknown) => err instanceof ExaApiError && err.retryable && /timed out/.test(err.message),
		);

		const caller = new AbortController();
		setTimeout(() => caller.abort(new Error("user cancelled")), 15);
		await assert.rejects(
			() =>
				callExaSearch(
					{ query: "cancel" },
					{ ...baseOpts, timeoutMs: 5_000, signal: caller.signal, fetch: hangingFetch },
				),
			/user cancelled/,
		);
	});
});
