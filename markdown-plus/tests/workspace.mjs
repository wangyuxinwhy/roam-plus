import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
import { panelLifetime } from "../plugin/core/embed/lifetime.ts";

// A successful Files.info can arrive after the directory has left, without a context abort.
{
	const panel = panelLifetime();
	const opened = [];
	const open = (entry) => opened.push(entry.path);
	const leave = panel.mount();
	const info = Promise.withResolvers();
	const pending = panel.deliver(info.promise, open, ctx.abortSignal);
	leave();
	// Even a fresh layout mount before the reply must not revive the old action.
	const close = panel.mount();
	info.resolve({ path: "old", kind: "directory" });
	await pending;
	await panel.deliver(Promise.resolve({ path: "cancelled", kind: "directory" }), open, AbortSignal.abort());
	await panel.deliver(Promise.resolve({ path: "current", kind: "directory" }), open, ctx.abortSignal);
	close();
	assert.deepEqual(opened, ["current"]);
	console.log("PASS: late directory lookup cannot open the sidebar after unmount");
}

const fixture = mkdtempSync(resolve(realpathSync(tmpdir()), "md-workspace-"));
const folder = resolve(fixture, "workspace");

mkdirSync(resolve(folder, "src/nested"), { recursive: true });
writeFileSync(resolve(folder, "src/nested/text.txt"), "nested contents");
writeFileSync(resolve(folder, "src/demo.ts"), "// before\nconst count = 42;\nconsole.log(count);\n// after");
writeFileSync(resolve(folder, "README.md"), "# 文档预览\n\nReadable **Markdown**.");
writeFileSync(resolve(fixture, "outside.txt"), "DO NOT SHOW");
symlinkSync(resolve(fixture, "outside.txt"), resolve(folder, "src/redirect.txt"));
writeFileSync(resolve(folder, "src/nested/sample.html"), '<script>document.body.textContent="ran"</script>');
const demo = [
	'<File path="src/demo.ts" lines="2-3" />',
	'<File path="README.md" />',
	'<Directory path="src" />',
	'<File path="src/redirect.txt" />',
].join("\n\n");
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
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "展示项目。", author: by }, c),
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

	await ready();
	const visible = `document.querySelector('[data-md-source] pre:last-child')?.textContent.includes('const count') && document.querySelector('[data-md-entry="nested"]')`;
	await waitFor(`!!(${visible})`);
	await waitFor(`!!document.querySelector('[data-files-markdown] strong')`);
	await waitFor(`!!document.querySelector('[data-md-unavailable]')`);
	assert.equal(await b.evaluate(`document.querySelector('[data-md-source] pre:first-child').textContent`), "2\n3");
	assert.equal(
		await b.evaluate(`document.querySelector('[data-md-source] pre:last-child').textContent`),
		"const count = 42;\nconsole.log(count);",
	);
	assert.equal(await b.evaluate(`document.body.innerText.includes('DO NOT SHOW')`), false);
	assert.equal(await count('[data-md-entry="text.txt"]'), 0);
	await b.evaluate(`Object.defineProperty(navigator.clipboard,'writeText',{value:async t=>{window.copied=t}});true`);
	assert.equal(await count('[data-md-copy-content][aria-label="Copy excerpt"]'), 1);
	await b.click("[data-md-panel-menu]");
	await waitFor(`!!document.querySelector('[data-md-copy-ref]')`);
	await new Promise((r) => setTimeout(r, 240));
	assert.deepEqual(
		await b.evaluate(
			`Array.from(document.querySelectorAll('[role=menuitem]'),n=>[n.innerText.trim(),!!n.querySelector('svg')])`,
		),
		[
			["Open in sidebar", true],
			["Download file", true],
			["Copy relative path", true],
		],
	);
	await b.click("[data-md-copy-ref]");
	await waitFor(`window.copied==='src/demo.ts' && !document.querySelector('[data-md-copy-ref]')`);
	await b.click("[data-md-copy-content]");
	await waitFor(`window.copied==='const count = 42;\\nconsole.log(count);'`);
	await b.click("[data-md-switch]");
	await waitFor(`document.querySelectorAll('[data-md-source]').length===2`);
	await b.click("[data-md-switch]");
	await waitFor(`!!document.querySelector('[data-files-markdown] strong')`);
	console.log("PASS: source excerpt and line numbers, copy, Markdown viewer/source switch, symlink rejected");
	await b.click('[data-md-entry="nested"]');
	await waitFor(`!!document.querySelector('[data-md-entry="text.txt"]')`);
	await b.click('[data-md-entry="text.txt"]');
	await waitFor(`document.body.innerText.includes('nested contents')`);
	assert.equal(await count("[data-files-pane-file]"), 0);
	await b.click('[data-md-entry="text.txt"]');
	await waitFor(`!document.body.innerText.includes('nested contents')`);
	await b.click('[data-md-entry="sample.html"]');
	await waitFor(`!!document.querySelector('[data-files-page][sandbox=""]')`);
	// Leave the pinned end with a real wheel gesture: the expanding iframe may push
	// the selected row behind the sticky tabs and the host undoes a script scroll.
	await b.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 800, y: 160, deltaX: 0, deltaY: -300 });
	await waitFor(`(() => {
		const row = document.querySelector('[data-md-entry="sample.html"][aria-pressed=true]');
		const r = row?.getBoundingClientRect();
		return !!r && row.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
	})()`);
	await b.click('[data-md-entry="sample.html"]');
	await waitFor(`!document.querySelector('[data-files-page]')`);
	await b.evaluate(`document.querySelector('${foot} button').click();true`);
	await waitFor(`window.copied===${JSON.stringify(demo)}`);
	console.log("PASS: browse on demand, inline file selection, sandboxed HTML, verbatim answer copy");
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
	await waitFor(`!!document.querySelector('[data-md-unavailable]')`);
	const gone = () => waitFor(`!document.querySelector('[data-md-source],[data-md-entry],[data-files-markdown]')`);
	await gone();
	await access("viewer");
	await waitFor(`!!(${visible})`);
	await access("none");
	await gone();
	assert.deepEqual(b.errors, []);
	console.log("PASS: Files grant/revocation removes text, Markdown previews and directory listings");
} finally {
	await page.close(ctx);
	rmSync(fixture, { recursive: true, force: true });
}
