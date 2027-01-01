import type { InlineNode } from "@earendil-works/elanor-markdown/core";
import type { TextEnhancement } from "./contract.web.ts";
import { valid, type InlineMatch } from "./contract.ts";
// Only one plain text leaf. Prefer earliest then longest; keep registry order on ties.
export function transform(value: string, rules: readonly TextEnhancement[]): InlineNode[] {
	const hits: (InlineMatch & { name: string })[] = [];
	for (const def of rules) {
		if (!def.match) continue;
		let budget = 128;
		try {
			for (const m of def.match(value)) {
				if (--budget < 0 || hits.length >= 256) break;
				if (
					Number.isInteger(m.start) &&
					Number.isInteger(m.end) &&
					m.start >= 0 &&
					m.end <= value.length &&
					m.end > m.start &&
					valid(def, m.attributes)
				)
					hits.push({ ...m, name: def.name.toLowerCase() });
			}
		} catch {
			continue;
		}
	}
	hits.sort((a, b) => a.start - b.start || b.end - a.end);
	const out: InlineNode[] = [];
	let cursor = 0;
	for (const { name, start, end, attributes } of hits) {
		if (start < cursor) continue;
		if (cursor < start) out.push({ type: "text", value: value.slice(cursor, start) });
		out.push({ type: "element", name, attributes, children: [{ type: "text", value: value.slice(start, end) }] });
		cursor = end;
	}
	if (cursor < value.length) out.push({ type: "text", value: value.slice(cursor) });
	return out;
}
