import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

const external = "https://asset.invalid/plotly-test.png";
function figure(name, end = 3, layout = {}) {
	const data = [name, "Control"].map((label, i) => ({
		type: "scatter",
		name: label,
		x: [1, 2, 3],
		y: [1, 2 + i, i ? 2 : end],
	}));
	return `{"data":${JSON.stringify(data)},\n"layout":${JSON.stringify({ showlegend: true, ...layout })}}`;
}
const original = figure("Initial");
const broken = '{"data":[';
const unsafe = figure("Remote", 3, { images: [{ source: external }] });
const demo = [
	'<File path="chart.json" view="plotly" />',
	'<File path="auto.plotly.json" />',
	'<File path="plain.json" />',
	'<File path="raw.plotly.json" view="source" />',
	'<File path="excerpt.plotly.json" view="plotly" lines="2" />',
	'<File path="bad.json" view="plotly" />',
	'<File path="remote.plotly.json" />',
	'<Directory path="." />',
	"Open `native.plotly`.",
].join("\n\n");

const folder = mkdtempSync(resolve(realpathSync(tmpdir()), "md-plotly-"));
let page;
try {
	const chart = resolve(folder, "chart.json");
	for (const name of ["chart.json", "plain.json", "raw.plotly.json", "excerpt.plotly.json"])
		writeFileSync(resolve(folder, name), original);
	writeFileSync(resolve(folder, "auto.plotly.json"), figure("Automatic"));
	writeFileSync(resolve(folder, "native.plotly"), original);
	writeFileSync(resolve(folder, "bad.json"), broken);
	writeFileSync(resolve(folder, "remote.plotly.json"), unsafe);

	// Keep the lazy blocks visible and block the external image even on a regression.
	const plugins = [TEST_MODEL_PROVIDER, resolve("plugin")];
	page = await openPage({ plugins, as: owner, viewport: { ...DESKTOP, height: 2400 } }, ctx);
	const { browser: b, server, as: by } = page;
	await b.call("Network.enable", {});
	await b.call("Network.setBlockedURLs", { urls: [external] });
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
				name: "Plotly files",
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
		(await c.get(SessionControl, { session })).send({ requestId: uuidv7(), text: "Show the files.", author: by }, c),
	);
	async function waitFor(expr) {
		for (let i = 0; i < 150; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((done) => setTimeout(done, 100));
		}
		const state = await b.evaluate(`Array.from(document.querySelectorAll('[data-md-workspace]'), node => ({
			panel: node.querySelector('[data-md-panel]')?.getAttribute('aria-label'),
			viewer: node.querySelector('[data-md-viewer]')?.dataset.mdViewer,
			status: node.querySelector('[role=status]')?.textContent,
			graph: node.querySelector('.js-plotly-plot')?.getBoundingClientRect().toJSON(),
			legends: Array.from(node.querySelectorAll('.legendtext'), n => n.textContent),
			source: !!node.querySelector('[data-md-source]'),
		}))`);
		throw new Error(`Timeout: ${expr} (${b.errors.length} browser errors): ${JSON.stringify(state)}`);
	}
	const panel = (path) => `[data-md-panel][aria-label="${path}"]`;
	const graph = (path) => `${panel(path)} [data-md-viewer="edic.markdown.plotly"] .js-plotly-plot`;
	const query = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
	const legend = (path, name) =>
		waitFor(`${query(graph(path) + " svg .legendtext")}?.textContent===${JSON.stringify(name)}`);
	const plot = graph("chart.json");
	await waitFor(`!!document.querySelector('[data-transcript-answer-foot]')`);
	await legend("chart.json", "Initial");
	await legend("auto.plotly.json", "Automatic");
	for (const [path, text] of [
		["plain.json", original],
		["raw.plotly.json", original],
		["excerpt.plotly.json", original.split("\n")[1]],
		["bad.json", broken],
		["remote.plotly.json", unsafe],
	]) {
		const source = query(panel(path) + " [data-md-source] pre:last-child");
		await waitFor(`!!${source}`);
		assert.equal(await b.evaluate(`${source}.textContent`), text, path);
		assert.equal(await b.evaluate(`!!${query(panel(path) + " [data-md-plotly]")}`), false, path);
		if (text === broken || text === unsafe)
			assert.ok(await b.evaluate(`${query(panel(path) + ' [role="status"]')}?.textContent.trim()`), path);
	}
	assert.equal(await b.evaluate(`performance.getEntriesByName(${JSON.stringify(external)}).length`), 0);
	console.log("PASS: explicit and auto Plotly, plain JSON, source, excerpt and safe source fallback");

	const entry = '[data-md-entry="auto.plotly.json"]';
	const preview = `[data-md-workspace="directory"] ${graph("auto.plotly.json")}`;
	await waitFor(`!!${query(entry)}`);
	await b.click(entry);
	await waitFor(`${query(preview + " svg .legendtext")}?.textContent==='Automatic'`);
	await b.click(entry);
	await waitFor(`!${query(preview)}`);
	console.log("PASS: Directory opens and closes an automatic Plotly preview inline");

	const toggle = plot + " .legendtoggle";
	await waitFor(`!!${query(toggle)}`);
	await b.click(toggle);
	await waitFor(`${query(plot)}?.data?.[0]?.visible==='legendonly'`);
	// An unchanged FileShown refresh must not reset interactive reading state.
	await new Promise((resolve) => setTimeout(resolve, 5400));
	assert.equal(await b.evaluate(`${query(plot)}?.data?.[0]?.visible`), "legendonly");
	assert.deepEqual(readFileSync(chart), Buffer.from(original));
	const updated = figure("Changed externally", 42);
	writeFileSync(chart, updated);
	await legend("chart.json", "Changed externally");
	assert.equal(await b.evaluate(`${query(plot)}.data[0].y[2]`), 42);
	assert.deepEqual(readFileSync(chart), Buffer.from(updated));
	assert.deepEqual(b.errors, []);
	console.log("PASS: native legend click is read-only; external edit refreshes the rendered legend without reload");

	const chip = "[data-transcript-markdown] [data-mention-open]";
	const native = '[data-files-shown="edic.markdown.plotly"][data-files-status="shown"]';
	await waitFor(`!!${query(chip)}`);
	await b.click(chip);
	await waitFor(`${query(native + " svg .legendtext")}?.textContent==='Initial'`);
	await b.evaluate(`(() => {
		const pane = ${query(native)}.closest('[data-pane-body]').dataset.pane;
		document.querySelector('[data-pane-close="' + CSS.escape(pane) + '"]').click();
	})()`);
	await waitFor(`!document.querySelector('[data-files-shown]')`);
	console.log("PASS: native file chip opens .plotly in Files without a Markdown+ element");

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
	const denied = () => waitFor(`document.querySelectorAll('[data-md-workspace] [data-md-unavailable]').length===8 &&
		!document.querySelector('[data-md-plotly],.js-plotly-plot,[data-md-source],[data-md-entry]')`);
	await denied();
	await access("viewer");
	await legend("chart.json", "Changed externally");
	await legend("auto.plotly.json", "Automatic");
	// Hold the actual graph nodes to distinguish a purge from just hiding or detaching them.
	await b.evaluate(`window.graphs=[...document.querySelectorAll('.js-plotly-plot')];true`);
	assert.equal(await b.evaluate(`graphs.length`), 2);
	assert.ok(await b.evaluate(`graphs.every(g=>g.closest('[data-md-plotly]') && g._fullLayout && g.data.length===2)`));
	await access("none");
	await denied();
	await waitFor(`graphs.every(g=>!g.isConnected && !g._fullLayout && !g.data)`);
	assert.deepEqual(b.errors, []);
	console.log("PASS: denied reader sees no graph or source; live revocation removes and purges both graphs");
} finally {
	try {
		await page?.close(ctx);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
