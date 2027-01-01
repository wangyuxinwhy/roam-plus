import assert from "node:assert/strict";
import { MarkdownBlocks } from "@earendil-works/elanor-markdown/core";
import { grouper } from "../plugin/core/blocks.ts";
import { audioReference, player } from "../plugin/core/audio/spec.ts";
const group = grouper(new Map([["audioplayer", player]]), [audioReference]);
function resource(text, writing = false) {
	const { settled, open } = new MarkdownBlocks({}).update(text, { writing });
	return group([...settled, ...open], writing).find((n) => n.kind === "enhancement")?.attributes;
}
assert.deepEqual(resource("![试听](./配音/门%20开了.wav)"), {
	mode: "embed",
	path: "配音/门 开了.wav",
	label: "试听",
});
assert.deepEqual(resource("![](out/a.WAV)"), { mode: "embed", path: "out/a.WAV", label: "a.WAV" });
assert.equal(resource("[打开](out/a.wav)").mode, "link");
for (const s of [
	"a.svg",
	"/foo.wav",
	"../a.wav",
	"C:/a.wav",
	"~/a.wav",
	"d//a.wav",
	"d/../a.wav",
	"d/./a.wav",
	"./../a.wav",
	"file:///a.wav",
	"https://a/a.wav",
	"//a/a.wav",
	"javascript:foo.wav",
	"data:audio/wav,foo.wav",
	"%2e%2e/a.wav",
	"a%2fb.wav",
	"%252e%252e/a.wav",
	"%23a.wav",
	"f%00.wav",
	"a%5cb.wav",
	"%7bx%7d.wav",
	"%ff.wav",
	"a?redirect=b.wav",
	"a#b.wav",
	"a%3Ab.wav",
])
	assert.equal(resource("![测试](" + s + ")"), undefined, s);
const tag = "![t](out/file.wav)";
for (const x of [
	"文字" + tag,
	tag + " 文字",
	tag + "\nnext",
	"[" + tag + "](other.wav)",
	"\x60" + tag + "\x60",
	"\x60\x60\x60\n" + tag + "\n\x60\x60\x60",
	"- " + tag,
	"> " + tag,
	'<SoundClip path="out/test.wav" label="test" mode="embed" />',
])
	assert.equal(resource(x), undefined, x);
for (let i = 0; i < tag.length; i++) assert.equal(resource(tag.slice(0, i), true), undefined);
console.log("PASS: syntax, exclusions, traversal, encoded paths, incremental input");
