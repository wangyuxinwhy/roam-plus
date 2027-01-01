import assert from "node:assert/strict";
import { githubTags, MarkdownBlocks, parseBlock } from "@earendil-works/elanor-markdown/core";
import { callout } from "../plugin/core/callout.ts";
import { grouper } from "../plugin/core/blocks.ts";
import { transform } from "../plugin/core/inline.ts";

import { termSpec } from "../plugin/glossary/spec.ts";
import { initial } from "../plugin/glossary/book.ts";
import { compile } from "../plugin/glossary/match.ts";
const rules = {
	Probe: { name: "Probe", kind: "block", schema: { level: { values: ["ok"] } } },
	GroupBox: { name: "GroupBox", kind: "container", schema: { title: { optional: true, max: 96 } } },
	Term: { ...termSpec, kind: "text", match: compile(initial).match },
};
import { permitted } from "../plugin/core/schema.ts";
const catalog = new Map([rules.Probe, rules.GroupBox, termSpec].map((d) => [d.name.toLowerCase(), d]));
const group = grouper(catalog),
	terms = (value) => transform(value, [rules.Term]);

const options = { allowedTags: { ...githubTags, term: ["ref"] } };
const read = (text, blocks = new MarkdownBlocks(options), writing = false) => {
	const { settled, open } = blocks.update(text, { writing });
	return group([...settled, ...open], writing);
};
const sample = '<Probe level="ok" />';
const nested = ['<GroupBox title="A">', "- **A**", "<GroupBox>", sample, "</GroupBox>", "</GroupBox>", "end"].join(
	"\n\n",
);
const kinds = (nodes) =>
	nodes.map((n) => (n.children ? kinds(n.children) : (n.def?.name.toLowerCase() ?? n.kind)));
assert.deepEqual(kinds(read(nested)), [["normal", ["probe"]], "normal"]);
for (const text of [
	"```mdx\n" + sample + "\n```",
	"    " + sample,
	"`" + sample + "`",
	"> " + sample,
	"- " + sample,
	"\\" + sample,
	"a " + sample,
	"<details>\n\n" + sample + "\n\n</details>",
	"<Probe level={1} />",
	'<Probe level="ok" onclick="x" />',
	'<Probe level="ok" level="ok" />',
	'<Probe level="ok" /> extra',
])
	assert.ok(!kinds(read(text)).flat(Infinity).includes("probe"), text);
assert.deepEqual(kinds(read("<GroupBox>\n\n" + sample)), ["literal", "probe"]);
assert.deepEqual(kinds(read("<GroupBox>\n\n" + sample, undefined, true)), [["probe"]]);
assert.deepEqual(kinds(read("</GroupBox>")), ["literal"]);
const stream = new MarkdownBlocks(options);
for (let i = 0; i <= nested.length; i++) {
	const prefix = nested.slice(0, i);
	assert.deepEqual(kinds(read(prefix, stream, true)), kinds(read(prefix, undefined, true)));
}
assert.deepEqual(kinds(read(nested, stream)), kinds(read(nested)));
assert.deepEqual(
	terms("用 Astryx 或 shadcn，非 MDXify。").map((t) => (t.type === "text" ? t.value : t.attributes.ref)),
	["用 ", "astryx", " 或 ", "shadcn", "，非 MDXify。"],
);
const extra = { name: "Flag", kind: "block", schema: { color: { values: ["red", "blue"] } } };
const make = (s) => new MarkdownBlocks(options).update(s).open;
const dynamic = grouper(new Map([["flag", extra]]));
const flag = make('<Flag color="red" />');
assert.equal(group(flag)[0].kind, "literal");
assert.equal(dynamic(flag)[0].def, extra);
for (const color of ["purple", "{x}", "&#123;y&#125;"])
	assert.equal(dynamic(make('<Flag color="' + color + '" />'))[0].kind, "literal");
assert.equal(permitted({ ...extra, name: "Script" }), false);
assert.equal(permitted({ ...extra, fromBlock: () => ({}) }), false);
assert.equal(permitted({ ...extra, recognize: () => ({}) }), false);
assert.equal(permitted(rules.Term), false);
assert.equal(permitted(termSpec), true);
assert.equal(permitted({ ...extra, schema: { onload: {} } }), false);
assert.equal(terms("mdx")[0].name, "term");
assert.equal(
	transform("mdx", [
		{
			...rules.Term,
			match: () => {
				throw Error("demo");
			},
		},
	])[0].value,
	"mdx",
);
console.log("PASS: novel element, fallback without provider, schema, matcher isolation");
console.log("PASS: standalone, nested, exclusions, restricted attributes, malformed & incremental input");

// A callout is a presentation of a quote, never a new element or a second MD+ pass.
const quote = (text) => read(text).find(({ block }) => block.source.includes(">"))?.block;
for (const text of [
	"> [!NOTE] ordinary text\n> word", "> [!NOTE]\n>\n>   ", "> [!NOTE]\nnot quoted", "> [!NOTE]\n> body\nlazy",
	"> [!INFO]\n> word", "> [!TIP]+\n> word", "> > [!NOTE]\n> > word", "- > [!NOTE]\n  > word",
	"    > [!CAUTION]\n    > word", "> \\[!NOTE]\n> word", "> [!NOTE]\n> word\n\n[!NOTE]: https://example.org",
]) assert.equal(callout(quote(text)), undefined, text);
const original = quote("  > [!tip]  \r\n  > **Try this**\r\n  >\r\n  > - [guide][ref]\r\n  > - `step`\r\n\r\n[ref]: https://example.org");
const tip = callout(original);
assert.equal(tip.kind, "TIP");
assert.equal(tip.body.definitions, original.definitions);
assert.match(original.source, /\[!tip\]/);
const [para, list] = parseBlock(tip.body).nodes;
assert.equal(para.children[0].type, "strong");
assert.equal(list.children[0].children[0].children[0].type, "link");
assert.equal(list.children[1].children[0].children[0].type, "inlineCode");
console.log("PASS: callout recognition, literal fallback and document-wide references");
