type Dict = Record<string, unknown>;
export type Figure = { data: Dict[]; layout?: Dict; config?: Dict };

// plotly.js-cartesian-dist-min 4.4.0, except image. No binary arrays, remote sources or actions.
const types = new Set(
	"bar box contour heatmap histogram histogram2d histogram2dcontour pie scatter scatterternary violin".split(" "),
);
const forbidden = new Set([
	...Object.getOwnPropertyNames(Object.prototype).map((key) => key.toLowerCase()),
	"prototype", "length", "source", "srcset", "bdata", "frames", "transforms", "script", "link",
]);
const emptyOnly = new Set(["images", "updatemenus", "sliders"]);
const maxBytes = 1024 * 1024;
const object = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);

// Keep ordinary labels and Plotly hover templates, not arbitrary markup or CSS resource references.
const tags = /<\/?(?:b|i|u|s|sup|sub|em|strong|extra)>|<br\s*\/?>/gi;
const resource = /<|\\|\/\/|\/\*|@import|url\s*\(|\b(?:https?|ftp|file|blob|mailto|javascript|vbscript)\s*:|\bdata\s*:\s*(?:[\w.+-]+\/|[,;])/i;

function check(root: Dict) {
	let remaining = 100_000;
	function visit(value: unknown, depth: number) {
		if (depth > 32 || --remaining < 0) throw Error("Plotly figure is too complex");
		if (typeof value === "number" && !Number.isFinite(value)) throw Error("Non-finite Plotly number");
		if (typeof value === "string") {
			if (value.length > 16_384 || resource.test(value.replace(tags, ""))) throw Error("Unsupported Plotly text");
		} else if (Array.isArray(value)) {
			for (const item of value) visit(item, depth + 1);
		} else if (object(value)) {
			for (const [key, child] of Object.entries(value)) {
				const name = key.toLowerCase();
				// Plotly can interpret dotted and bracketed keys as paths. Reject rather than expand them.
				if (
					forbidden.has(name) || /^_|[.\[\]<>\\]|(?:href|src|url)$|^on[a-z]/.test(name) ||
					(emptyOnly.has(name) && !(Array.isArray(child) && child.length === 0))
				) throw Error("Unsupported Plotly property");
				// Individual shapes can opt into editing even with config.editable disabled.
				if (
					(name === "editable" && value !== root.config && child !== false) ||
					(name === "dragmode" && typeof child === "string" && child.startsWith("draw"))
				) throw Error("Plotly editing is not supported");
				// A few small numeric parameters can cause very large derived grids or bin arrays.
				if (/^(?:rows|columns|nbins[xy]|ncontours|nticks)$/.test(name)) {
					const max = name === "rows" || name === "columns" ? 16 : 256;
					if (typeof child !== "number" || !Number.isInteger(child) || child < 0 || child > max)
						throw Error("Plotly grid or count exceeds limit");
				}
				if (/^(?:subplots|[xy]axes)$/.test(name) && Array.isArray(child)) {
					if (child.length > 16 || child.some((row) => Array.isArray(row) && row.length > 16))
						throw Error("Plotly grid exceeds limit");
				}
				if (/^[xy]bins$/.test(name) && object(child) && Object.keys(child).length)
					throw Error("Use automatic Plotly bins");
				visit(child, depth + 1);
			}
		}
	}
	visit(root, 0);
}

function trace(value: unknown): value is Dict {
	if (!object(value)) return false;
	const { type = "scatter", z } = value;
	if (typeof type !== "string" || !types.has(type)) return false;
	// Flat x/y/z triples can expand to a matrix quadratic in the input length.
	if ((type === "heatmap" || type === "contour") && z !== undefined) {
		if (!Array.isArray(z)) return false;
		for (const row of z) if (!Array.isArray(row) || row.length * z.length > 100_000) return false;
	}
	return true;
}

/** Validate a file preview, not the full Plotly schema. Never include file contents in diagnostics. */
export function parseFigure(text: string): Figure {
	if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
		throw Error("Plotly figure exceeds 1 MiB");
	let figure: unknown;
	try {
		figure = JSON.parse(text);
	} catch {
		throw Error("Invalid Plotly JSON");
	}
	if (!object(figure) || Object.keys(figure).some((key) => !["data", "layout", "config"].includes(key)))
		throw Error("Expected a Plotly figure");
	const { data, layout, config } = figure;
	if (!Array.isArray(data) || data.length > 100 || !data.every(trace)) throw Error("Unsupported Plotly traces");
	if ((layout !== undefined && !object(layout)) || (config !== undefined && !object(config)))
		throw Error("Expected Plotly layout and config objects");
	check(figure);
	const result: Figure = { data };
	if (layout) result.layout = layout;
	if (typeof config?.scrollZoom === "boolean") result.config = { scrollZoom: config.scrollZoom };
	return result;
}
