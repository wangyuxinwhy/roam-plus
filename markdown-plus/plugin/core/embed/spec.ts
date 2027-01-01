import type { ElementSpec } from "../contract.ts";
import { relative } from "./path.ts";
const common = { path: { max: 512 }, label: { optional: true, max: 160 }, height: { optional: true, max: 4 } };
function size(height?: string) {
	return height === undefined || (/^[1-9]\d{0,3}$/.test(height) && Number(height) <= 4096);
}
export const file = {
	name: "File",
	kind: "block",
	schema: { ...common, lines: { optional: true, max: 15 }, view: { optional: true, values: ["auto", "source", "plotly"] } },
	validate: ({ path, lines, height, view }) =>
		relative(path) &&
		(view !== "plotly" || /\.(json|plotly)$/i.test(path)) &&
		size(height) &&
		(!lines ||
			(/^([1-9]\d{0,6})(-([1-9]\d{0,6}))?$/.test(lines) &&
				Number(lines.split("-")[0]) <= Number(lines.split("-").at(-1)))),
} satisfies ElementSpec;
export const directory = {
	name: "Directory",
	kind: "block",
	schema: { ...common, depth: { optional: true, values: ["1", "2", "3", "4", "5", "6", "7", "8"] } },
	validate: ({ path, height }) => (path === "." || relative(path)) && size(height),
} satisfies ElementSpec;
export function excerpt(text: string, lines?: string) {
	if (!lines) return { text, first: 1 };
	const [first, end = first] = lines.split("-").map(Number);
	const parts = text.split("\n");
	if (first > parts.length || (first === parts.length && parts[first - 1] === "")) return;
	return {
		text: parts
			.slice(first - 1, end)
			.join("\n")
			.replace(/\r$/, ""),
		first,
	};
}
