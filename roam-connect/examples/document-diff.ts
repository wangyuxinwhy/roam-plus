// One replacement range between snapshots, in Unicode code points.
export function diff(before: string, after: string) {
	const a = Array.from(before),
		b = Array.from(after);
	let start = 0,
		endA = a.length,
		endB = b.length;
	while (start < endA && start < endB && a[start] === b[start]) start++;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const show = (s: string[], end: number) =>
		JSON.stringify(s.slice(start, Math.min(end, start + 600)).join("")) + (end - start > 600 ? " …" : "");
	return `@${start + 1} (${a.length} → ${b.length} chars)\n- ${show(a, endA)}\n+ ${show(b, endB)}`;
}
