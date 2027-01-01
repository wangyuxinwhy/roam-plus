import assert from "node:assert/strict";
import { MarkdownBlocks } from "@earendil-works/elanor-markdown/core";
import { grouper } from "../plugin/core/blocks.ts";
import { picture } from "../plugin/core/image/spec.ts";
import { audioReference } from "../plugin/core/audio/spec.ts";
const group = grouper(new Map(), [picture, audioReference]);
function read(text) {
	const { settled, open } = new MarkdownBlocks({}).update(text);
	return group([...settled, ...open]).find((n) => n.kind === "enhancement");
}
assert.deepEqual(read('![初稿](out/未%20命名.PNG "首页")').attributes, {
	path: "out/未 命名.PNG",
	label: "初稿",
	caption: "首页",
	mode: "embed",
});
assert.equal(read("[原件](out/a.JPEG)").attributes.mode, "link");
assert.equal(read("![](out/a.webp)").attributes.label, "a.webp");
assert.equal(read("![声音](out/a.wav)").def.name, "AudioFile");
for (const ext of ["png", "jpeg", "JPG", "GIF", "WebP", "AVIF", "bmp", "ico"])
	assert.equal(read("![](out/d." + ext + ")").def.name, "WorkspacePicture");
for (const path of [
	"https://a/p.png",
	"//a/p.png",
	"file:///a.png",
	"data:text/html,x.png",
	"../x.png",
	"%2e%2e/x.png",
	"/x.png",
	"x.svg",
	"x.png#foo",
	"x.png?x=1",
	"x.html",
	"x.svgz",
	"a/%2fetc.png",
])
	assert.equal(read("![x](" + path + ")"), undefined, path);
for (const text of [
	"here ![x](a.png)",
	"![x](a.png) end",
	"[![image](a.png)](a.png)",
	"- ![x](a.png)",
	"> ![x](a.png)",
	"![x](a.png",
	"\x60![x](a.png)\x60",
	'<img src="a.png">',
])
	assert.equal(read(text), undefined, text);
console.log("PASS: picture + audio dispatch, titles, links, raw Markdown, unsafe and external exclusions");
