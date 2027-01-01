// Shared Exa schemas, defaults, and pure validators used by contract, server, worker, and web facets.

import {
	arr,
	bool,
	described,
	int,
	invalid,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";

/** Default Exa REST API origin. */
export const DEFAULT_BASE_URL = "https://api.exa.ai";

/** Default character budget for `contents` text retrieval in Code Mode. */
export const DEFAULT_MAX_CHARACTERS = 40_000;

/** Default HTTP request timeout in milliseconds. */
export const DEFAULT_TIMEOUT_MS = 25_000;

/** Bounds for configurable `defaultMaxCharacters`. */
export const MIN_MAX_CHARACTERS = 1_000;
export const MAX_MAX_CHARACTERS = 200_000;

/** Bounds for configurable `timeoutMs`. */
export const MIN_TIMEOUT_MS = 3_000;
export const MAX_TIMEOUT_MS = 120_000;

/** Maximum URLs accepted in a single `contents` batch call. */
export const MAX_CONTENTS_URLS = 20;

/** Maximum `urls.length * subpages` product per `contents` request. */
export const MAX_SUBPAGE_FANOUT = 50;

/** Supported Exa search types. */
export const EXA_SEARCH_TYPES = [
	"auto",
	"fast",
	"instant",
	"lite",
	"neural",
	"keyword",
	"deep",
	"deep-lite",
	"deep-reasoning",
] as const;

export const ExaSearchType = oneOf(...EXA_SEARCH_TYPES);
export type ExaSearchType = Static<typeof ExaSearchType>;

/** Exa text verbosity modes. */
export const EXA_VERBOSITY_VALUES = ["compact", "standard", "full"] as const;
export const ExaVerbosity = oneOf(...EXA_VERBOSITY_VALUES);
export type ExaVerbosity = Static<typeof ExaVerbosity>;

/** Highlights request option: `true` for dynamic defaults, `false` to omit, or detailed options. */
export const ExaHighlightsOption = union([
	bool(),
	obj({
		query: opt(described(str({ min: 1, max: 500 }), "Focus query to guide which excerpts Exa highlights.")),
		maxCharacters: opt(
			described(int({ min: 50, max: 50_000 }), "Explicit max character budget for highlights per page."),
		),
	}),
]);
export type ExaHighlightsOption = Static<typeof ExaHighlightsOption>;

/** Text request option: `true`/`false` or detailed options. */
export const ExaTextOption = union([
	bool(),
	obj({
		maxCharacters: opt(
			described(
				int({ min: 1, max: MAX_MAX_CHARACTERS }),
				"Maximum characters of extracted page text per URL (1–200,000).",
			),
		),
		includeHtmlTags: opt(described(bool(), "Keep lightweight HTML tags in returned text when true.")),
		verbosity: opt(
			described(ExaVerbosity, 'Content filtering verbosity: "compact" (main content), "standard", or "full".'),
		),
	}),
]);
export type ExaTextOption = Static<typeof ExaTextOption>;

/** Summary request option: `true`/`false` or a focused summary query. */
export const ExaSummaryOption = union([
	bool(),
	obj({
		query: opt(described(str({ min: 1, max: 500 }), "Question or focus guiding the page summary.")),
	}),
]);
export type ExaSummaryOption = Static<typeof ExaSummaryOption>;

/** Connection configuration stored for an ExaConnection thing (non-secret fields). */
export const ExaConnectionConfig = obj({
	baseUrl: str({ min: 1, max: 512 }),
	defaultMaxCharacters: int({ min: MIN_MAX_CHARACTERS, max: MAX_MAX_CHARACTERS }),
	timeoutMs: int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }),
});
export type ExaConnectionConfig = Static<typeof ExaConnectionConfig>;

/** Partial connection settings accepted at creation (`making`) and update (`configure`). */
export const ExaConnectionInput = obj({
	baseUrl: opt(str({ min: 1, max: 512 })),
	defaultMaxCharacters: opt(int({ min: MIN_MAX_CHARACTERS, max: MAX_MAX_CHARACTERS })),
	timeoutMs: opt(int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS })),
});
export type ExaConnectionInput = Static<typeof ExaConnectionInput>;

/** Manual connection test outcome returned to Settings UI. */
export const ExaTestResult = obj({
	ok: bool(),
	resolvedSearchType: opt(str()),
	error: opt(str()),
	httpStatus: opt(int()),
});
export type ExaTestResult = Static<typeof ExaTestResult>;

/** Request payload for Exa `POST /search`. */
export const ExaSearchRequest = obj({
	query: described(str({ min: 1, max: 2_000 }), "Search query string (semantic natural language or keywords)."),
	numResults: opt(described(int({ min: 1, max: 50 }), "Number of results to return (1–50, default 8).")),
	type: opt(
		described(
			ExaSearchType,
			'Search mode: "auto" (default), "fast", "instant", "lite", "neural", "keyword", "deep", "deep-lite", or "deep-reasoning".',
		),
	),
	category: opt(
		described(
			str({ min: 1, max: 64 }),
			'Optional category filter (e.g. "company", "news", "publication", "research paper", "financial report", "personal site", "people", "github").',
		),
	),
	includeDomains: opt(
		described(
			arr(str({ min: 1, max: 256 }), { max: 100 }),
			'Only return results from these domains (e.g. ["docs.python.org"]).',
		),
	),
	excludeDomains: opt(described(arr(str({ min: 1, max: 256 }), { max: 100 }), "Exclude results from these domains.")),
	startPublishedDate: opt(
		described(
			str({ min: 4, max: 40 }),
			'Only include pages published on or after this ISO 8601 date/datetime (e.g. "2026-01-01" or "2026-01-01T00:00:00Z").',
		),
	),
	endPublishedDate: opt(
		described(str({ min: 4, max: 40 }), "Only include pages published on or before this ISO 8601 date/datetime."),
	),
	includeText: opt(
		described(
			arr(str({ min: 1, max: 200 }), { max: 5 }),
			"Phrase(s) that must appear in the page text (Exa typically supports 1 phrase of up to 5 words).",
		),
	),
	excludeText: opt(
		described(arr(str({ min: 1, max: 200 }), { max: 5 }), "Phrase(s) that must not appear in the page text."),
	),
	userLocation: opt(
		described(
			str({ min: 2, max: 2, pattern: "^[A-Z]{2}$" }),
			'Two-letter ISO 3166-1 country code to localize results (e.g. "US").',
		),
	),
	highlights: opt(
		described(
			ExaHighlightsOption,
			"Return concise relevant excerpts per result (default true; pass false for metadata/URLs only).",
		),
	),
	text: opt(
		described(
			ExaTextOption,
			"Optionally include page text directly in search results (omitted by default; prefer contents() for full-page reads).",
		),
	),
	summary: opt(described(ExaSummaryOption, "Optionally include an AI summary per search result.")),
	maxAgeHours: opt(
		described(
			int({ min: -1, max: 87_600 }),
			"Freshness control: 0 = live fetch, -1 = cache only, positive integer = max cache age in hours.",
		),
	),
});
export type ExaSearchRequest = Static<typeof ExaSearchRequest>;

/** Request payload for Exa `POST /contents`. */
export const ExaContentsRequest = obj({
	urls: described(
		arr(str({ min: 1, max: 2_048 }), { min: 1, max: MAX_CONTENTS_URLS }),
		`One or more HTTP/HTTPS URLs to extract in a single batch (1–${MAX_CONTENTS_URLS}).`,
	),
	text: opt(
		described(
			ExaTextOption,
			"Full page text extraction (defaults to true with the connection's defaultMaxCharacters when highlights and summary are omitted; pass false to skip text).",
		),
	),
	highlights: opt(described(ExaHighlightsOption, "Extract query-focused highlights instead of or alongside text.")),
	summary: opt(described(ExaSummaryOption, "Generate a concise summary for each URL.")),
	maxAgeHours: opt(
		described(
			int({ min: -1, max: 87_600 }),
			"Freshness control: 0 = live crawl, -1 = cache only, positive integer = max cache age in hours.",
		),
	),
	subpages: opt(
		described(
			int({ min: 0, max: 10 }),
			`Linked subpages to crawl per URL (urls.length * subpages must be <= ${MAX_SUBPAGE_FANOUT}).`,
		),
	),
	subpageTarget: opt(
		described(
			union([str({ min: 1, max: 200 }), arr(str({ min: 1, max: 200 }), { min: 1, max: 10 })]),
			'Keyword(s) targeting which subpages to crawl (e.g. "docs", "pricing").',
		),
	),
	links: opt(described(int({ min: 1, max: 50 }), "Include up to this many outbound links per page in result.links.")),
});
export type ExaContentsRequest = Static<typeof ExaContentsRequest>;

/** Request payload for Exa `POST /findSimilar`. */
export const ExaFindSimilarRequest = obj({
	url: described(str({ min: 1, max: 2_048 }), "Reference HTTP/HTTPS URL to find semantically similar pages for."),
	numResults: opt(described(int({ min: 1, max: 50 }), "Number of similar pages to return (1–50, default 8).")),
	excludeSourceDomain: opt(described(bool(), "Exclude pages on the same domain as `url` (default true).")),
	includeDomains: opt(
		described(arr(str({ min: 1, max: 256 }), { max: 100 }), "Only return results from these domains."),
	),
	excludeDomains: opt(described(arr(str({ min: 1, max: 256 }), { max: 100 }), "Exclude results from these domains.")),
	startPublishedDate: opt(
		described(str({ min: 4, max: 40 }), "Only include pages published on or after this ISO 8601 date/datetime."),
	),
	endPublishedDate: opt(
		described(str({ min: 4, max: 40 }), "Only include pages published on or before this ISO 8601 date/datetime."),
	),
	includeText: opt(
		described(arr(str({ min: 1, max: 200 }), { max: 5 }), "Phrase(s) that must appear in the page text."),
	),
	excludeText: opt(
		described(arr(str({ min: 1, max: 200 }), { max: 5 }), "Phrase(s) that must not appear in the page text."),
	),
	highlights: opt(
		described(
			ExaHighlightsOption,
			"Return concise relevant excerpts per result (default true; pass false for metadata/URLs only).",
		),
	),
	text: opt(described(ExaTextOption, "Optionally include page text directly in results.")),
	summary: opt(described(ExaSummaryOption, "Optionally include an AI summary per result.")),
	maxAgeHours: opt(
		described(
			int({ min: -1, max: 87_600 }),
			"Freshness control: 0 = live fetch, -1 = cache only, positive integer = max cache age in hours.",
		),
	),
});
export type ExaFindSimilarRequest = Static<typeof ExaFindSimilarRequest>;

/** Non-recursive page shape used for subpages returned by `contents`. */
const ResultBaseFields = {
	id: described(str(), "Exa result identifier (typically the canonical URL)."),
	url: described(str(), "Page URL."),
	title: described(union([str(), nul()]), "Page title, or null if unavailable."),
	publishedDate: opt(described(str(), "Published date in ISO 8601 format when known.")),
	author: opt(described(str(), "Page author when known.")),
	score: opt(described(num(), "Relevance score when provided by Exa.")),
	text: opt(described(str(), "Extracted page text when requested.")),
	highlights: opt(described(arr(str()), "Concise relevant text excerpts when requested.")),
	summary: opt(described(str(), "AI-generated summary when requested.")),
	links: opt(described(arr(str()), "Outbound links from the page when `links` was requested.")),
};

export const ExaSubpage = obj(ResultBaseFields);
export type ExaSubpage = Static<typeof ExaSubpage>;

export const ExaResult = obj({
	...ResultBaseFields,
	subpages: opt(described(arr(ExaSubpage), "Crawled subpages when `subpages` was requested in contents().")),
});
export type ExaResult = Static<typeof ExaResult>;

/** Per-URL fetch status reported by Exa. */
export const ExaStatus = obj({
	id: described(str(), "Requested URL or result id."),
	status: described(str(), 'Fetch status ("success" or "error").'),
	source: opt(described(str(), 'Content source ("cached" or "crawled").')),
	error: opt(
		described(
			obj({
				tag: opt(str()),
				httpStatusCode: opt(union([int(), nul()])),
			}),
			"Error detail when status is not success.",
		),
	),
});
export type ExaStatus = Static<typeof ExaStatus>;

/** Structured response for `search`. */
export const ExaSearchResponse = obj({
	requestId: opt(described(str(), "Exa request identifier.")),
	resolvedSearchType: opt(described(str(), "Actual search mode Exa executed.")),
	results: described(arr(ExaResult), "Matched pages with requested metadata/excerpts."),
	statuses: opt(described(arr(ExaStatus), "Per-result content fetch status when reported.")),
	notices: opt(described(arr(str()), "Exa notices about query relaxation or result production.")),
	warnings: opt(described(arr(str()), "Exa warnings about ignored or adjusted request fields.")),
});
export type ExaSearchResponse = Static<typeof ExaSearchResponse>;

/** Structured response for `contents`. */
export const ExaContentsResponse = obj({
	requestId: opt(described(str(), "Exa request identifier.")),
	results: described(arr(ExaResult), "Extracted page contents for each succeeded URL."),
	statuses: opt(
		described(arr(ExaStatus), "Per-URL status entries; inspect failed URLs here without losing the whole batch."),
	),
});
export type ExaContentsResponse = Static<typeof ExaContentsResponse>;

/** Structured response for `find_similar`. */
export const ExaFindSimilarResponse = obj({
	requestId: opt(described(str(), "Exa request identifier.")),
	results: described(arr(ExaResult), "Semantically similar pages."),
	statuses: opt(described(arr(ExaStatus), "Per-result content fetch status when reported.")),
});
export type ExaFindSimilarResponse = Static<typeof ExaFindSimilarResponse>;

/** Default non-secret connection settings. */
export const DEFAULT_CONNECTION_CONFIG: ExaConnectionConfig = {
	baseUrl: DEFAULT_BASE_URL,
	defaultMaxCharacters: DEFAULT_MAX_CHARACTERS,
	timeoutMs: DEFAULT_TIMEOUT_MS,
};

/** Loopback hostnames permitted over plaintext HTTP (for local proxies and tests). */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Validates and normalizes an Exa API base URL: requires HTTPS except on loopback hosts,
 * rejects embedded credentials, query strings, and fragments, and strips trailing slashes.
 */
export function normalizeBaseUrl(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length === 0) throw invalid("args", "Exa base URL cannot be empty.");
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw invalid("args", `Invalid Exa base URL. Expected an HTTPS URL such as ${DEFAULT_BASE_URL}.`);
	}
	if (parsed.username !== "" || parsed.password !== "") {
		throw invalid("args", "Exa base URL must not contain embedded credentials.");
	}
	if (parsed.href.includes("?") || parsed.href.includes("#")) {
		throw invalid("args", "Exa base URL must not contain query parameters or a hash fragment.");
	}
	const isHttps = parsed.protocol === "https:";
	const isLoopbackHttp = parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
	if (!isHttps && !isLoopbackHttp) {
		throw invalid("args", "Exa base URL must use https:// (http:// is allowed only for localhost/127.0.0.1/::1).");
	}
	return parsed.toString().replace(/\/+$/, "");
}

/** Validates and trims an Exa API key (visible ASCII only, never echoed in errors). */
export function validateApiKey(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		throw invalid("args", "Exa API key cannot be empty.");
	}
	if (trimmed.length > 512) {
		throw invalid("args", "Exa API key is too long (maximum 512 characters).");
	}
	if (!/^[\x21-\x7E]+$/.test(trimmed)) {
		throw invalid("args", "Exa API key must contain only visible ASCII characters with no spaces or line breaks.");
	}
	return trimmed;
}

/** Validates an HTTP or HTTPS URL argument. */
export function validateWebUrl(raw: string, field = "url"): string {
	const trimmed = raw.trim();
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw invalid("args", `Invalid URL in \`${field}\`. Expected an http:// or https:// URL.`);
	}
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
		throw invalid("args", `Unsupported URL protocol in \`${field}\`: only http:// and https:// URLs are allowed.`);
	}
	if (parsed.username !== "" || parsed.password !== "") {
		throw invalid("args", `URL in \`${field}\` must not contain embedded credentials.`);
	}
	return parsed.toString();
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

/** Validates an ISO 8601 date or datetime string (e.g. `2026-01-01` or `2026-01-01T00:00:00Z`). */
export function validateIsoDate(raw: string, field: string): string {
	const trimmed = raw.trim();
	if (!ISO_DATE_RE.test(trimmed)) {
		throw invalid(
			"args",
			`Invalid ISO 8601 date in \`${field}\`: "${trimmed}". Use YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ.`,
		);
	}
	const normalized = trimmed.length === 10 ? `${trimmed}T00:00:00.000Z` : trimmed;
	// Date.parse rolls dates such as February 30 into March. Check the calendar day before any UTC offset.
	const day = trimmed.slice(0, 10);
	const calendar = new Date(`${day}T00:00:00.000Z`);
	if (
		Number.isNaN(Date.parse(normalized)) ||
		Number.isNaN(calendar.getTime()) ||
		!calendar.toISOString().startsWith(day)
	) {
		throw invalid("args", `Invalid calendar date in \`${field}\`: "${trimmed}".`);
	}
	return trimmed;
}

/** Merges partial input with a base configuration and validates all fields. */
export function resolveConnectionConfig(
	input: ExaConnectionInput,
	base: ExaConnectionConfig = DEFAULT_CONNECTION_CONFIG,
): ExaConnectionConfig {
	const baseUrl = input.baseUrl === undefined ? base.baseUrl : normalizeBaseUrl(input.baseUrl);
	const defaultMaxCharacters = input.defaultMaxCharacters ?? base.defaultMaxCharacters;
	const timeoutMs = input.timeoutMs ?? base.timeoutMs;
	if (
		!Number.isInteger(defaultMaxCharacters) ||
		defaultMaxCharacters < MIN_MAX_CHARACTERS ||
		defaultMaxCharacters > MAX_MAX_CHARACTERS
	) {
		throw invalid(
			"args",
			`defaultMaxCharacters must be an integer between ${MIN_MAX_CHARACTERS} and ${MAX_MAX_CHARACTERS}.`,
		);
	}
	if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
		throw invalid("args", `timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`);
	}
	return { baseUrl, defaultMaxCharacters, timeoutMs };
}
