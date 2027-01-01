// Only for an SVG the host's Diagram already rendered and checked. No SVG file
// input, source parsing, HTML insertion or second diagram engine.
const tags = new Set(
	"svg g defs symbol use title desc a path rect circle ellipse line polyline polygon text tspan textPath marker clipPath mask pattern linearGradient radialGradient stop".split(
		" ",
	),
);
export function drawing(svg: SVGSVGElement) {
	const { width, height } = svg.viewBox.baseVal;
	if (!width || !height || !Number.isFinite(width * height)) throw new Error("No drawing");
	const copy = svg.cloneNode(true) as SVGSVGElement;
	// A standalone download is a document. Keep geometry and internal references
	// only; links in the original figure still belong to Pi's Markdown renderer.
	for (const node of [copy, ...copy.querySelectorAll("*")]) {
		if (node.namespaceURI !== "http://www.w3.org/2000/svg" || !tags.has(node.localName))
			throw new Error("Unexpected SVG element");
		for (const attr of Array.from(node.attributes)) {
			const key = attr.localName.toLowerCase();
			if (key === "href" && (node.localName === "a" || !attr.value.startsWith("#"))) {
				node.removeAttributeNode(attr);
				continue;
			}
			if (["ping", "target", "download"].includes(key)) {
				node.removeAttributeNode(attr);
				continue;
			}
			if (key.startsWith("on") || ["base", "src", "srcset", "data", "action", "formaction"].includes(key))
				throw new Error("Unexpected SVG attribute");
			if (
				key === "style" ||
				[
					"fill",
					"stroke",
					"clip-path",
					"mask",
					"marker-start",
					"marker-end",
					"marker-mid",
					"filter",
					"cursor",
				].includes(key)
			) {
				const value = attr.value.replace(/url\(\s*["']?#[\w.:-]+["']?\s*\)/gi, "");
				if (/\\|\/\*|(?:url|image-set|image|src|expression)\s*\(/i.test(value)) throw new Error("Unexpected SVG style");
			}
		}
	}
	// The page supplies Pele's theme via inherited CSS custom properties. Take
	// only the referenced theme tokens, never the whole page stylesheet.
	const style = getComputedStyle(svg);
	const xml = new XMLSerializer();
	const tokens = new Set(["--pele-bg"]);
	for (const [, key] of xml.serializeToString(copy).matchAll(/var\((--pele-[\w-]+)/g)) tokens.add(key);
	for (const key of tokens) {
		const value = style.getPropertyValue(key).trim();
		if (value && !/[;{}\\]|url\s*\(/i.test(value)) copy.style.setProperty(key, value);
	}
	copy.style.removeProperty("max-width");
	copy.style.removeProperty("height");
	copy.setAttribute("width", String(width));
	copy.setAttribute("height", String(height));
	const backdrop = document.createElementNS("http://www.w3.org/2000/svg", "rect");
	backdrop.setAttribute("width", "100%");
	backdrop.setAttribute("height", "100%");
	backdrop.setAttribute("x", String(svg.viewBox.baseVal.x));
	backdrop.setAttribute("y", String(svg.viewBox.baseVal.y));
	backdrop.setAttribute("fill", "var(--pele-bg,white)");
	copy.prepend(backdrop);
	const blob = new Blob([xml.serializeToString(copy)], { type: "image/svg+xml;charset=utf-8" });
	return { blob, width, height };
}
export async function png({ blob, width, height }: ReturnType<typeof drawing>) {
	// Cap the raster allocation. SVG remains vector at any size.
	const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(16_000_000 / (width * height)));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.floor(width * scale));
	canvas.height = Math.max(1, Math.floor(height * scale));
	const image = new Image();
	const src = URL.createObjectURL(blob);
	try {
		image.src = src;
		await image.decode();
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas unavailable");
		ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
		return await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("PNG unavailable"))), "image/png"),
		);
	} finally {
		URL.revokeObjectURL(src);
		canvas.width = canvas.height = 0;
	}
}
