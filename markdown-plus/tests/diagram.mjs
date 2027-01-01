import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as ctx, uuidv7, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { openPage, owner, DESKTOP, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const tall = `flowchart LR
    A[Markdown+] --> B[Elements]
    A --> C[Enhancements]
    B --> D[File]
    B --> E[Directory]
    B --> F[Thing]
    B --> G[LinkCard]
    C --> H[Image]
    C --> I[Mermaid]
    C --> J[Smart Links]
    C --> K[Thing Reference]`;
const wide = `flowchart TD
    MD["Markdown+"] --> E["Elements<br/>显式表达"]
    MD --> H["Enhancements<br/>阅读增强"]
    E --> F["File"]
    E --> D["Directory"]
    E --> T["Thing"]
    E --> L["LinkCard"]
    F --> F1["Source"]
    F --> F2["Markdown"]
    F --> F3["Audio / Video"]
    F --> F4["Image / PDF"]
    F --> F5["其他 File Viewers"]
    T --> T1["Plotly"]
    T --> T2["Canvas"]
    T --> T3["Widget"]
    T --> T4["其他 Thing Views"]
    H --> H1["Image"]
    H --> H2["Smart Link"]
    H --> H3["Thing Reference"]
    H --> H4["Media Reference"]
    H --> H5["Glossary · Optional"]`;
const fence = (s, lang = "mermaid") => ["```" + lang, s, "```"].join("\n");
const demo = [fence(tall), fence("graph LR\n A --> B", "text"), fence("not-a-real-diagram"), fence(wide)].join("\n\n");
const plugins = [TEST_MODEL_PROVIDER];
if (!process.env.BASELINE) plugins.push(resolve("plugin"));
const dir = mkdtempSync(resolve(tmpdir(), "diagram-"));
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
			{ requestId: uuidv7(), text: "Draw these diagrams.", author: by },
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
	await ready();
	const figure = "figure[data-state=drawn]";
	await waitFor(`document.querySelectorAll('${figure} > svg').length===2`);
	const pause = (ms) => new Promise((r) => setTimeout(r, ms));
	await pause(500);
	const get = () =>
		b.evaluate(
			`(()=>{const s=Array.from(document.querySelectorAll('${figure} > svg')).at(-1),f=s.parentElement;return {width:s.getBoundingClientRect().width,height:s.getBoundingClientRect().height,natural:s.viewBox.baseVal.width,column:f.clientWidth,scale:s.querySelector('text').getScreenCTM().a,scroll:f.scrollWidth}})()`,
		);
	const fit = await get();
	assert.ok(fit.width <= fit.column + 1 && fit.scale < 0.7);
	if (process.env.BASELINE) {
		assert.equal(await count("[data-diagram-menu]"), 0);
		console.log("PASS: native baseline", fit);
	} else {
		assert.equal(await count("[data-diagram-menu]"), 2);
		assert.equal(await count("[data-diagram-size],[data-diagram-expand]"), 0);
		assert.equal(await count("[data-md-diagram] [data-state=source]"), 1);
		const wideBlock = "[data-md-diagram][data-wide]:not(:has(~ [data-md-diagram]))";
		const scroll = async (selector) => {
			await b.evaluate(`document.querySelector('${selector}').scrollIntoView({block:'center'});true`);
			await pause(300);
		};
		const trigger = wideBlock + " [data-diagram-menu]";
		const point = (x, y) => b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
		// The right edge of a narrow drawing is not the right edge of the column.
		const narrow = "[data-md-diagram]:not([data-wide]):has(figure[data-state=drawn])";
		if (process.env.MD_WEBKIT_PROBE) {
			// Reuse the actual renderer output and compiled CSS modules. No app
			// scripts or network access; WebKit independently computes hover styles.
			const { html, css } = await b.evaluate(`(()=>{
 const html=document.querySelector('${narrow}').outerHTML;
 const css=[...document.styleSheets,...document.adoptedStyleSheets]
 .flatMap(sheet=>Array.from(sheet.cssRules,r=>r.cssText))
 .filter(s=>/_overlay_|_diagram_/.test(s)&&!s.includes('url(')&&!s.includes('@import')).join('\\n');
 return {html,css};})()`);
			const input = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
 <style>${css}
 :root {--semantic-dimension-space-gap-small:8px;--semantic-dimension-space-padding-xxx-large:32px}
 body {margin:10px;width:768px} figure {margin:0} button {width:24px;height:24px} * {box-sizing:border-box}
 </style>${html}`;
			execFileSync(process.env.MD_WEBKIT_PROBE, [], { input, timeout: 15000, stdio: ["pipe", "inherit", "inherit"] });
		}
		await b.size({ width: 1440, height: 610, phone: false });
		// The Transcript is initially pinned to the latest answer. Let resize settle
		// and scroll as a reader before targeting the centre of the tall drawing.
		await pause(500);
		await b.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: 800, y: 260, deltaX: 0, deltaY: -300 });
		await pause(320);
		await scroll(narrow);
		const shape = await b.box(narrow + " figure svg"),
			frame = await b.box(narrow),
			button = await b.box(narrow + " button");
		const shown = `getComputedStyle(document.querySelector('${narrow} button')).opacity==='1'`;
		assert.ok(shape.y < 0 && shape.y + shape.height / 2 > 60 && button.y >= 60, JSON.stringify({ shape, button }));
		assert.ok(button.x >= shape.x + shape.width - 1 && button.x <= shape.x + shape.width + 10);
		const mid = shape.y + shape.height / 2;
		for (let pass = 0; pass < 3; pass++) {
			await point(frame.x + frame.width - 12, mid);
			await waitFor(`!(${shown})`);
			await point(shape.x + shape.width / 2, mid);
			await waitFor(shown);
			await point(button.x + 10, mid);
			await point(button.x + 10, button.y + 10);
			await pause(120);
			assert.ok(await b.evaluate(shown));
		}
		await b.click(narrow + " button");
		await waitFor(`!!document.querySelector('[data-diagram-copy]')`);
		await pause(280);
		assert.equal(await count("[data-diagram-size]"), 0);
		await b.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key: "Escape",
			code: "Escape",
			windowsVirtualKeyCode: 27,
		});
		await waitFor(`!document.querySelector('[data-diagram-copy]')`);
		await b.size(DESKTOP);
		await pause(450);
		console.log("PASS: repeated hover, whitespace exclusion, sticky menu within reach on a partially scrolled diagram");
		const visible = `getComputedStyle(document.querySelector('${trigger}')).opacity==='1'`;
		async function hover() {
			const box = await b.box(wideBlock + " figure");
			await point(box.x + box.width / 2, box.y + box.height / 2);
			await waitFor(visible);
		}
		async function menu(touch = false) {
			if (!touch) await hover();
			await b.click(trigger);
			await waitFor(`!!document.querySelector('[data-diagram-copy]')`);
			await pause(260);
		}
		async function size(label, touch = false) {
			await menu(touch);
			if (!touch) {
				await point(1, 1);
				await pause(160);
				assert.equal(await b.evaluate(visible), true, "trigger stays visible while menu is open");
			}
			assert.deepEqual(
				await b.evaluate(
					`Array.from(document.querySelectorAll('[role=menuitem]'),e=>[e.innerText.trim(),!!e.querySelector('svg')])`,
				),
				["View full screen", label, "Copy Mermaid source", "Download SVG", "Download PNG"].map((x) => [x, true]),
			);
			await b.click("[data-diagram-size]");
			await waitFor(`!document.querySelector('[data-diagram-size]')`);
			if (!touch) {
				await point(1, 1);
				await waitFor(`!(${visible})`);
			}
			await pause(350);
		}
		await scroll(wideBlock + " figure");
		await point(1, 1);
		await pause(240);
		const rect = () =>
			b.evaluate(
				`(()=>{const el=document.querySelector('${wideBlock}');return [el.offsetHeight,el.querySelector('figure').offsetHeight,el.querySelectorAll('button').length]})()`,
			);
		const idle = await rect();
		assert.equal(idle[0], idle[1]);
		assert.equal(idle[2], 1);
		assert.equal(await b.evaluate(`getComputedStyle(document.querySelector('${trigger}')).pointerEvents`), "none");
		assert.equal(await b.evaluate(visible), false);
		await hover();
		assert.deepEqual(await rect(), idle);
		await point(1, 1);
		await waitFor(`!(${visible})`);
		await b.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
		await b.evaluate(`document.querySelector('${trigger}').focus({preventScroll:true});true`);
		await waitFor(visible);
		await b.evaluate(`document.activeElement.blur();true`);
		console.log("PASS: no toolbar or layout shift, one floating trigger on hover and keyboard focus");
		await scroll(wideBlock + " figure");
		await size("Actual size");
		const actual = await get();
		assert.ok(Math.abs(actual.scale - 1) < 0.01 && actual.scroll > actual.column, JSON.stringify(actual));
		assert.ok(await b.evaluate(`document.querySelector('${wideBlock} figure').scrollLeft>0`));
		assert.equal(
			await b.evaluate(
				`document.querySelector('[data-transcript-scroller]').scrollWidth<=document.querySelector('[data-transcript-scroller]').clientWidth`,
			),
			true,
		);
		await size("Fit to width");
		assert.deepEqual(await get(), fit);
		console.log(
			"PASS: native fit, wide diagram at actual size, independent narrow diagram, invalid and text fences",
			fit,
			actual,
		);
		await b.evaluate(`Object.defineProperty(navigator.clipboard,'writeText',{value:async t=>{window.copied=t}});true`);
		await menu();
		await b.click("[data-diagram-copy]");
		await waitFor(`typeof window.copied==='string'`);
		assert.equal(await b.evaluate("window.copied"), wide);
		await waitFor(`!document.querySelector('[data-diagram-copy]')`);
		await b.callBrowser("Browser.setDownloadBehavior", {
			behavior: "allow",
			browserContextId: b.context,
			downloadPath: dir,
		});
		for (const ext of ["svg", "png"]) {
			await menu();
			await b.click("[data-diagram-" + ext + "]");
			const path = resolve(dir, "diagram." + ext);
			for (let i = 0; i < 60 && !existsSync(path); i++) await pause(100);
			assert.ok(existsSync(path), await b.evaluate(`document.body.innerText.slice(-350)`));
			const data = readFileSync(path);
			if (ext === "svg") {
				const raw = data.toString();
				assert.match(raw, /File Viewers/);
				assert.match(raw, /--pele-fg:/);
				assert.doesNotMatch(raw, /<script|<foreignObject|href="https?:/i);
			} else {
				assert.equal(data.toString("ascii", 1, 4), "PNG");
				assert.equal(data.readUInt32BE(16), fit.natural * 2);
				assert.ok(data.length > 10000);
			}
			await waitFor(`!document.querySelector('[data-diagram-copy]')`);
		}
		await b.evaluate(`document.querySelector('${foot} button').click();true`);
		await waitFor(`window.copied===${JSON.stringify(demo)}`);
		console.log("PASS: source and answer copy, themed SVG and full-resolution PNG downloads");
		await scroll(wideBlock + " figure");
		await b.click(wideBlock + " figure svg");
		await waitFor(`document.querySelector('[data-diagram-full] img')?.naturalWidth===${fit.natural}`);
		await pause(400);
		await b.click("[data-diagram-zoom]");
		await waitFor(`!!document.querySelector('[data-diagram-full] [data-zoomed]')`);
		await pause(350);
		const viewer = "[data-diagram-full] img";
		const before = await b.box(viewer);
		const mouse = (type, dx, buttons) =>
			b.call("Input.dispatchMouseEvent", {
				type,
				x: before.x + before.width / 2 + dx,
				y: before.y + before.height / 2,
				buttons,
				button: "left",
				clickCount: 1,
			});
		await mouse("mousePressed", 0, 1);
		await mouse("mouseMoved", 80, 1);
		await mouse("mouseReleased", 80, 0);
		await pause(350);
		assert.ok((await b.box(viewer)).x > before.x + 30, "pan the zoomed diagram");
		await b.click("[data-diagram-close]");
		await waitFor(`!document.querySelector('[data-diagram-full]')`);
		console.log("PASS: native full-screen viewer, zoom, drag to pan and close");
		// A modified drawing must not turn into a standalone active document.
		await b.evaluate(
			`(()=>{const svg=document.querySelector('${wideBlock} figure svg');svg.setAttribute('onload','');return true})()`,
		);
		await menu();
		await b.click("[data-diagram-svg]");
		await waitFor(`document.querySelector('${wideBlock} [role=status]')?.textContent==='Download failed'`);
		await b.evaluate(`document.querySelector('${wideBlock} figure svg').removeAttribute('onload');true`);
		await b.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
		await b.size({ width: 390, height: 844, phone: true });
		await pause(650);
		const mobile = await get();
		assert.ok(mobile.column <= 390 && mobile.width <= mobile.column + 1);
		await scroll(wideBlock + " figure");
		await waitFor(visible);
		await size("Actual size", true);
		assert.equal((await get()).scale, 1);
		await scroll(trigger);
		await menu(true);
		await b.click("[data-diagram-expand]");
		await waitFor(`document.querySelector('[data-diagram-full] img')?.naturalWidth>0`);
		await pause(350);
		await b.call("Input.dispatchKeyEvent", {
			type: "keyDown",
			key: "Escape",
			code: "Escape",
			windowsVirtualKeyCode: 27,
		});
		await waitFor(`!document.querySelector('[data-diagram-full]')`);
		console.log("PASS: refusal of changed unsafe SVG, actual size, dark mode, full screen and Escape at 390px");
	}
	assert.deepEqual(b.errors, []);
} finally {
	await page.close(ctx);
	rmSync(dir, { recursive: true, force: true });
}
