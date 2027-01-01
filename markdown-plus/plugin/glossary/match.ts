import type { InlineMatch } from "../core/contract.ts";
import type { State, Entry } from "./contract.ts";
import { key, names } from "./book.ts";
// Literal dictionary entries, not regex input. A Latin word can abut Han
// characters, but not be a substring of a larger identifier.
export function compile(book: State) {
	const entries = new Map<string, Entry>();
	for (const t of book.entries) for (const alias of names(t)) entries.set(key(alias), t);
	const alternatives = [...entries.keys()]
		.sort((a, b) => b.length - a.length)
		.map((s) => {
			const literal = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			return (
				(/^[a-z0-9_]/.test(s) ? "(?<![a-z0-9_])" : "") + literal + (/[a-z0-9_]$/.test(s) ? "(?![a-z0-9_])" : "")
			);
		});
	const pattern = alternatives.length ? new RegExp(alternatives.join("|"), "giu") : undefined;
	function* match(text: string): Iterable<InlineMatch> {
		if (!pattern) return;
		for (const m of text.matchAll(pattern)) {
			const ref = key(m[0]);
			if (entries.has(ref)) yield { start: m.index, end: m.index + m[0].length, attributes: { ref } };
		}
	}
	return { entries, match };
}
