import { githubTags } from "@earendil-works/elanor-markdown/core";
import type { Definition } from "./contract.web.ts";
export type Catalog = ReadonlyMap<string, Definition>;
export function permitted(def: Definition) {
	// A pre-v2 JS contributor must not accidentally expose its reader as a tag.
	if ("fromBlock" in def || "recognize" in def || "match" in def || "live" in def) return false;
	const tag = def.name.toLowerCase();
	return (
		/^[A-Z][a-zA-Z0-9]{1,39}$/.test(def.name) &&
		!(tag in githubTags) &&
		!/^(script|style|svg|iframe|object|embed|input|textarea|button|form|video|audio|head|meta|canvas|body|html|template|title|link|base|math)$/.test(
			tag,
		) &&
		Object.keys(def.schema).length <= 12 &&
		Object.keys(def.schema).every(
			(key) =>
				/^[a-z][a-z0-9-]{0,31}$/.test(key) && !/^(?:on|style$|key$|prototype$|constructor$|src$|href$)/.test(key),
		)
	);
}
