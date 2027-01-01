import { parse } from "@earendil-works/elanor-markdown/core";
export function relative(path: string) {
	return (
		path.length > 0 &&
		path.length <= 512 &&
		!/^[~/]|[:\\?#%<>{}\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(path) &&
		path.split("/").every((p) => p && p.trim() === p && p !== ".." && p !== ".")
	);
}
export function resource(source: string, withCaption = false) {
	if (
		source.length > 1024 ||
		source.includes("\n") ||
		!/^!?\[[^\[\]<>]*\]\(/.test(source) ||
		!source.endsWith(")")
	)
		return;
	const embed = source.startsWith("!");
	// An image parser intentionally discards local destinations. Parse its link part,
	// never grant a new URL scheme to native image elements.
	const nodes = parse(embed ? source.slice(1) : source);
	const p = nodes[0];
	if (nodes.length !== 1 || p?.type !== "paragraph" || p.children.length !== 1) return;
	const a = p.children[0];
	if (a.type !== "link" || a.target.kind !== "local" || a.children.some((n) => n.type !== "text")) return;
	const label = a.children
		.map((x) => (x.type === "text" ? x.value : ""))
		.join("")
		.trim();
	const raw = a.target.raw;
	if (/%(2f|5c|00)/i.test(raw)) return;
	let path;
	try {
		path = decodeURIComponent(raw).replace(/^\.\//, "");
	} catch {
		return;
	}
	if (!relative(path)) return;
	const attrs: Record<string, string> = {
		path,
		label: label || path.split("/").at(-1)!,
		mode: embed ? "embed" : "link",
	};
	if (withCaption && embed && a.title?.trim()) attrs.caption = a.title.trim();
	return attrs;
}
