// Agent tools behind Code Mode for Exa (`search`, `contents`, `find_similar`).
// None of these tools set `replay: "safe"` because Exa API requests consume paid credits
// and must not be automatically replayed on worker crash/restart.

import type { Context, WithTicks } from "@earendil-works/pi-roam/v1";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	type ExaConnectionKind,
	ExaContentsRequest,
	ExaContentsResponse,
	ExaFindSimilarRequest,
	ExaFindSimilarResponse,
	ExaSearchRequest,
	ExaSearchResponse,
} from "./contract.ts";
import { EXA_CONTENTS, EXA_FIND_SIMILAR, EXA_SEARCH } from "./tool-names.ts";

/** Reference to the active ExaConnection granted with `use`. */
export type ExaUseConnection = WithTicks<(typeof ExaConnectionKind)["contract"], ["use"]>;

/** Resolves the nearest live `ExaConnection` granted with `use`, or throws an actionable error. */
export type ResolveExaConnection = (context: Context) => Promise<ExaUseConnection>;

/** One-line summary shown in the `codemode` section of every prompt. */
export const EXA_DESCRIPTION =
	"Exa web search, batch page content extraction, and similarity search: structured JSON for Code Mode filtering and grep.";

/**
 * Namespace instructions shown on demand by `api("edic__exa__tools")`.
 * Must stay under Code Mode's 400-character limit (past which Code Mode drops instructions).
 */
export const EXA_INSTRUCTIONS =
	"Read one tool signature at a time with api(). Two-step workflow: rank URLs with search or find_similar, " +
	"then batch selected URLs with contents (skip search for known URLs). In JS, filter hits and grep/slice text " +
	"before returning or storing. Keep only short excerpts with URLs, not whole batches: store() has a per-value " +
	"limit of 262144 JSON characters.";

/** Returns the three Exa Code Mode tools (`search`, `contents`, `find_similar`). */
export function exaTools(resolveConnection: ResolveExaConnection): readonly CodeModeTool[] {
	return [searchTool(resolveConnection), contentsTool(resolveConnection), findSimilarTool(resolveConnection)];
}

function searchTool(resolveConnection: ResolveExaConnection): CodeModeTool {
	return defineTool({
		name: EXA_SEARCH,
		description:
			"Search the web with Exa and return structured JSON results (`results`, `statuses`, `notices`, `warnings`). " +
			"Returns concise `highlights` by default to keep context small; filter by `type`, `category`, domains, " +
			"published dates, or required phrases, then call `contents` on selected URLs for deep reading.",
		parameters: ExaSearchRequest,
		structuredOutputSchema: ExaSearchResponse,
		execute: async (args, _api, context) => {
			const conn = await resolveConnection(context);
			return answered(await conn.search(args, context));
		},
	});
}

function contentsTool(resolveConnection: ResolveExaConnection): CodeModeTool {
	return defineTool({
		name: EXA_CONTENTS,
		description:
			"Batch-fetch full page text, query-focused highlights, summaries, subpages, or outbound links for up to 20 URLs. " +
			"Ideal inside Code Mode scripts: pull full text into the sandbox, run JS regex/grep/section slicing, and return " +
			"only the extracted passages and URLs. Check `statuses` for per-URL fetch outcomes.",
		parameters: ExaContentsRequest,
		structuredOutputSchema: ExaContentsResponse,
		execute: async (args, _api, context) => {
			const conn = await resolveConnection(context);
			return answered(await conn.contents(args, context));
		},
	});
}

function findSimilarTool(resolveConnection: ResolveExaConnection): CodeModeTool {
	return defineTool({
		name: EXA_FIND_SIMILAR,
		description:
			"Find pages semantically similar to a reference URL and return structured JSON results (`results`, `statuses`). " +
			"Excludes the source domain and returns concise `highlights` by default; supports domain and date filters.",
		parameters: ExaFindSimilarRequest,
		structuredOutputSchema: ExaFindSimilarResponse,
		execute: async (args, _api, context) => {
			const conn = await resolveConnection(context);
			return answered(await conn.findSimilar(args, context));
		},
	});
}
