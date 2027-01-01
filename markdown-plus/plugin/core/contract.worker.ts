import { collect, type FacetSelf, type TableItem } from "@earendil-works/pi-roam/v1";
import { valid, type ElementSpec } from "./contract.ts";
import { markdownPlugin } from "./plugin.ts";
export type Hint = { name: string; usage: string; doc: string };
export const Hints = markdownPlugin.registry<readonly Hint[], ReadonlyMap<string, TableItem<Hint>>>(
	"element-hints",
	{ version: 1 },
);

// The sample uses the same attribute checks as the renderer. Reject, don't
// truncate, anything that could split a tag or manufacture a second section.
export function usage(spec: ElementSpec): string | undefined {
	const { guide, name, kind } = spec;
	if (!guide || !/^[A-Z][A-Za-z0-9]{1,39}$/.test(name)) return;
	const { when, example } = guide;
	if (!when.trim() || when.length > 128 || /[<>\x00-\x1f]/.test(when)) return;
	if (!valid(spec, example)) return;
	let args = "";
	for (const [k, v] of Object.entries(example)) {
		if (!/^[a-z][a-z0-9-]{0,31}$/.test(k) || /["&]/.test(v)) return;
		args += " " + k + '="' + v + '"';
	}
	const tag = "<" + name + args;
	const sample =
		kind === "block"
			? tag + " />"
			: kind === "inline"
				? tag + ">text</" + name + ">"
				: tag + "> then Markdown then </" + name + ">";
	return sample.length <= 240 ? when + ": " + sample : undefined;
}
export function describeElements(self: FacetSelf, specs: readonly ElementSpec[], doc: string) {
	const entries: Hint[] = [];
	for (const spec of specs) {
		const line = usage(spec);
		if (line) entries.push({ name: spec.name, usage: line, doc });
	}
	collect(self, Hints, entries);
}
