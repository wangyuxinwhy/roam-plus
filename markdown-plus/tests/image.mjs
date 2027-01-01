import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	truncateSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { BACKGROUND_CONTEXT as ctx, SIGN_IN_STORAGE, sessionOf, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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

const fixture = mkdtempSync(resolve(realpathSync(tmpdir()), "md-image-"));
const folder = resolve(fixture, "workspace");
mkdirSync(resolve(folder, "outputs"), { recursive: true });

const png = readFileSync("tests/lake.png"),
	filename = resolve(folder, "outputs/lake.png");
writeFileSync(filename, png);
const demo =
	'这是日落时的湖面。\n\n![暮归](outputs/lake.png "远山、松林和最后一班归帆。")\n\n[打开原件](outputs/lake.png)';
const plugins = [TEST_MODEL_PROVIDER, resolve("plugin")];
const page = await openPage({ plugins, as: owner, viewport: DESKTOP }, ctx);
try {
	const b = page.browser,
		server = page.server,
		by = page.as;
	const root = (fn) => server.host.root(fn, ctx);
	const pi = await root(async (c) => (await c.get(Things, {})).pi({}, c));
	const machine = await root(async (c) =>
		until((await c.get(OneThing, { kind: ThisDevice.name })).thing, (t) => !!t, c),
	);
	const provider = await testModelProvider(server, { workspace: pi, by, script: [demo] }, ctx);
	const { workspace } = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Markdown+",
				input: {
					model: { provider, model: "faux-1", thinking: "off" },
					location: { kind: "folder", location: { machine, folder } },
				},
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const session = sessionOf(workspace);
	await page.open("/at/w/" + workspace);
	await root(async (c) =>
		(await c.get(SessionControl, { session })).send(
			{ requestId: uuidv7(), text: "给我看看那张湖景插画。", author: by },
			c,
		),
	);
	const foot = "[data-transcript-answer-foot]";
	async function waitFor(expr) {
		for (let i = 0; i < 100; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((done) => setTimeout(done, 100));
		}
		console.log(
			await b.evaluate("document.querySelector('[data-transcript-markdown]')?.innerText"),
			b.errors.length,
		);
		throw new Error("Timeout: " + expr + " " + JSON.stringify(b.errors).slice(0, 200));
	}
	const count = (sel) => b.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
	const ready = () => waitFor(`!!document.querySelector('${foot}')`);

	const image = "[data-md-picture] img",
		img = "document.querySelector('[data-md-picture] img')",
		loaded = () => waitFor(img + "?.naturalWidth===1440");
	await ready();
	await loaded();
	assert.equal(await count(image), 1);
	assert.equal(await count("[data-md-file]"), 1);
	assert.equal(await b.evaluate(img + ".alt"), "暮归");
	assert.ok(await b.evaluate("document.querySelector('figcaption').innerText.includes('最后一班归帆')"));
	assert.ok(await b.evaluate(img + ".src.startsWith('blob:')"));
	assert.equal(await b.evaluate(img + ".clientWidth/" + img + ".clientHeight"), 2);
	assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-picture-more]')).opacity"), "0");
	const checkCaption = async () => {
		const [pic, heading, note] = await b.evaluate(
			`[document.querySelector('[data-md-picture] img'),...document.querySelectorAll('[data-md-picture] figcaption span')].map(n=>{const r=n.getBoundingClientRect(),style=getComputedStyle(n);return {x:r.x+r.width/2,top:r.top,bottom:r.bottom,weight:+style.fontWeight,size:parseFloat(style.fontSize),align:style.textAlign}})`,
		);
		assert.ok(
			Math.abs(pic.x - heading.x) < 1 && Math.abs(pic.x - note.x) < 1,
			JSON.stringify([pic, heading, note]),
		);
		assert.ok(heading.top > pic.bottom && note.top > heading.bottom);
		assert.ok(heading.weight > note.weight && heading.size > note.size);
		assert.equal(heading.align, "center");
		assert.equal(note.align, "center");
	};
	await checkCaption();
	await b.evaluate(`document.querySelector('[data-md-picture] img').style.maxWidth='175px';true`);
	await checkCaption();
	await b.evaluate(`document.querySelector('[data-md-picture] img').style.removeProperty('max-width');true`);
	console.log("PASS: image-relative centered caption on two lines, title heavier than note");
	await b.click("[data-picture-view]");
	await waitFor("!!document.querySelector('[data-md-full] [data-picture-zoom]')");
	await new Promise((r) => setTimeout(r, 400));
	await b.click("[data-picture-zoom]");
	await waitFor("!!document.querySelector('[data-md-full] [data-zoomed]')");
	await new Promise((r) => setTimeout(r, 350));
	await b.click("[data-picture-close]");
	await waitFor("!document.querySelector('[data-md-full]')");
	console.log(
		"PASS: authorized image at original resolution, caption, aspect ratio, native fullscreen zoom/close",
	);
	async function menu() {
		const box = await b.box(image);
		await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x + 80, y: box.y + 40 });
		await b.click("[data-picture-more]");
		await waitFor("!!document.querySelector('[data-picture-save]')");
		await new Promise((r) => setTimeout(r, 200));
	}
	await b.evaluate(
		"Object.defineProperty(navigator.clipboard,'write',{value:async items=>{const img=await items[0].getType('image/png');const bitmap=await createImageBitmap(img);window.pixels=[bitmap.width,bitmap.height];bitmap.close()}});true",
	);
	await menu();
	assert.deepEqual(
		await b.evaluate(
			`Array.from(document.querySelectorAll('[role=menuitem]'),n=>[n.innerText.trim(),!!n.querySelector('svg')])`,
		),
		[["Copy image", true], ["Open in sidebar", true], ["Download image", true]],
	);
	await b.click("[data-picture-copy]");
	await waitFor("!!window.pixels");
	assert.deepEqual(await b.evaluate("window.pixels"), [1440, 720]);
	await waitFor("!document.querySelector('[data-picture-copy]')");
	const downloadPath = resolve(folder, "saved");
	mkdirSync(downloadPath);
	await b.callBrowser("Browser.setDownloadBehavior", {
		behavior: "allow",
		browserContextId: b.context,
		downloadPath,
	});
	await menu();
	await b.click("[data-picture-save]");
	for (let i = 0; i < 60 && !existsSync(resolve(downloadPath, "lake.png")); i++)
		await new Promise((r) => setTimeout(r, 100));
	assert.ok(readFileSync(resolve(downloadPath, "lake.png")).equals(png));
	console.log("PASS: meatball, PNG copy (stub clipboard), original bytes download");
	await b.evaluate(
		"Object.defineProperty(navigator.clipboard,'writeText',{value:async s=>window.raw=s});document.querySelector('[data-transcript-answer-foot] button').click();true",
	);
	await waitFor("!!window.raw");
	assert.equal(await b.evaluate("window.raw"), demo);
	await b.reload();
	await ready();
	await loaded();
	// Start history with the actual figure mounted but outside the viewport. The
	// browser's IntersectionObserver stays intact; remove only the test CSS.
	const { identifier } = await b.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `document.addEventListener("DOMContentLoaded",()=>{
 const s=new CSSStyleSheet();s.replaceSync("[data-md-picture]{transform:translateX(-300vw)!important;}");document.adoptedStyleSheets.push(s);window.testSheet=s
 })`,
	});
	await b.reload();
	await ready();
	await waitFor("!!window.testSheet&&!!document.querySelector('[data-picture-load]')");
	await new Promise((r) => setTimeout(r, 400));
	assert.ok(await b.evaluate("document.querySelector('[data-md-picture]').getBoundingClientRect().right < 0"));
	assert.equal(await count(image), 0);
	assert.ok(await b.evaluate("document.querySelector('[data-picture-load]').innerText.includes('View image')"));
	await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
	await b.evaluate("window.testSheet.replaceSync('');true");
	await loaded();
	console.log("PASS: offscreen history waits for actual viewport entry");
	truncateSync(filename, 17 * 1024 * 1024);
	await b.reload();
	await ready();
	await waitFor("document.querySelector('[data-picture-load]')?.innerText.includes('Load image')");
	assert.equal(await count(image), 0);
	assert.equal(
		await b.evaluate("performance.getEntriesByType('resource').filter(e=>e.decodedBodySize>16777216).length"),
		0,
	);
	await b.click("[data-picture-load]");
	await loaded();
	console.log("PASS: 17MiB file waits for explicit click");
	unlinkSync(filename);
	symlinkSync(resolve("tests/lake.png"), filename);
	await b.reload();
	await ready();
	await waitFor("!!document.querySelector('[data-transcript-markdown] [role=alert]')");
	assert.equal(await count(image), 0);
	unlinkSync(filename);
	await b.reload();
	await ready();
	await waitFor("!!document.querySelector('[data-transcript-markdown] [role=alert]')");
	assert.equal(await count(image), 0);
	writeFileSync(filename, png);
	await b.click("[data-picture-load]");
	await loaded();
	console.log("PASS: raw copy, reload, unavailable and retry");
	await b.click("[data-md-file]");
	await waitFor("!!document.querySelector('[data-files-image]')");
	console.log("PASS: link opens native Files, only embed renders in chat");
	assert.deepEqual(b.errors, []);
	const reader = await person(server, { name: "Reader", in: [workspace], role: "viewer" }, ctx);
	const access = (role) =>
		root(async (c) =>
			(await c.get(ThingsStore, {})).setRole(
				{
					workspace,
					thing: machine,
					party: { kind: "person", person: reader.person },
					role,
					source: { kind: "manual" },
					by: { kind: "plugin", plugin: "pi.testing" },
				},
				c,
			),
		);
	await access("none");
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
	await b.evaluate(
		`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)},${JSON.stringify(issued.token)});true`,
	);
	await page.open("/at/w/" + workspace);
	await ready();
	await waitFor("document.querySelector('[data-transcript-markdown]').innerText.includes('文件不可用')");

	assert.equal(await count(image), 0);
	assert.equal(await count("[data-picture-load],[data-picture-more],[data-md-file]"), 0);
	await access("viewer");
	await loaded();
	await b.click("[data-picture-view]");
	await waitFor("!!document.querySelector('[data-md-full]')");
	await access("none");
	await waitFor("!" + img + "&&!document.querySelector('[data-md-full]')");
	console.log("PASS: viewer read grant and revocation including open lightbox");
	assert.deepEqual(b.errors, []);
} finally {
	await page.close(ctx);
	rmSync(fixture, { recursive: true, force: true });
}
