import assert from "node:assert/strict";
import { resolve } from "node:path";
import { BACKGROUND_CONTEXT as ctx, sessionOf, uuidv7, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { DocumentKind, DocumentView } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	openPage,
	owner,
	person,
	DESKTOP,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../node_modules/@earendil-works/pi-roam/dist/src/things/contract.server.js";

const plugins = [TEST_MODEL_PROVIDER, resolve("plugin")];
const page = await openPage({ plugins, as: owner, viewport: DESKTOP }, ctx);
try {
	const { browser: b, server, as: by } = page;
	const root = (fn) => server.host.root(fn, ctx);
	const pi = await root(async (c) => (await c.get(Things, {})).pi({}, c));
	const { thing } = await root(async (c) =>
		makeThing(
			await c.get(Things, {}),
			DocumentKind,
			{
				workspace: pi,
				name: "Fixture",
				input: { markdown: "Initial text" },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const demo = [
		"Before",
		`![Preview](thing://${thing})`,
		"Between",
		`<Thing id="${thing}" view="${DocumentView}" height="284" />`,
		`[Open original](thing://${thing})`,
		`<Thing id="${thing}" view="missing.view" />`,
		`<Thing id="${uuidv7()}" label="Missing" height="520" />`,
		"After",
	].join("\n\n");
	const provider = await testModelProvider(server, { workspace: pi, by, script: [demo] }, ctx);
	const { workspace } = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Things",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const session = sessionOf(workspace);
	await page.open("/at/w/" + workspace);
	await root(async (c) =>
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "Show the document", author: by }, c),
	);
	async function wait(expr) {
		for (let i = 0; i < 170; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((r) => setTimeout(r, 100));
		}
		assert.fail(
			expr + " " + (await b.evaluate("document.body.innerText.slice(-800)")) + JSON.stringify(b.errors).slice(0, 500),
		);
	}
	const foot = "[data-transcript-answer-foot]";
	const rendered = "[data-md-thing-view] [data-markdown-documents-text]";
	const docs = `Array.from(document.querySelectorAll('${rendered}'))`;
	const both = (text) => wait(`${docs}.length===2 && ${docs}.every(el=>el.textContent.includes('${text}'))`);
	await wait(`!!document.querySelector('${foot}')`);
	await both("Initial text");
	await wait("!!document.querySelector('[data-md-thing-unavailable]')");
	await wait(`!!document.querySelector('[data-md-thing-status="missingView"]')`);
	assert.deepEqual(
		await b.evaluate(
			`Array.from(document.querySelectorAll('[data-md-thing-view]'),el=>el.closest('[data-md-body]').style.height)`,
		),
		["420px", "284px"],
	);
	assert.equal(await b.evaluate('document.querySelectorAll("[data-md-thing-open]").length'), 1);
	const frames = `Array.from(document.querySelectorAll('[data-md-body]'))`;
	const handle = "[data-md-panel] [role=separator]";
	// The host may pin the transcript after release. The CSS height can pass
	// while the handle stays still and the heading moves instead.
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	async function drag(index, dy, fast = false) {
		const pos = () =>
			b.evaluate(`(()=>{const knob=Array.from(document.querySelectorAll('${handle}')).at(${index});
   const r=knob.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,top:knob.closest('[data-md-panel]').getBoundingClientRect().top};})()`);
		const initial = await pos();
		const mouse = (type, delta, buttons) =>
			b.call("Input.dispatchMouseEvent", {
				type,
				x: initial.x,
				y: initial.y + delta,
				button: "left",
				buttons,
				clickCount: 1,
			});
		async function check(delta) {
			const actual = await pos();
			assert.ok(Math.abs(actual.top - initial.top) <= 1, `header moved from ${initial.top} to ${actual.top}`);
			assert.ok(Math.abs(actual.y - initial.y - delta) <= 1, `grip moved ${actual.y - initial.y}, expected ${delta}`);
		}
		await mouse("mousePressed", 0, 1);
		if (!fast) {
			await mouse("mouseMoved", dy / 2, 1);
			await sleep(60);
			await check(dy / 2);
		}
		await mouse("mouseMoved", dy, 1);
		if (!fast) {
			await sleep(60);
			await check(dy);
		}
		await mouse("mouseReleased", dy, 0);
		await sleep(350);
		await check(dy);
	}
	await sleep(400);
	await drag(-1, 64, true);
	await drag(-1, -128);
	await drag(-1, 64);
	console.log("PASS: fixed panel top and pointer-tracking grip at transcript end during drag and after fast release");
	await b.evaluate(
		`window.original=${docs}[0];document.querySelector('${handle}').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));true`,
	);
	await wait(`${frames}[0].style.height==='444px' && ${frames}[1].style.height==='284px'`);
	for (const closed of [true, false]) {
		await b.evaluate(`document.querySelector('[data-md-toggle]').click();true`);
		await wait(`${frames}[0].hidden===${closed}`);
	}
	await b.evaluate(`document.querySelector('${handle}').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));true`);
	await wait(`${frames}[0].style.height==='420px' && window.original===${docs}[0]`);
	// Leave the end with a reader gesture, not a script scroll (the host can undo it).
	const history = await b.box(handle);
	await b.call("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		x: history.x - 6,
		y: 300,
		deltaX: 0,
		deltaY: history.y - 400,
	});
	await wait(`Math.abs(document.querySelector('${handle}').getBoundingClientRect().top - 400) <= 2`);
	await sleep(350);
	await drag(0, 42);
	await wait(`${frames}[0].style.height==='462px' && ${frames}[1].style.height==='284px'`);
	await b.evaluate(`document.querySelector('[data-md-panel-menu]').scrollIntoView({block:'center'});true`);
	await new Promise((r) => setTimeout(r, 300));
	await b.click("[data-md-panel-menu]");
	await wait(`!!document.querySelector('[data-md-reset]')`);
	await new Promise((r) => setTimeout(r, 250));
	assert.deepEqual(
		await b.evaluate(
			`Array.from(document.querySelectorAll('[role=menuitem]'),n=>[n.innerText.trim(),!!n.querySelector('svg')])`,
		),
		[
			["Open in sidebar", true],
			["Copy link", true],
			["Reset height · 420 px", true],
		],
	);
	await b.click("[data-md-reset]");
	await wait(`${frames}[0].style.height==='420px' && window.original===${docs}[0]`);
	console.log(
		"PASS: drag and keyboard resize, independent heights, collapse without unmounting, reset via menu and double click",
	);
	const identity = await b.evaluate(`(()=>{
		const link=document.querySelector('[data-md-thing-link]');
		return [link.querySelector(':scope > svg[aria-hidden="true"]')!==null,link.querySelector('span').textContent,
			link.querySelector('[data-md-thing-kind]').textContent,link.title];
	})()`);
	assert.deepEqual(identity.slice(0, 2), [true, "Open original"]);
	assert.match(identity[2], /^(文档|Document|Dokument)$/);
	assert.equal(identity[3], "Fixture");
	console.log("PASS: native Kind icon, localized type, authored label and original Thing name");
	await server.host.root(
		async (c) =>
			(await c.get(DocumentKind.contract, { workspace: pi, thing })).writeText({ markdown: "Updated text" }, c),
		ctx,
		{ principal: by },
	);
	await both("Updated text");
	await b.evaluate("Object.defineProperty(navigator.clipboard,'writeText',{value:async t=>{window.copied=t}});true");
	await b.evaluate(`document.querySelector('${foot} button').click();true`);
	await wait("typeof window.copied==='string'");
	assert.equal(await b.evaluate("window.copied"), demo);
	await b.reload();
	await both("Updated text");
	await b.evaluate(
		`Array.from(document.querySelectorAll('[data-md-thing-open]')).find(el=>el.textContent.includes('Open original')).click();true`,
	);
	await wait("document.querySelectorAll('[data-markdown-documents-text]').length===3");
	assert.deepEqual(b.errors, []);
	console.log(
		"PASS: native document embeds, explicit view and height, link to original, live update, missing target, copy and reload",
	);

	// A session viewer can read this answer without necessarily having access to its target.
	const reader = await person(server, { name: "Reader", in: [workspace], role: "viewer" }, ctx);
	const setRole = (role) =>
		root(async (c) =>
			(await c.get(ThingsStore, {})).setRole(
				{
					workspace,
					thing,
					party: { kind: "person", person: reader.person },
					role,
					source: { kind: "manual" },
					by: { kind: "plugin", plugin: "pi.testing" },
				},
				c,
			),
		);
	await setRole("none");
	const issued = await root(async (c) =>
		(await c.get(SignIns, {})).issue(
			{
				person: reader.person,
				name: reader.name,
				provider: "test",
				subject: reader.person,
				label: "reader",
				kind: "browser",
			},
			c,
		),
	);
	await page.open("/_pi-roam/signed-in");
	await b.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)},${JSON.stringify(issued.token)});true`);
	await page.open("/at/w/" + workspace);
	const denied = () =>
		wait(
			"document.querySelectorAll('[data-md-thing-unavailable]').length === 5 && !document.querySelector('[data-md-thing-open]')",
		);
	const checkPlaceholders = async () => {
		await denied();
		assert.equal(await b.evaluate(`document.querySelectorAll('[data-md-thing-kind]').length`), 0);
		const states = await b.evaluate(`Array.from(document.querySelectorAll('[data-md-thing-unavailable]'), el => ({
			text: el.textContent, width: el.offsetWidth, height: el.offsetHeight,
			icon: !!el.querySelector('svg[aria-hidden="true"]')
		}))`);
		const message = "引用的内容不可用";
		assert.deepEqual(
			states.map((s) => s.text),
			[`Preview · ${message}`, message, `Open original · ${message}`, message, `Missing · ${message}`],
		);
		assert.ok(states.every((s) => s.icon && s.height > 0 && s.height < 100));
		assert.ok(states[2].width < states[0].width, "link stays compact beside collapsed embeds");
		assert.equal(states[0].width, states[1].width);
		assert.equal(await b.evaluate(`document.body.innerText.includes('Updated text')`), false);
	};
	await checkPlaceholders();
	await setRole("viewer");
	await both("Updated text");
	await setRole("none");
	await checkPlaceholders();
	assert.deepEqual(b.errors, []);
	console.log("PASS: denial, session grant and live revocation for another reader");

	await setRole("viewer");
	await both("Updated text");
	await root(async (c) => (await c.get(ThingsStore, {})).remove({ workspace: pi, thing }, c));
	await checkPlaceholders();
	assert.deepEqual(b.errors, []);
	console.log("PASS: live deletion collapses panels and link badge, preserving only answer labels");
} finally {
	await page.close(ctx);
}
