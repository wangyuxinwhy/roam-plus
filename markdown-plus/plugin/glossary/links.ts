// No HTML or nested Markdown. URLs are parsed and checked again on display.
export function urlOf(s: string): string | undefined {
	if (!/^https?:\/\/[^\s\\]+$/i.test(s) || /[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(s)) return;
	try {
		const u = new URL(s);
		if (!u.username && !u.password && (u.protocol === "http:" || u.protocol === "https:")) return u.href;
	} catch {}
}
export type Piece = string | { url: string; label: string };
export function inline(text: string) {
	const out: Piece[] = [];
	let from = 0;
	for (const m of text.matchAll(
		/\[([^\]\n]{1,80})\]\((https?:\/\/[^\s()]+)\)|https?:\/\/[^\s<>"'()[\]，。！？；、：）【】]+/gi,
	)) {
		const raw = m[2] || m[0].replace(/[.,;!?]+$/, "");
		const url = urlOf(raw);
		if (!url) continue;
		out.push(text.slice(from, m.index), { url, label: m[1] || raw });
		from = m.index + (m[2] ? m[0] : raw).length;
	}
	return [...out, text.slice(from)];
}
