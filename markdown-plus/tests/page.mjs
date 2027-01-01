import { BACKGROUND_CONTEXT as ctx, uuidv7, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	openPage,
	owner,
	DESKTOP,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const titles = process.env.SLOW ? ["Note"] : ["Note", "Tip", "Important", "Warning", "Caution"];
const quotes = titles.map((title) => `> [!${title.toUpperCase()}]\n> **Body** of this quotation.`);
if (!process.env.SLOW) {
	quotes.push(
		"> Ordinary quotation",
		"> [!UNKNOWN]\n> Unrecognized",
		"> [!WARNING] same line\n> Still ordinary",
		"> [!CAUTION]",
		"> Outer\n> > [!TIP]\n> > Nested",
		"```text\n> [!NOTE]\n> Literal\n```",
	);
}
const demo =
	'用 shadcn 还是 Astryx？\n\n- 保留 **加粗**\n- 行内代码：`MDX`\n\n这里是 <Term ref="mdx">受限语法</Term>。' +
	(process.env.CORE_ONLY ? '\n\n<MissingBlock />\n\n<LinkCard url="https://example.org/" label="Example" />' : "") +
	"\n\n" + quotes.join("\n\n");
const plugins = [TEST_MODEL_PROVIDER];
if (process.env.CORE_ONLY) plugins.push(resolve("plugin/core"));
else if (!process.env.BASELINE) plugins.push(resolve("plugin"));
const page = await openPage({ plugins, as: owner, viewport: DESKTOP }, ctx);
try {
	const b = page.browser,
		server = page.server,
		by = page.as;
	const root = (fn) => server.host.root(fn, ctx);
	const pi = await root(async (c) => (await c.get(Things, {})).pi({}, c));
	const provider = await testModelProvider(server, { workspace: pi, by, script: [demo] }, ctx);
	const { workspace } = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Markdown+",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const session = sessionOf(workspace);
	await page.open("/at/w/" + workspace);
	await root(async (c) =>
		(await c.get(SessionControl, { session })).send(
			{ requestId: uuidv7(), text: "比较一下这两个设计系统。", author: by },
			c,
		),
	);
	const foot = "[data-transcript-answer-foot]";
	async function waitFor(expr) {
		for (let i = 0; i < 100; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((done) => setTimeout(done, 100));
		}
		throw new Error("Timeout: " + expr + " " + JSON.stringify(b.errors).slice(0, 200));
	}
	const count = (sel) => b.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
	const ready = () => waitFor(`!!document.querySelector('${foot}')`);
	const withGlossary = !process.env.BASELINE && !process.env.CORE_ONLY;
	const body = "[data-transcript-answer] [data-transcript-markdown]";
	async function checkCallouts() {
		const cards = await b.evaluate(`Array.from(document.querySelectorAll('${body} [data-md-callout]'), el => ({
			kind: el.dataset.mdCallout, text: el.innerText.trim(),
			border: parseFloat(getComputedStyle(el).borderInlineStartWidth),
			color: getComputedStyle(el.firstElementChild).color,
			note: el.getAttribute('role') === 'note' && !!el.querySelector('svg[aria-hidden="true"]'),
			bold: Array.from(el.querySelectorAll('strong')).some(s => s.textContent === 'Body')
		}))`);
		assert.deepEqual(cards.map((card) => card.kind), process.env.BASELINE ? [] : titles.map((t) => t.toUpperCase()));
		for (const [i, card] of cards.entries()) {
			assert.ok(card.text.startsWith(titles[i]));
			assert.ok(!card.text.includes(`[!${card.kind}]`));
			assert.ok(card.bold && card.note && card.border > 0);
		}
		assert.equal(new Set(cards.map((card) => card.color)).size, cards.length);
		const native = await b.evaluate(`Array.from(document.querySelectorAll('${body} blockquote'), q => q.textContent)`);
		if (process.env.BASELINE) {
			for (const title of titles)
				assert.ok(native.some((q) => q.includes(`[!${title.toUpperCase()}]`) && q.includes("Body")));
		}
		if (!process.env.SLOW) {
			for (const text of ["Ordinary quotation", "[!UNKNOWN]", "[!WARNING] same line", "[!CAUTION]"])
				assert.ok(native.some((q) => q.includes(text) && !q.includes("Body")), text);
			assert.match(await b.evaluate(`document.querySelector('${body} blockquote blockquote').textContent`), /\[!TIP\]/);
			assert.ok(await b.evaluate(`Array.from(document.querySelectorAll('${body} pre')).some(p =>
				p.textContent.includes('> [!NOTE]') && p.textContent.includes('Literal'))`));
		}
	}

	if (withGlossary && process.env.SLOW) {
		await waitFor("!!document.querySelector('[data-plus-term=shadcn]')");
		assert.equal(await count(foot), 0);
		assert.equal(await count("[data-plus-term=mdx]"), 0);
		// The final quote already has a marker and a body but is still being written.
		await waitFor(`Array.from(document.querySelectorAll('[data-transcript-markdown] blockquote')).some(q =>
			q.textContent.includes('[!NOTE]') && q.textContent.includes('Body')) &&
			!document.querySelector('[data-md-callout],${foot}')`);
	}
	await ready();
	await checkCallouts();
	assert.equal(await count(body + " [data-plus-term]"), withGlossary ? 3 : 0);
	assert.equal(await count(body + " li"), 2);
	assert.equal(await count(foot + " button"), 2);
	if (process.env.CORE_ONLY) {
		assert.match(
			await b.evaluate("document.querySelector('[data-transcript-markdown]').innerText"),
			/<MissingBlock/,
		);
		// Smart Links is built in even when the optional Glossary isn't installed.
		assert.equal(await b.evaluate(`document.querySelector('${body} a[href="https://example.org/"]')?.innerText`), "Example");
		console.log("PASS: Markdown+ alone handles LinkCard and retains the unrecognized block");
	}
	if (withGlossary) {
		const r = await b.box("[data-plus-term=shadcn]");
		await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x + r.width / 2, y: r.y + r.height / 2 });
		await waitFor(`document.body.innerText.includes("允许直接编辑")`);
		console.log("PASS: term hover and native list");
		await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
		await new Promise((done) => setTimeout(done, 500));
	}
	await b.reload();
	await ready();
	await checkCallouts();
	console.log("PASS: settled callouts, native quotes and reload");
	assert.equal(await count(body + " [data-plus-term]"), withGlossary ? 3 : 0);
	await b.evaluate(
		"Object.defineProperty(navigator.clipboard,'writeText',{value:async t=>{window.copied=t}});true",
	);
	await b.evaluate(`document.querySelector('${foot} button').click();true`);
	await waitFor("typeof window.copied==='string'");
	assert.equal(await b.evaluate("window.copied"), demo);
	await b.evaluate(`document.querySelectorAll('${foot} button')[1].click();true`);
	await new Promise((done) => setTimeout(done, 350));
	assert.match(await b.evaluate("document.querySelector('[data-composer]').innerText"), /用 shadcn 还是 Astryx/);
	assert.deepEqual(b.errors, []);
	console.log("PASS: native chat, history, verbatim copy, no page errors");
} finally {
	await page.close(ctx);
}
