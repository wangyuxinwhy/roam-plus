import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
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

const fixture = mkdtempSync(resolve(realpathSync(tmpdir()), "md-audio-"));
const folder = resolve(fixture, "workspace");
mkdirSync(resolve(folder, "outputs"), { recursive: true });

// A zero-filled mono 16-bit PCM payload is digital silence.
function wav(seconds) {
	const size = 48000 * 2 * seconds,
		buf = Buffer.alloc(size + 44);
	buf.write("RIFF");
	buf.writeUInt32LE(size + 36, 4);
	buf.write("WAVEfmt ", 8);
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20);
	buf.writeUInt16LE(1, 22);
	buf.writeUInt32LE(48000, 24);
	buf.writeUInt32LE(96000, 28);
	buf.writeUInt16LE(2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write("data", 36);
	buf.writeUInt32LE(size, 40);
	writeFileSync(resolve(folder, "outputs/demo.wav"), buf);
}
wav(12);
const clip =
	process.env.LEGACY_AUDIO === "tag"
		? '<AudioPlayer path="outputs/demo.wav" label="门开了 · 角色配音" />'
		: process.env.LEGACY_AUDIO === "image"
			? "![门开了 · 角色配音](outputs/demo.wav)"
			: '<File path="outputs/demo.wav" label="门开了 · 角色配音" />';
const demo = `这是刚才生成的试听文件。\n\n${clip}\n\n[打开原件](outputs/demo.wav)\n\n行内示例：\`![测试](outputs/demo.wav)\`。`;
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
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "试听一下角色配音。", author: by }, c),
	);
	const foot = "[data-transcript-answer-foot]";
	async function waitFor(expr) {
		for (let i = 0; i < 100; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((done) => setTimeout(done, 100));
		}
		console.log(await b.evaluate("document.querySelector('[data-transcript-markdown]')?.innerText"), b.errors.length);
		throw new Error("Timeout: " + expr + " " + JSON.stringify(b.errors).slice(0, 200));
	}
	const count = (sel) => b.evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
	const ready = () => waitFor(`!!document.querySelector('${foot}')`);

	if (!process.env.SLOW) await ready();
	const audio = "[data-md-audio] audio",
		play = "[data-md-play]",
		q = (s) => "document.querySelector(" + JSON.stringify(s) + ")",
		a = q(audio);
	await waitFor("!!" + a);
	assert.equal(await count(audio), 1);
	if (!process.env.SLOW) assert.equal(await count("[data-md-file]"), 1);
	assert.equal(await b.evaluate(a + '.hasAttribute("src")'), false);
	// The visual thumb extends past the start/end of the track by half its width.
	const spacing = await b.evaluate(`(()=>{
		const player = getComputedStyle(document.querySelector('[data-md-audio]'));
		const seek = document.querySelector('[data-md-seek]');
		const track = seek.previousElementSibling;
		const thumb = parseFloat(getComputedStyle(track.firstElementChild, '::after').width);
		const time = seek.parentElement.nextElementSibling.getBoundingClientRect();
		const play = document.querySelector('[data-md-play]').getBoundingClientRect();
		const bar = track.getBoundingClientRect();
		return {pad:[player.paddingTop,player.paddingBottom,player.paddingLeft,player.paddingRight],
			start:bar.left-play.right-thumb/2,end:time.left-bar.right-thumb/2};
	})()`);
	assert.equal(new Set(spacing.pad).size, 1);
	assert.ok(spacing.start > 0 && spacing.end > 0 && Math.abs(spacing.start - spacing.end) < 1, JSON.stringify(spacing));
	console.log("PASS: even audio padding, visible seek thumb clearance at both ends");
	const menu = async () => {
		await b.click("[data-md-more]");
		await waitFor("!!document.querySelector('[data-md-options] [data-md-loop]')");
		await new Promise((r) => setTimeout(r, 240));
	};
	const closeMenu = async () => {
		await b.click("[data-md-more]");
		await waitFor("!document.querySelector('[data-md-options]')");
	};
	assert.equal(await count("[data-md-audio] button"), 2);
	assert.equal(await count("[data-md-loop],[data-md-download]"), 0);
	if (process.env.SLOW) {
		await menu();
		assert.equal(await count(foot), 0);
		await b.evaluate("window.original=" + a + ";true");
		await b.click("[data-md-loop]");
		await ready();
		assert.equal(await b.evaluate("window.original===" + a + "&&window.original.loop"), true);
		await b.click("[data-md-loop]");
		await closeMenu();
		console.log("PASS: same player, state preserved through stream commit");
	}
	assert.equal(await count("[data-md-file]"), 1);
	await b.click(play);
	await waitFor(a + ".currentTime>0");
	assert.equal(await b.evaluate(a + ".duration"), 12);
	await b.click(play);
	await b.evaluate(`{
 const set=(node,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(node,v);node.dispatchEvent(new Event('input',{bubbles:true}))};
 window.drag=set;
 set(document.querySelector('[data-md-seek]'),7);
 }`);
	await waitFor(a + ".paused&&" + a + ".currentTime>=7");
	await menu();
	assert.deepEqual(
		await b.evaluate(
			`Array.from(document.querySelectorAll('[data-md-options] > :is(button,label)'),n=>[n.querySelector('span')?.textContent.trim(),!!n.querySelector('svg')])`,
		),
		["Playback speed", "Loop", "Volume", "Open in sidebar", "Download audio"].map((s) => [s, true]),
	);
	await b.evaluate(`{
 const speed=document.querySelector('[data-md-options] select');
 speed.value="1.5";speed.dispatchEvent(new Event("change",{bubbles:true}));
 window.drag(document.querySelector('[data-md-options] input'),0.3);
 }`);
	await waitFor(a + ".playbackRate===1.5");
	await b.click("[data-md-loop]");
	await waitFor(a + ".paused&&" + a + ".loop&&" + a + ".currentTime>=7&&" + a + ".volume===0.3");
	console.log("PASS: play, pause, seek, volume, speed and loop via overflow");
	assert.deepEqual(
		await b.evaluate(
			`(async()=>{const r=await fetch(${a}.src,{headers:{Range:"bytes=44-107"}});return [r.status,(await r.arrayBuffer()).byteLength]})()`,
		),
		[206, 64],
	);
	const downloadPath = resolve(folder, "saved");
	mkdirSync(downloadPath, { recursive: true });
	rmSync(resolve(folder, "saved/demo.wav"), { force: true });
	await b.callBrowser("Browser.setDownloadBehavior", {
		behavior: "allow",
		browserContextId: b.context,
		downloadPath,
	});
	await b.click("[data-md-download]");
	for (let i = 0; i < 50 && !existsSync(resolve(folder, "saved/demo.wav")); i++)
		await new Promise((r) => setTimeout(r, 100));
	assert.ok(readFileSync(resolve(folder, "saved/demo.wav")).equals(readFileSync(resolve(folder, "outputs/demo.wav"))));
	console.log("PASS: HTTP 206 and byte-identical download");
	await b.evaluate(
		"Object.defineProperty(navigator.clipboard,'writeText',{value:async text=>{window.copied=text}});true",
	);
	await b.evaluate(`document.querySelector('${foot} button').click();true`);
	await waitFor("typeof window.copied==='string'");
	assert.equal(await b.evaluate("window.copied"), demo);
	await b.reload();
	await ready();
	await waitFor("!!" + a);
	assert.equal(await b.evaluate(a + '.hasAttribute("src")'), false);
	assert.equal(
		await b.evaluate("performance.getEntriesByType('resource').filter(r=>r.initiatorType==='audio').length"),
		0,
	);
	// Keep a valid silent WAV outside the workspace for the symlink check.
	renameSync(resolve(folder, "outputs/demo.wav"), resolve(fixture, "outside.wav"));
	await b.click(play);
	await waitFor("!!document.querySelector('[data-transcript-markdown] [role=alert]')");
	assert.equal(await b.evaluate(a + '.hasAttribute("src")'), false);
	symlinkSync(resolve(fixture, "outside.wav"), resolve(folder, "outputs/demo.wav"));
	await b.click(play);
	await new Promise((r) => setTimeout(r, 350));
	assert.equal(await b.evaluate(a + '.hasAttribute("src")'), false);
	unlinkSync(resolve(folder, "outputs/demo.wav"));
	wav(5);
	await b.click(play);
	await waitFor(a + ".currentTime>0&&" + a + ".duration===5");
	console.log("PASS: raw copy, lazy history, missing, symlink refusal, replaced file");
	// Simulate a browser media failure; retry must ask Files again, not reuse the old address.
	await b.evaluate("window.oldURL=" + a + ".src;" + a + ".dispatchEvent(new Event('error'));true");
	await waitFor("!!" + q(play));
	await b.click(play);
	await waitFor(a + ".src!==window.oldURL&&" + a + ".currentTime>0");
	console.log("PASS: retry after simulated media error uses a new native URL");

	await b.click("[data-md-file]");
	await waitFor("!!document.querySelector('[data-files-audio]')");
	console.log("PASS: native Files pane");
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
	await b.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)},${JSON.stringify(issued.token)});true`);
	await page.open("/at/w/" + workspace);
	await ready();
	await waitFor("document.querySelector('[data-transcript-markdown]').innerText.includes('文件不可用')");
	assert.equal(await count(audio), 0);
	assert.equal(await count("[data-md-download],[data-md-file]"), 0);
	console.log("PASS: denied reader sees the same message without audio, open or download");
	await access("viewer");
	await waitFor("!!" + a);
	await b.click(play);
	await waitFor(a + ".currentTime>0");
	await b.evaluate("window.previous=" + a + ";true");
	await access("none");
	await waitFor("!" + a);
	assert.equal(await b.evaluate("window.previous.paused&&!window.previous.hasAttribute('src')"), true);
	console.log("PASS: viewer read grant/revocation without refresh");
	assert.deepEqual(b.errors, []);
} finally {
	await page.close(ctx);
	rmSync(fixture, { recursive: true, force: true });
}
