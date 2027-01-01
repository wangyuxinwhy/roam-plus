import assert from "node:assert/strict";
import { MarkdownBlocks } from "@earendil-works/elanor-markdown/core";
import { grouper } from "../plugin/core/blocks.ts";
import { spec, thingReference } from "../plugin/core/thing/spec.ts";
import { picture } from "../plugin/core/image/spec.ts";
import { player, audioReference } from "../plugin/core/audio/spec.ts";
import { card } from "../plugin/core/links/spec.ts";
import { file, directory, excerpt } from "../plugin/core/embed/spec.ts";
const tags = new Map([
	["file", file],
	["directory", directory],
	["thing", spec],
	["audioplayer", player],
	["linkcard", card],
]);
const readers = [picture, audioReference, thingReference];
const group = grouper(tags, readers);
const active = (node) => node.kind === "element" || node.kind === "enhancement";
function read(text, withGroup = group) {
	const { settled, open } = new MarkdownBlocks({}).update(text);
	return withGroup([...settled, ...open]);
}
// A historical Thing view remains its own reference, never a File selector.
const tag = '<Thing id="chart-1" height="480" view="local.plotly.chart" />';
assert.equal(read('<File path="report.JSON" view="plotly" />')[0].def, file);
assert.equal(read('<File path="report.plotly" view="plotly" />')[0].def, file);
assert.equal(read('<File path="app.ts" lines="1-8" />')[0].def, file);
assert.equal(read('<Directory path="src" />')[0].def, directory);
assert.equal(read('<Directory path="." />')[0].def, directory);
assert.deepEqual(excerpt("one\ntwo\nthree", "2-3"), { text: "two\nthree", first: 2 });
assert.equal(excerpt("one\n", "2"), undefined);
for (const source of [
	'<File path="../secret" />',
	'<File path="../report.json" view="plotly" />',
	'<File path="report.png" view="plotly" />',
	'<File path="report.json" view="local.plotly.chart" />',
	'<File path="report.json" view="plotly" script="true" />',
	'<Directory path="/" />',
	'<File path="app.ts" lines="8-2" />',
	'<File path="app" lines="0" />',
	'<Directory path="src" depth="0" />',
	'<File path="https://example.org/x" />',
	'<File path="a" trust="true" />',
])
	assert.equal(active(read(source)[0]), false);
const a = read("![销售趋势](thing://chart-1)")[0];
const c = read(tag)[0];
assert.equal(a.kind, "enhancement");
assert.equal(a.def, thingReference);
assert.equal(c.kind, "element");
assert.equal(c.def, spec);
assert.deepEqual(a.attributes, { mode: "embed", id: "chart-1", label: "销售趋势" });
assert.deepEqual({ ...c.attributes }, { id: "chart-1", height: "480", view: "local.plotly.chart" });
assert.equal(read("[打开](thing://chart-1)")[0].attributes.mode, "link");
assert.equal(read("![](thing://chart-1)")[0].attributes.id, "chart-1");
assert.equal(read('<Thing id="user-content-chart-1" />')[0].attributes.id, "user-content-chart-1");
assert.equal(read(tag, grouper(new Map(), readers))[0].kind, "literal");
assert.equal(read("![chart](thing://chart-1)", grouper(tags))[0].kind, "normal");
assert.equal(read('<AudioPlayer path="outputs/audio.wav" />')[0].def, player);
assert.equal(read('<LinkCard url="https://github.com/a/b" />')[0].def, card);
assert.equal(read("![Listen](out/audio.wav)")[0].def, audioReference);
assert.equal(read("[Listen](out/audio.wav)")[0].attributes.mode, "link");
assert.equal(read(tag, grouper(new Map()))[0].kind, "literal");
for (const text of [
	'<AudioFile path="outputs/audio.wav" mode="embed" />',
	'<AudioPlayer path="../bad.wav" />',
	'<AudioPlayer path="https://evil.invalid/bad.wav" />',
	'<AudioPlayer path="out/a.png" />',
	'<AudioPlayer path="out/a.wav" mode="link" />',
	'<LinkCard url="javascript:alert(0)" />',
	'<LinkCard url="https://good@evil.invalid/path" />',
	'<LinkCard url="http://github.com/path" />',
	'<LinkCard url="file:///private" />',
	'<WorkspacePicture path="ok.png" label="img" mode="embed" />',
	'<SoundClip path="ok.wav" label="clip" mode="embed" />',
	'<Thing id="a" id="b" />',
	'<Thing id="a" onclick="bad" />',
	'<Thing id="a" view="bad/route" />',
	'<Thing id="a" height="0" />',
	'<Thing id="a" height="400px" />',
	'<Thing id="a" height="5000" />',
	'<Thing id="a" workspace="elsewhere" />',
	'<Thing id="../a" />',
	"<Thing id={a} />",
	"<Thing />",
	'<Thing id="a"',
	"```md\n" + tag + "\n```",
	"    " + tag,
	"`" + tag + "`",
	"prefix ![abc](thing://id)",
	"> ![abc](thing://id)",
	"[x](thing://)",
	"![a](thing://id?view=x)",
	"![abc](thing://other/id)",
	"![abc](thing://%2e)",
	"![x](thing://id) trailing",
])
	assert.ok(!read(text).some(active), text);
const stream = new MarkdownBlocks({});
const sample = `![chart](thing://chart-1)\n\n${tag}`;
for (let i = 1; i <= sample.length; i++) {
	const { settled, open } = stream.update(sample.slice(0, i), { writing: true });
	const nodes = group([...settled, ...open], true);
	if (i < sample.length) assert.ok(nodes.every((node) => !node.attributes?.view));
	else assert.equal(nodes.filter(active).length, 2);
}
console.log(
	"PASS: independent element and enhancement catalogs; legacy readers, tag id, raw Markdown and invalid inputs",
);
