import { BACKGROUND_CONTEXT as ctx, uuidv7, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	openPage,
	owner,
	DESKTOP,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	callAnswer,
} from "@earendil-works/pi-roam/v1/testing";
import { Book } from "../plugin/glossary/contract.ts";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const demo =
	"这里有 **云杉协议**、云杉协议、Spruce-X。\n\n人工词条：栀子。\n\n- 云杉协议\n- [云杉协议](https://example.org)\n- `云杉协议`\n\nMDX 是范例。";
const plugins = [TEST_MODEL_PROVIDER, resolve("plugin")];
const page = await openPage({ plugins, as: owner, viewport: DESKTOP }, ctx);
const b = page.browser;
try {
	const by = page.as;
	const root = (fn) => page.server.host.root(fn, ctx);
	const pi = await root(async (c) => (await c.get(Things, {})).pi({}, c));
	const provider = await testModelProvider(
		page.server,
		{
			workspace: pi,
			by,
			script: [
				demo,
				callAnswer("codemode", {
					code: 'return await tools.edic__glossary__book__add({term:"云杉协议",aliases:["Spruce-X"],definition:"第一版释义 [文档](https://example.org/guide)",translation:"Spruce",ipa:"/spruːs/",pronunciation:"spruce",links:[{label:"参考",url:"https://example.org/"}]})',
				}),
				"已添加。",
			],
		},
		ctx,
	);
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
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "解释一下。", author: by }, c),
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

	await ready();

	const word = '[data-plus-term="云杉协议"]';
	const waitCount = (sel, n) => waitFor(`document.querySelectorAll(${JSON.stringify(sel)}).length===${n}`);
	const click = (sel) => b.evaluate(`document.querySelector(${JSON.stringify(sel)}).click();true`);

	assert.equal(await count(word), 0);
	await b.evaluate("window.old=document.querySelector('[data-transcript-answer]');true");
	await root(async (c) =>
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "加入术语库。", author: by }, c),
	);
	await waitCount(foot, 2);

	assert.equal(await count(word), 3);
	assert.equal(await count("[data-plus-term=spruce-x]"), 1);
	assert.equal(await count("a [data-plus-term],code [data-plus-term]"), 0);
	assert.ok(await b.evaluate("window.old.isConnected"));
	console.log("PASS: live agent add, old answer retained, aliases, link/code excluded");
	async function hover(selector) {
		const s = JSON.stringify(selector);
		await b.evaluate(`document.querySelector(${s}).scrollIntoView({block:"center"});true`);
		await new Promise((done) => setTimeout(done, 180));
		const r = await b.box(selector);
		await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x + r.width / 2, y: r.y + r.height / 2 });
		await waitCount("[data-gloss-tip]", 1);
	}
	await hover(word);
	assert.match(await b.text("[data-gloss-tip]"), /第一版释义/);
	assert.ok(
		await b.evaluate(`(()=>{
 const box=document.querySelector('[data-gloss-tip]'),body=box.querySelector('p');
 const css=getComputedStyle(box),rule=getComputedStyle(body);
 const width=box.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
 return Math.abs(body.clientWidth-width)<1&&rule.textWrapStyle==='auto'
 })()`),
		"definition must wrap naturally across the full content width",
	);
	assert.match(await b.text("[data-gloss-tip]"), /Spruce/);
	await waitCount("[data-gloss-voice]", 1);
	// Exercise the actual button, but never play audio on the host during tests.
	await b.evaluate(
		`window.speechSynthesis.getVoices=()=>[{lang:'en-US',localService:false}];window.speechSynthesis.speak=()=>{window.remote=true};true`,
	);
	await click("[data-gloss-voice]");
	await waitFor("document.querySelector('[data-gloss-tip]').innerText.includes('本机英语语音不可用')");
	assert.equal(await b.evaluate("!!window.remote"), false);
	// Track the speech watchdog through synchronous completion, failure and popup teardown.
	await b.evaluate(`(() => {
		const start = window.setTimeout, clear = window.clearTimeout;
		const timers = new Set();
		window.setTimeout = (fn, delay, ...args) => {
			const id = start(fn, delay, ...args);
			if (delay === 15000) timers.add(id);
			return id;
		};
		window.clearTimeout = id => { timers.delete(id); clear(id); };
		window.restoreTimers = () => { window.setTimeout = start; window.clearTimeout = clear; };
		window.speechSynthesis.getVoices = () => [{lang:'en-US',localService:true}];
		window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
		window.speechSynthesis.speak = u => { window.utter = u; u.onend(); };
		window.voiceReleased = () => !timers.size && !utter.onend && !utter.onerror;
		return true;
	})()`);
	await click("[data-gloss-voice]");
	assert.equal(await b.evaluate("utter.text"), "spruce");
	assert.ok(await b.evaluate("voiceReleased()"));
	await b.evaluate("speechSynthesis.speak = u => { window.utter = u; u.onerror(); }; true");
	await click("[data-gloss-voice]");
	assert.ok(await b.evaluate("voiceReleased()"));
	await b.evaluate("speechSynthesis.speak = u => { window.utter = u; }; true");
	await click("[data-gloss-voice]");
	assert.ok(await b.evaluate("!voiceReleased()"));
	assert.deepEqual(await b.evaluate("Array.from(document.querySelectorAll('[data-gloss-tip] a'),a=>a.href)"), [
		"https://example.org/guide",
		"https://example.org/",
	]);
	await b.click('[data-gloss-action="feedback"]');
	await waitCount("[data-glossary]", 1);
	await waitFor("voiceReleased()");
	await b.evaluate("restoreTimers(); true");

	const write = (name, value) =>
		b.evaluate(`document.querySelector('[data-glossary] [name="${name}"]').value=${JSON.stringify(value)};true`);
	const save = async () => {
		await click("[data-gloss-save]");
		await waitCount("[data-gloss-add]", 1);
	};
	await write("note", "请补充示例");
	await save();
	await waitFor("document.querySelector('[data-glossary]').innerText.includes('1 条反馈')");
	await click('[data-gloss-entry="云杉协议"]');
	await waitFor("document.querySelector('[data-glossary]').innerText.includes('请补充示例')");
	await write("definition", "第二版释义，参见 [示例](https://example.org/demo)。");
	await write("translation", "云杉");
	await write("linkLabel", "参考资料");
	await write("linkUrl", "javascript:void(0)");
	await click("[data-gloss-save]");
	await waitCount("[data-glossary] [role=alert]", 1);
	await write("linkUrl", "https://example.org/reference");
	await save();
	assert.doesNotMatch(await b.text("[data-glossary]"), /1 条反馈/);
	await click("[data-gloss-add]");
	await waitCount('[name="term"]', 1);
	await write("term", "栀子");
	await write("aliases", "Gardenia，栀子花");
	await write("definition", "一种花。");
	await save();
	await waitCount('[data-plus-term="栀子"]', 1);
	console.log("PASS: human correction, feedback, add, instant render");
	await hover(word);
	await waitFor("document.querySelector('[data-gloss-tip]').innerText.includes('第二版释义')");
	await waitCount("[data-gloss-tip] a", 2);
	assert.match(await b.text("[data-gloss-tip]"), /参考资料/);
	assert.ok(
		await b.evaluate(
			"document.querySelector('[data-gloss-tip] [data-gloss-voice]').getAttribute('aria-label').includes('spruce')",
		),
	);
	console.log("PASS: rich agent add, human edits, link checks, pronunciation, reference links");
	// Switch the host typography token while the portal is open. Synthetic family names
	// test the computed CSS stack without requiring any extra plugin or installed fonts.
	const fonts = () => b.evaluate(`(async()=>{
 const tip=document.querySelector('[data-gloss-tip]');
 const trigger=document.querySelector('[data-plus-term="云杉协议"]');
 await document.fonts.ready;
 return [trigger,tip,...tip.querySelectorAll('h2,h3,small,span,p,a')].map(n=>getComputedStyle(n).fontFamily)
 })()`);
	const base = await fonts();
	assert.ok(base.length >= 6 && base.every((name) => name === base[0]), JSON.stringify(base));
	await b.evaluate(
		`window.openTip=document.querySelector('[data-gloss-tip]');document.documentElement.style.setProperty('--semantic-font-family-ui','"Test Latin", "Test CJK", sans-serif');true`,
	);
	const changed = await fonts();
	assert.ok(
		changed.every((name) => name === changed[0] && name.includes("Test Latin") && name.includes("Test CJK")),
		JSON.stringify(changed),
	);
	assert.equal(await b.evaluate("document.querySelector('[data-gloss-tip]')===window.openTip"), true);
	await b.evaluate("document.documentElement.style.removeProperty('--semantic-font-family-ui');true");
	assert.deepEqual(await fonts(), base);
	console.log("PASS: open glossary portal tracks live UI typography without remount");
	await b.reload();
	await ready();
	await waitCount('[data-plus-term="栀子"]', 1);
	await waitCount(word, 3);
	await waitCount('[data-gloss-entry="栀子"]', 1);
	await click('[data-gloss-entry="栀子"]');
	await waitCount("[data-gloss-save]", 1);
	await click("[data-gloss-remove]");
	await click("[data-gloss-remove]");
	await waitCount('[data-plus-term="栀子"]', 0);
	console.log("PASS: persists across reload, remove, immediate unmark");
	const second = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Other",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const next = sessionOf(second.workspace);
	await page.open("/at/w/" + second.workspace);
	await root(async (c) =>
		(await c.get(SessionControl, { session: next })).send(
			{ requestId: uuidv7(), text: "解释一下。", author: by },
			c,
		),
	);
	await ready();
	await waitCount("[data-plus-term=mdx]", 1);
	assert.equal(await count(word), 0);
	await waitCount("[data-coding-add]", 1);
	await b.click("[data-coding-add]");
	await waitCount('[data-coding-add-item="edic.glossary.editor"]', 1);
	await b.click('[data-coding-add-item="edic.glossary.editor"]');
	await waitCount("[data-gloss-add]", 1);
	await b.click("[data-gloss-add]");
	await waitCount('[name="term"]', 1);
	await write("term", "栀子");
	await write("definition", "新会话独立加入。");
	await save();
	await waitCount('[data-plus-term="栀子"]', 1);
	assert.equal(await count(word), 0);
	console.log("PASS: separate session, real + menu, human first add");
	const make = () =>
		root(async (c) =>
			(await c.get(Things, {})).make(
				{
					kind: Book.name,
					workspace: pi,
					name: "上级库",
					input: { first: { term: "云杉协议", definition: "来自上一级", aliases: [] } },
					by: { kind: "person", person: by.person },
				},
				c,
			),
		);
	await make();
	await waitCount(word, 0);
	const third = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Inherited",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	await page.open("/at/w/" + third.workspace);
	await root(async (c) =>
		(await c.get(SessionControl, { session: sessionOf(third.workspace) })).send(
			{ requestId: uuidv7(), text: "解释一下。", author: by },
			c,
		),
	);
	await ready();
	await waitCount(word, 3);
	assert.equal(await count('[data-plus-term="栀子"]'), 0);
	await hover(word);
	await waitFor("document.querySelector('[data-gloss-tip]').innerText.includes('来自上一级')");
	console.log("PASS: higher-level glossary inherited and local overrides isolated");
	assert.deepEqual(b.errors, []);
} finally {
	await page.close(ctx);
}
