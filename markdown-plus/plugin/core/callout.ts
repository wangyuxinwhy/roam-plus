import { parseBlock, type MarkdownBlock } from "@earendil-works/elanor-markdown/core";

export type CalloutKind = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";

// Only the first line of a top-level quote can opt in. Keep lazy continuations,
// empty quotes and references such as `[!NOTE]: url` under the native renderer.
export function callout(block: MarkdownBlock) {
	const marker = /^ {0,3}>[ \t]?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*\n/i.exec(block.source);
	if (!marker || block.parts || block.held) return;
	const quoted = block.source.slice(marker[0].length).trimEnd();
	if (!quoted || /^(?! {0,3}>)/m.test(quoted)) return;
	const source = quoted.replace(/^ {0,3}>[ \t]?/gm, "");
	if (!source.trim()) return;
	const { start, taskOffset, definitions } = block;
	const first = parseBlock({ source: marker[0], start, taskOffset, definitions }).nodes[0];
	const title = first?.type === "blockquote" && first.children[0];
	if (!title || title.type !== "paragraph" || title.children[0]?.type !== "text") return;
	// A new block, not a mutation of the stream's cached source or its parsing metadata.
	return { kind: marker[1].toUpperCase() as CalloutKind, body: { source, start, taskOffset, definitions } };
}
