import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseFigure } from "../plugin/core/embed/figure.ts";

// Pin the audited distribution as a set. Review all three on upstream changes.
for (const [file, sha256] of Object.entries({
	"plotly-cartesian.min.js": "cd05fbfe728f6c0c29ecc8a3503b9392986bcf1d9006c0e26e3d9fd110654165",
	"plotly-LICENSE": "8c45d9eaf50c2f72dd9c7ab9ef440788ba58a3538484b5c51c1f17d5128752e7",
	"plotly-THIRD-PARTY.txt": "718ac913ce5312425666f8b450875b04fb4d60dfc499904f398b13aff6d492e9",
})) {
	const path = new URL(`../plugin/core/embed/vendor/${file}`, import.meta.url);
	assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), sha256, file);
}
console.log("PASS: audited Plotly Cartesian bundle and both license files");

const data = [
	{ x: [1, 2], y: [3, null], hovertemplate: "x=%{x}<br>y=%{y}<extra></extra>" },
	{ type: "bar", x: ["A", "B"], y: [9, 4], marker: { color: "#347abc" } },
	{ type: "pie", labels: ["A", "B"], values: [3, 7] },
	{ type: "heatmap", z: [[1, 2], [3, 4]] },
];
const layout = {
	title: { text: "<b>比较</b>" }, xaxis: { title: { text: "Time" } }, yaxis2: { overlaying: "y" },
	template: { data: { scatter3d: [{ type: "scatter3d" }] }, layout: { images: [], sliders: [], updatemenus: [] } },
};
const config = { scrollZoom: true, editable: true, edits: { titleText: true }, displayModeBar: true };
assert.deepEqual(parseFigure(JSON.stringify({ data, layout, config })), { data, layout, config: { scrollZoom: true } });
assert.deepEqual(parseFigure('{"data":[],"config":{"scrollZoom":"true"}}'), { data: [] });

function rejects(input) {
	assert.throws(() => parseFigure(typeof input === "string" ? input : JSON.stringify(input)), (error) => {
		assert.doesNotMatch(error.message, /PRIVATE/);
		return true;
	});
}
for (const input of [
	'PRIVATE invalid', 'null', {}, { data: {} }, { data: [null] }, { data, layout: [] }, { data, config: null },
	{ data, frames: [] }, { data: [{ type: "image" }] }, { data: [{ type: ["scatter"] }] },
	'{"data":[{"y":[1e999]}]}', '{"data":[{"__proto__":{"PRIVATE":1}}]}',
	{ data: [{ x: { dtype: "i1", bdata: "AQID" } }] }, { data: [{ xsrc: "PRIVATE" }] },
	{ data, layout: { template: { layout: { images: [{ source: "PRIVATE" }] } } } },
	{ data, layout: { updatemenus: [{ buttons: [{ method: "relayout" }] }] } },
	{ data, layout: { shapes: [{ type: "line", editable: true }] } }, { data, layout: { dragmode: "drawrect" } },
	{ data: [{ transforms: [] }] }, { data, layout: { "xaxis.constructor.prototype.PRIVATE": 1 } },
	{ data, layout: { "images[0].source": "PRIVATE" } }, { data: [{ meta: { onload: "PRIVATE" } }] },
	{ data: Array(101).fill({}) }, { data: [{ y: Array(100_000).fill(0) }] },
	{ data, layout: { grid: { rows: 1e9 } } }, { data: [{ type: "histogram2d", xbins: { size: 1e-15 } }] },
	{ data, layout: { grid: { subplots: [Array(17).fill("xy")] } } },
	{ data: [{ type: "heatmap", z: Array(500).fill(1) }] }, { data: [{ name: "X".repeat(16_385) }] },
	{ data, layout: { meta: Array.from({ length: 40 }).reduce((v) => [v], 0) } },
]) rejects(input);
for (const text of [
	'<a href="PRIVATE">open</a>', "<SCRIPT>PRIVATE</SCRIPT>", '<span style="color:red">PRIVATE</span>',
	"url(PRIVATE)", "u\\72l(PRIVATE)", "https://PRIVATE", "javascript:PRIVATE", "data:image/png;base64,PRIVATE",
]) rejects({ data: [{ customdata: [[text]] }] });

const bytes = 1024 * 1024;
const json = '{"data":[{"name":"图"}]}';
const exact = json + " ".repeat(bytes - Buffer.byteLength(json));
assert.equal(parseFigure(exact).data[0].name, "图");
rejects(exact + " ");
console.log("PASS: bounded, read-only Plotly figure parsing");
