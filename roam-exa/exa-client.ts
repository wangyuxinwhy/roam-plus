// Server-side HTTP client for Exa's REST API (/search, /contents, /findSimilar).
// Zero runtime dependencies: uses Node's native fetch, bounded response reads,
// strict payload validation, and defensive response normalization for Chord schemas.

import { invalid, PluginError } from "@earendil-works/pi-roam/v1";
import { exaPlugin } from "./plugin.ts";
import {
	type ExaContentsRequest,
	type ExaContentsResponse,
	type ExaFindSimilarRequest,
	type ExaFindSimilarResponse,
	type ExaHighlightsOption,
	type ExaResult,
	type ExaSearchRequest,
	type ExaSearchResponse,
	type ExaStatus,
	type ExaSubpage,
	type ExaSummaryOption,
	type ExaTextOption,
	MAX_SUBPAGE_FANOUT,
	validateIsoDate,
	validateWebUrl,
} from "./schemas.ts";

/** Hard ceiling on a single Exa HTTP response body (10 MiB) to protect server memory. */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

/** Maximum length of an upstream error snippet included in an error message. */
const MAX_ERROR_SNIPPET = 300;

/** Structured error thrown for Exa HTTP / transport failures. Never contains the API key. */
export class ExaApiError extends PluginError {
	readonly httpStatus?: number;
	readonly retryable: boolean;

	constructor(message: string, options: { readonly httpStatus?: number; readonly retryable: boolean }) {
		// Only a PluginError preserves actionable, sanitized details across the server/worker boundary.
		super(exaPlugin.id("api-error"), message, {
			retryable: options.retryable,
			...(options.httpStatus === undefined ? {} : { httpStatus: options.httpStatus }),
		});
		this.name = "ExaApiError";
		this.httpStatus = options.httpStatus;
		this.retryable = options.retryable;
	}
}

/** Options passed to Exa HTTP calls. */
export type ExaCallOptions = {
	readonly baseUrl: string;
	readonly apiKey: string;
	readonly timeoutMs: number;
	readonly signal?: AbortSignal;
	readonly fetch?: typeof fetch;
};

/** Builds the JSON body for `POST /search`. */
export function buildSearchBody(req: ExaSearchRequest): Record<string, unknown> {
	const query = req.query.trim();
	if (query.length === 0) throw invalid("args", "Search query cannot be empty.");

	const body: Record<string, unknown> = {
		query,
		numResults: req.numResults ?? 8,
		type: req.type ?? "auto",
	};

	if (req.category !== undefined) body.category = req.category.trim();
	if (req.includeDomains !== undefined && req.includeDomains.length > 0) body.includeDomains = req.includeDomains;
	if (req.excludeDomains !== undefined && req.excludeDomains.length > 0) body.excludeDomains = req.excludeDomains;
	if (req.startPublishedDate !== undefined) {
		body.startPublishedDate = validateIsoDate(req.startPublishedDate, "startPublishedDate");
	}
	if (req.endPublishedDate !== undefined) {
		body.endPublishedDate = validateIsoDate(req.endPublishedDate, "endPublishedDate");
	}
	if (req.includeText !== undefined && req.includeText.length > 0) body.includeText = req.includeText;
	if (req.excludeText !== undefined && req.excludeText.length > 0) body.excludeText = req.excludeText;
	if (req.userLocation !== undefined) body.userLocation = req.userLocation;

	const contents = buildSearchContents({
		highlights: req.highlights,
		text: req.text,
		summary: req.summary,
		maxAgeHours: req.maxAgeHours,
	});
	if (contents !== undefined) body.contents = contents;

	return body;
}

/** Builds the JSON body for `POST /contents`. */
export function buildContentsBody(req: ExaContentsRequest, defaultMaxCharacters: number): Record<string, unknown> {
	if (req.urls.length === 0) throw invalid("args", "At least one URL is required for contents().");
	const urls = req.urls.map((url) => validateWebUrl(url, "urls"));

	if (req.subpages !== undefined && urls.length * req.subpages > MAX_SUBPAGE_FANOUT) {
		throw invalid(
			"args",
			`urls.length * subpages (${urls.length * req.subpages}) exceeds the limit of ${MAX_SUBPAGE_FANOUT}. Pass fewer URLs or lower subpages.`,
		);
	}

	const body: Record<string, unknown> = { urls };

	const wantsHighlights = req.highlights !== undefined && req.highlights !== false;
	const wantsSummary = req.summary !== undefined && req.summary !== false;
	const wantsLinks = req.links !== undefined;

	if (req.text === undefined) {
		if (!wantsHighlights && !wantsSummary) {
			body.text = { maxCharacters: defaultMaxCharacters };
		}
	} else if (req.text === true) {
		body.text = { maxCharacters: defaultMaxCharacters };
	} else if (typeof req.text === "object") {
		body.text = {
			...req.text,
			maxCharacters: req.text.maxCharacters ?? defaultMaxCharacters,
		};
	}

	const highlights = serializeHighlights(req.highlights);
	if (highlights !== undefined) body.highlights = highlights;

	const summary = serializeSummary(req.summary);
	if (summary !== undefined) body.summary = summary;

	if (req.maxAgeHours !== undefined) body.maxAgeHours = req.maxAgeHours;
	if (req.subpages !== undefined) body.subpages = req.subpages;
	if (req.subpageTarget !== undefined) body.subpageTarget = req.subpageTarget;
	if (wantsLinks) body.extras = { links: req.links };

	if (body.text === undefined && body.highlights === undefined && body.summary === undefined && !wantsLinks) {
		throw invalid("args", "At least one of text, highlights, summary, or links must be enabled in contents().");
	}

	return body;
}

/** Builds the JSON body for `POST /findSimilar`. */
export function buildFindSimilarBody(req: ExaFindSimilarRequest): Record<string, unknown> {
	const url = validateWebUrl(req.url, "url");
	const body: Record<string, unknown> = {
		url,
		numResults: req.numResults ?? 8,
		excludeSourceDomain: req.excludeSourceDomain ?? true,
	};

	if (req.includeDomains !== undefined && req.includeDomains.length > 0) body.includeDomains = req.includeDomains;
	if (req.excludeDomains !== undefined && req.excludeDomains.length > 0) body.excludeDomains = req.excludeDomains;
	if (req.startPublishedDate !== undefined) {
		body.startPublishedDate = validateIsoDate(req.startPublishedDate, "startPublishedDate");
	}
	if (req.endPublishedDate !== undefined) {
		body.endPublishedDate = validateIsoDate(req.endPublishedDate, "endPublishedDate");
	}
	if (req.includeText !== undefined && req.includeText.length > 0) body.includeText = req.includeText;
	if (req.excludeText !== undefined && req.excludeText.length > 0) body.excludeText = req.excludeText;

	const contents = buildSearchContents({
		highlights: req.highlights,
		text: req.text,
		summary: req.summary,
		maxAgeHours: req.maxAgeHours,
	});
	if (contents !== undefined) body.contents = contents;

	return body;
}

function buildSearchContents(opts: {
	readonly highlights?: ExaHighlightsOption;
	readonly text?: ExaTextOption;
	readonly summary?: ExaSummaryOption;
	readonly maxAgeHours?: number;
}): Record<string, unknown> | undefined {
	const contents: Record<string, unknown> = {};

	// Search & findSimilar default to lightweight highlights unless explicitly turned off.
	const effectiveHighlights = opts.highlights === undefined ? true : opts.highlights;
	const highlights = serializeHighlights(effectiveHighlights);
	if (highlights !== undefined) contents.highlights = highlights;

	if (opts.text === true) {
		contents.text = true;
	} else if (typeof opts.text === "object") {
		contents.text = opts.text;
	}

	const summary = serializeSummary(opts.summary);
	if (summary !== undefined) contents.summary = summary;

	if (opts.maxAgeHours !== undefined) contents.maxAgeHours = opts.maxAgeHours;

	return Object.keys(contents).length > 0 ? contents : undefined;
}

function serializeHighlights(opt: ExaHighlightsOption | undefined): unknown {
	if (opt === undefined || opt === false) return undefined;
	if (opt === true) return true;
	return Object.keys(opt).length > 0 ? opt : true;
}

function serializeSummary(opt: ExaSummaryOption | undefined): unknown {
	if (opt === undefined || opt === false) return undefined;
	if (opt === true) return true;
	return Object.keys(opt).length > 0 ? opt : true;
}

/** Normalizes raw Exa `/search` JSON into our strict Chord schema. */
export function normalizeSearchResponse(raw: unknown): ExaSearchResponse {
	const obj = asRecord(raw, "Exa /search returned a non-object JSON payload.");
	const out: ExaSearchResponse = {
		results: normalizeResults(obj.results),
	};
	const requestId = asString(obj.requestId);
	if (requestId !== undefined) out.requestId = requestId;
	const resolvedSearchType = asString(obj.resolvedSearchType);
	if (resolvedSearchType !== undefined) out.resolvedSearchType = resolvedSearchType;
	const statuses = normalizeStatuses(obj.statuses);
	if (statuses !== undefined) out.statuses = statuses;
	const notices = normalizeNotes(obj.notices);
	if (notices !== undefined) out.notices = notices;
	const warnings = normalizeNotes(obj.warnings);
	if (warnings !== undefined) out.warnings = warnings;
	return out;
}

/** Normalizes raw Exa `/contents` JSON into our strict Chord schema. */
export function normalizeContentsResponse(raw: unknown): ExaContentsResponse {
	const obj = asRecord(raw, "Exa /contents returned a non-object JSON payload.");
	const out: ExaContentsResponse = {
		results: normalizeResults(obj.results),
	};
	const requestId = asString(obj.requestId);
	if (requestId !== undefined) out.requestId = requestId;
	const statuses = normalizeStatuses(obj.statuses);
	if (statuses !== undefined) out.statuses = statuses;
	return out;
}

/** Normalizes raw Exa `/findSimilar` JSON into our strict Chord schema. */
export function normalizeFindSimilarResponse(raw: unknown): ExaFindSimilarResponse {
	const obj = asRecord(raw, "Exa /findSimilar returned a non-object JSON payload.");
	const out: ExaFindSimilarResponse = {
		results: normalizeResults(obj.results),
	};
	const requestId = asString(obj.requestId);
	if (requestId !== undefined) out.requestId = requestId;
	const statuses = normalizeStatuses(obj.statuses);
	if (statuses !== undefined) out.statuses = statuses;
	return out;
}

function normalizeResults(raw: unknown): ExaResult[] {
	if (!Array.isArray(raw)) {
		throw new ExaApiError("Exa API response is missing a results array.", { retryable: false });
	}
	const results: ExaResult[] = [];
	for (const item of raw) {
		const mapped = normalizeResult(item, true);
		if (mapped !== undefined) results.push(mapped);
	}
	return results;
}

function normalizeResult(raw: unknown, allowSubpages: true): ExaResult | undefined;
function normalizeResult(raw: unknown, allowSubpages: false): ExaSubpage | undefined;
function normalizeResult(raw: unknown, allowSubpages: boolean): ExaResult | ExaSubpage | undefined {
	if (!isRecord(raw)) return undefined;
	const url = asString(raw.url);
	if (url === undefined) return undefined;
	const id = asString(raw.id) ?? url;
	const title = typeof raw.title === "string" ? raw.title : null;

	const entry: ExaResult = { id, url, title };

	const publishedDate = asString(raw.publishedDate);
	if (publishedDate !== undefined) entry.publishedDate = publishedDate;
	const author = asString(raw.author);
	if (author !== undefined) entry.author = author;
	if (typeof raw.score === "number" && Number.isFinite(raw.score)) entry.score = raw.score;
	const text = asString(raw.text);
	if (text !== undefined) entry.text = text;
	if (Array.isArray(raw.highlights)) {
		const highlights = raw.highlights.filter((item): item is string => typeof item === "string");
		if (highlights.length > 0) entry.highlights = highlights;
	}
	const summary = asString(raw.summary);
	if (summary !== undefined) entry.summary = summary;

	const extrasLinks = isRecord(raw.extras) && Array.isArray(raw.extras.links) ? raw.extras.links : undefined;
	if (extrasLinks !== undefined) {
		const links = extrasLinks.filter((item): item is string => typeof item === "string");
		if (links.length > 0) entry.links = links;
	}

	if (allowSubpages && Array.isArray(raw.subpages)) {
		const subpages: ExaSubpage[] = [];
		for (const sub of raw.subpages) {
			const mapped = normalizeResult(sub, false);
			if (mapped !== undefined) subpages.push(mapped);
		}
		if (subpages.length > 0) entry.subpages = subpages;
	}

	return entry;
}

function normalizeStatuses(raw: unknown): ExaStatus[] | undefined {
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const statuses: ExaStatus[] = [];
	for (const item of raw) {
		if (!isRecord(item)) continue;
		const id = asString(item.id);
		const status = asString(item.status);
		if (id === undefined || status === undefined) continue;
		const entry: ExaStatus = { id, status };
		const source = asString(item.source);
		if (source !== undefined) entry.source = source;
		if (isRecord(item.error)) {
			const err: NonNullable<ExaStatus["error"]> = {};
			const tag = asString(item.error.tag);
			if (tag !== undefined) err.tag = tag;
			if (typeof item.error.httpStatusCode === "number" && Number.isInteger(item.error.httpStatusCode)) {
				err.httpStatusCode = item.error.httpStatusCode;
			} else if (item.error.httpStatusCode === null) {
				err.httpStatusCode = null;
			}
			if (err.tag !== undefined || err.httpStatusCode !== undefined) {
				entry.error = err;
			}
		}
		statuses.push(entry);
	}
	return statuses.length > 0 ? statuses : undefined;
}

function normalizeNotes(raw: unknown): string[] | undefined {
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const lines: string[] = [];
	for (const item of raw) {
		if (typeof item === "string" && item.trim().length > 0) {
			lines.push(item.trim());
			continue;
		}
		if (isRecord(item)) {
			const parts = [asString(item.code), asString(item.path), asString(item.message)].filter(
				(part): part is string => part !== undefined && part.length > 0,
			);
			if (parts.length > 0) lines.push(parts.join(": "));
		}
	}
	return lines.length > 0 ? lines : undefined;
}

/** Executes `POST /search`. */
export async function callExaSearch(req: ExaSearchRequest, options: ExaCallOptions): Promise<ExaSearchResponse> {
	const raw = await postExa("/search", buildSearchBody(req), options);
	return normalizeSearchResponse(raw);
}

/** Executes `POST /contents`. */
export async function callExaContents(
	req: ExaContentsRequest,
	defaultMaxCharacters: number,
	options: ExaCallOptions,
): Promise<ExaContentsResponse> {
	const raw = await postExa("/contents", buildContentsBody(req, defaultMaxCharacters), options);
	return normalizeContentsResponse(raw);
}

/** Executes `POST /findSimilar`. */
export async function callExaFindSimilar(
	req: ExaFindSimilarRequest,
	options: ExaCallOptions,
): Promise<ExaFindSimilarResponse> {
	const raw = await postExa("/findSimilar", buildFindSimilarBody(req), options);
	return normalizeFindSimilarResponse(raw);
}

/** Executes a minimal `POST /search` to verify API key validity (no page contents requested). */
export async function callExaPing(options: ExaCallOptions): Promise<{ readonly resolvedSearchType?: string }> {
	const raw = await postExa(
		"/search",
		{
			query: "exa",
			numResults: 1,
			type: "fast",
		},
		options,
	);
	const parsed = normalizeSearchResponse(raw);
	return parsed.resolvedSearchType === undefined ? {} : { resolvedSearchType: parsed.resolvedSearchType };
}

/** Sends a bounded JSON POST request to Exa and maps failures into actionable `ExaApiError` instances. */
async function postExa(path: string, body: Record<string, unknown>, options: ExaCallOptions): Promise<unknown> {
	const fetchImpl = options.fetch ?? globalThis.fetch;
	const url = `${options.baseUrl.replace(/\/+$/, "")}${path}`;
	const timeoutSignal = AbortSignal.timeout(options.timeoutMs);
	const signal = options.signal === undefined ? timeoutSignal : AbortSignal.any([options.signal, timeoutSignal]);

	let response: Response;
	try {
		response = await fetchImpl(url, {
			method: "POST",
			// fetch can forward custom authentication headers across origins on a redirect.
			redirect: "manual",
			headers: {
				"content-type": "application/json",
				accept: "application/json",
				"x-api-key": options.apiKey,
			},
			body: JSON.stringify(body),
			signal,
		});
	} catch (error) {
		if (options.signal?.aborted) throw error;
		if (timeoutSignal.aborted) {
			throw new ExaApiError(
				`Exa request timed out after ${options.timeoutMs}ms. You may retry or reduce numResults / maxCharacters.`,
				{ retryable: true },
			);
		}
		const detail = sanitizeText(error instanceof Error ? error.message : String(error), options.apiKey);
		throw new ExaApiError(`Failed to reach Exa API: ${detail}`, { retryable: true });
	}

	if (response.status >= 300 && response.status < 400) {
		await response.body?.cancel().catch(() => undefined);
		throw new ExaApiError("Exa API redirects are not allowed. Configure the final, trusted base URL.", {
			httpStatus: response.status,
			retryable: false,
		});
	}

	const rawText = await readBoundedText(response, options.signal, timeoutSignal, options.timeoutMs);

	if (!response.ok) {
		throw mapHttpError(response.status, rawText, options.apiKey);
	}

	try {
		// Proxies may echo request headers even on HTTP 200. Redact decoded strings before normalization.
		return JSON.parse(rawText, (_key, value: unknown) =>
			typeof value === "string" ? redact(value, options.apiKey) : value,
		);
	} catch {
		throw new ExaApiError(`Exa API returned invalid JSON (HTTP ${response.status}).`, {
			httpStatus: response.status,
			retryable: false,
		});
	}
}

async function readBoundedText(
	response: Response,
	callerSignal: AbortSignal | undefined,
	timeoutSignal: AbortSignal,
	timeoutMs: number,
): Promise<string> {
	const contentLength = response.headers.get("content-length");
	if (contentLength !== null) {
		const declared = Number.parseInt(contentLength, 10);
		if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
			await response.body?.cancel().catch(() => undefined);
			throw new ExaApiError(`Exa API response exceeded the ${MAX_RESPONSE_BYTES} byte safety limit.`, {
				httpStatus: response.status,
				retryable: false,
			});
		}
	}

	if (response.body === null) return "";

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let total = 0;
	let out = "";
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > MAX_RESPONSE_BYTES) {
				await reader.cancel().catch(() => undefined);
				throw new ExaApiError(`Exa API response exceeded the ${MAX_RESPONSE_BYTES} byte safety limit.`, {
					httpStatus: response.status,
					retryable: false,
				});
			}
			out += decoder.decode(value, { stream: true });
		}
		out += decoder.decode();
		return out;
	} catch (error) {
		if (error instanceof ExaApiError) throw error;
		if (callerSignal?.aborted) throw error;
		if (timeoutSignal.aborted) {
			throw new ExaApiError(
				`Exa response timed out after ${timeoutMs}ms while reading body. You may retry or reduce maxCharacters.`,
				{ retryable: true },
			);
		}
		throw new ExaApiError("Connection interrupted while reading Exa API response.", { retryable: true });
	}
}

function mapHttpError(status: number, rawBody: string, apiKey: string): ExaApiError {
	const detail = extractErrorMessage(rawBody, apiKey);
	const suffix = detail ? `: ${detail}` : "";

	if (status === 401 || status === 403) {
		return new ExaApiError(
			`Exa rejected the API key (HTTP ${status}). Do not retry; ask an admin to verify or replace the key in Settings → Exa.`,
			{ httpStatus: status, retryable: false },
		);
	}
	if (status === 402) {
		return new ExaApiError(
			`Exa credits exhausted or payment required (HTTP 402). Do not retry until billing is updated${suffix}.`,
			{ httpStatus: status, retryable: false },
		);
	}
	if (status === 429) {
		return new ExaApiError(
			`Exa rate limit reached (HTTP 429). Retry after a brief pause or reduce concurrency${suffix}.`,
			{ httpStatus: status, retryable: true },
		);
	}
	if (status >= 500) {
		return new ExaApiError(`Exa service error (HTTP ${status}). You may retry shortly${suffix}.`, {
			httpStatus: status,
			retryable: true,
		});
	}
	return new ExaApiError(`Exa rejected the request (HTTP ${status})${suffix}.`, {
		httpStatus: status,
		retryable: false,
	});
}

function extractErrorMessage(rawBody: string, apiKey: string): string {
	const trimmed = rawBody.trim();
	if (trimmed.length === 0) return "";
	let candidate = trimmed;
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (isRecord(parsed)) {
			const msg =
				asString(parsed.error) ??
				asString(parsed.message) ??
				(isRecord(parsed.error) ? asString(parsed.error.message) : undefined);
			if (msg !== undefined && msg.trim().length > 0) candidate = msg.trim();
		}
	} catch {
		// Fall back to sanitized raw text.
	}
	return sanitizeText(candidate, apiKey);
}

function redact(text: string, apiKey: string): string {
	return apiKey.length > 0 ? text.replaceAll(apiKey, "[REDACTED]") : text;
}

function sanitizeText(text: string, apiKey: string): string {
	const cleaned = redact(text, apiKey);
	const singleLine = cleaned.replace(/\s+/g, " ").trim();
	return singleLine.length > MAX_ERROR_SNIPPET ? `${singleLine.slice(0, MAX_ERROR_SNIPPET)}…` : singleLine;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
	if (!isRecord(value)) {
		throw new ExaApiError(message, { retryable: false });
	}
	return value;
}

function asString(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}
