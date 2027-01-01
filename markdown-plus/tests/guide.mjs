import assert from "node:assert/strict";
import { cp, mkdtemp, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer, builtInPlugin } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { usage } from "../plugin/core/contract.worker.ts";

const probe = { name: "Probe", kind: "block", schema: { level: { values: ["ok"] } } };
for (const example of [{ level: "bad" }, { level: "{js}" }, { level: "ok", onclick: "x" }]) {
	assert.equal(usage({ ...probe, guide: { when: "Test", example } }), undefined);
}
const dir = await mkdtemp(join(tmpdir(), "md-guide-"));
const plugin = join(dir, "plugin"),
	worker = join(plugin, "core/worker.ts"),
	off = join(dir, "provider.ts");
function checkChatGuide(section) {
	// The harness can wrap the worker's text in the named system section.
	const guide = section.replace(/^<markdown_plus>\n/, "").replace(/\n<\/markdown_plus>$/, "");
	assert.match(guide, /^Markdown\+ \(MD\+, MD Plus, Markdown Plus\)/);
	assert.match(guide, /render directly in chat; create a separate Markdown Document only if requested/);
	assert.match(guide, /> \[!NOTE\].*TIP, IMPORTANT, WARNING, CAUTION/);
	assert.ok(guide.split("\nDetails if needed")[0].length <= 1400);
	for (const example of ['<File path="chart.json" view="plotly" />', '<Directory', '![Title]', '<Thing', '<LinkCard'])
		assert.ok(guide.includes(example), `Missing hint: ${example}`);
}
let t, h;
async function read() {
	h.respond([fauxAssistantMessage("ok")]);
	assert.equal((await h.ask("Hello", ctx)).status, "done");
	return h.sections().get("markdown_plus");
}
try {
	await cp(resolve("plugin"), plugin, { recursive: true });
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, ctx);
	h = await testHarness(
		t,
		{ plugins: [plugin, builtInPlugin("subagents"), builtInPlugin("docs")], settings: "agent thing" },
		ctx,
	);
	const first = await read();
	checkChatGuide(first);
	assert.doesNotMatch(first, /<Compare|<Panel|edic\.markdown\.examples|container tag/);
	assert.ok(first.includes('<File path="outputs/file.wav" />'));
	assert.ok(first.includes('<Directory path="src" />'));
	assert.doesNotMatch(first, /AudioPlayer|FileTree|<Diff/);
	assert.ok(first.includes('![Title](outputs/image.png "Optional caption")'));
	assert.ok(first.includes("[Title](thing://ID)") && first.includes('<Thing id="ID"'));
	assert.ok(!first.includes("No custom tags"));
	assert.ok(first.includes("<LinkCard url="));
	assert.doesNotMatch(first, /Automatic:|<Term|!\[[^\]]*\]\((thing:|[^)]*\.wav)/);
	assert.match(first, /Details if needed via pi__docs__tools__read: edic\.markdown$/m);
	assert.equal(await read(), first);
	console.log("PASS: new conversation, stable instructions, docs available");
	let child, main;
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: 'return await tools.pi__subagents__tools__spawn({name:"mdchild",task:"Check the guide",tools:[],once:true});',
				}),
			],
			{ stopReason: "toolUse" },
		),
		(input, options) => {
			child = {
				session: options.sessionId,
				guide: input.messages.find((m) => m.role === "system" && m.sections?.markdown_plus)?.sections.markdown_plus,
			};
			return fauxAssistantMessage("checked");
		},
		(_, options) => {
			main = options.sessionId;
			return fauxAssistantMessage("ok");
		},
	]);
	assert.equal((await h.ask("Ask a subagent", ctx)).status, "done");
	assert.ok(child?.session && main && child.session !== main);
	assert.match(h.results()[0].text, /checked/);
	checkChatGuide(child.guide);
	assert.ok(child.guide.includes('<File path="outputs/file.wav" />'));
	assert.doesNotMatch(child.guide, /<Compare|<Panel|edic\.markdown\.examples/);
	assert.doesNotMatch(child.guide, /pi__docs__tools__read/);
	console.log("PASS: zero-tool subagent gets MD+ without a forbidden tool recommendation");
	await rename(worker, off);
	await t.apply(ctx);
	await h.reload(ctx);
	assert.equal(await read(), undefined);
	console.log("PASS: no stale section after removing the Markdown+ worker");
	await rename(off, worker);
	await t.apply(ctx);
	await h.reload(ctx);
	assert.equal(await read(), first);
	await h.restart(ctx);
	assert.equal(await read(), first);
	async function useBook(code) {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage("ok"),
		]);
		await h.ask("Glossary test", ctx);
		const result = h.results().at(-1);
		assert.equal(result.isError, false, result.text);
		return result.text;
	}
	for (const term of ["自定义测试词A", "自定义测试词B"]) {
		const out = await useBook(
			"return await tools.edic__glossary__book__add(" +
				JSON.stringify({ term, definition: "定义不进入系统提示" }) +
				")",
		);
		assert.ok(out.includes(term));
	}
	await h.restart(ctx);
	const search = await useBook('return await tools.edic__glossary__book__search({query:"自定义测试词"})');
	assert.match(search, /自定义测试词A/);
	assert.match(search, /自定义测试词B/);
	assert.equal(await read(), first);
	console.log("PASS: Agent creates then extends book, searches it, no entries added to prompt");
	assert.equal(h.errors.length, 0);
	console.log("PASS: existing conversation picks up the restored Markdown+ worker and survives restart");
} finally {
	try {
		await h?.close(ctx);
	} finally {
		try {
			await t?.close(ctx);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}
}
