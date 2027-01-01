import { githubTags, parseBlock, type MarkdownBlock } from "@earendil-works/elanor-markdown/core";
import type { BlockEnhancement, Definition } from "./contract.web.ts";
import { valid, type Attributes } from "./contract.ts";
import type { Catalog } from "./schema.ts";
type Bound = { def: Definition; attributes: Attributes };
type Enhanced = { kind: "enhancement"; def: BlockEnhancement; attributes: Attributes };
type Mark =
	| Enhanced
	| { kind: "normal" | "literal" }
	| { kind: "close"; def: Definition }
	| ({ kind: "open" | "block" } & Bound);
export type Node = { block: MarkdownBlock } & (
	| Enhanced
	| { kind: "normal" | "literal" }
	| ({ kind: "element"; children?: Node[] } & Bound)
);
const normal = { kind: "normal" } as const,
	literal = { kind: "literal" } as const;
const maxDepth = 6;
function classify(block: MarkdownBlock, catalog: Catalog, readers: readonly BlockEnhancement[]): Mark {
	const s = block.source.trimEnd();
	if (s.length <= 1024 && !s.includes("\n") && (s.startsWith("![") || s.startsWith("["))) {
		for (const def of readers) {
			try {
				const attributes = def.recognize(s);
				if (attributes && valid(def, attributes)) return { kind: "enhancement", def, attributes };
			} catch {
				continue;
			}
		}
	}
	const head = /^<(\/?)([A-Z][A-Za-z0-9]*)(?=[ \t/>]|$)/.exec(s);
	if (!head || s.includes("\n")) return normal;
	const [, slash, name] = head,
		tag = name.toLowerCase();
	if (tag in githubTags) return normal;
	const def = catalog.get(tag);
	if (def?.kind === "inline") return normal;
	// Unknown standalone components should not disappear if their plugin is missing.
	if (!def || def.name !== name) return /^<\/?[A-Z][A-Za-z0-9]*(?:[ \t][^<>]*)?\/?[>]$/.test(s) ? literal : normal;
	if (s.length > 1024) return literal;
	if (slash) return s === "</" + name + ">" && def.kind === "container" ? { kind: "close", def } : literal;
	const end = def.kind === "block" ? "/>" : ">";
	if (!s.endsWith(end)) return literal;
	const args = s.slice(head[0].length, -end.length).trimEnd();
	const attr = /[ \t]+([a-z][a-z0-9-]*)="[^"<>]*"/y;
	const seen = new Set<string>();
	for (let i = 0; i < args.length; ) {
		attr.lastIndex = i;
		const token = attr.exec(args);
		if (!token || seen.has(token[1]) || !Object.hasOwn(def.schema, token[1])) return literal;
		seen.add(token[1]);
		i = attr.lastIndex;
	}
	const { nodes } = parseBlock(block, { allowedTags: { ...githubTags, [tag]: Object.keys(def.schema) } });
	const p = nodes[0];
	if (nodes.length !== 1 || p?.type !== "paragraph" || p.children.length !== 1) return literal;
	const el = p.children[0];
	if (
		el?.type !== "element" ||
		el.name !== tag ||
		el.children.length ||
		seen.size !== Object.keys(el.attributes).length
	)
		return literal;
	// Elanor namespaces HTML ids. A block's id is data, never a DOM id. Undo exactly
	// one namespace before schema validation, and leave the Markdown tree untouched.
	const attrs = el.attributes;
	const attributes = attrs.id?.startsWith("user-content-")
		? { ...attrs, id: attrs.id.slice("user-content-".length) }
		: attrs;
	if (!valid(def, attributes)) return literal;
	return { kind: def.kind === "container" ? "open" : "block", def, attributes };
}
// Scope the identity cache to a registry snapshot. Reloading a plugin must not
// leave the old functions attached to settled blocks.
export function grouper(catalog: Catalog, readers: readonly BlockEnhancement[] = []) {
	const cache = new WeakMap<MarkdownBlock, Mark>();
	return function group(blocks: readonly MarkdownBlock[], writing = false): Node[] {
		const marks = blocks.map((b) => {
			let m = cache.get(b);
			if (!m) {
				m = classify(b, catalog, readers);
				cache.set(b, m);
			}
			return m;
		});
		const stack: number[] = [],
			pairs = new Map<number, number>();
		marks.forEach((m, i) => {
			if (m.kind === "open") stack.push(i);
			if (m.kind !== "close" || !stack.length) return;
			const from = stack.at(-1)!,
				start = marks[from];
			if (start.kind !== "open" || start.def !== m.def) {
				stack.length = 0;
				return;
			}
			stack.pop();
			if (stack.length < maxDepth) pairs.set(from, i);
		});
		if (writing) for (const i of stack.slice(0, maxDepth)) pairs.set(i, blocks.length);
		function walk(start: number, end: number): Node[] {
			const nodes: Node[] = [];
			for (let i = start; i < end; i++) {
				const block = blocks[i],
					m = marks[i],
					close = pairs.get(i);
				if (m.kind === "open" && close !== undefined) {
					nodes.push({
						kind: "element",
						block,
						def: m.def,
						attributes: m.attributes,
						children: walk(i + 1, close),
					});
					i = close;
				} else if (m.kind === "enhancement") nodes.push({ ...m, block });
				else if (m.kind === "block") nodes.push({ kind: "element", block, def: m.def, attributes: m.attributes });
				else nodes.push({ kind: m.kind === "normal" ? "normal" : "literal", block });
			}
			return nodes;
		}
		return walk(0, blocks.length);
	};
}
