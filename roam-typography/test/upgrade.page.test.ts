// Only run via run-page.mjs --upgrade. Both packages are local snapshots in its private TMPDIR.
import assert from "node:assert/strict";
import { rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import {
	assertDefaults,
	backToOverview,
	chat,
	closeStudio,
	context,
	docs,
	examples,
	fontsRow,
	open,
	openFonts,
	openLayout,
	openPreferences,
	openRole,
	openStudio,
	PHONE,
	renderedFonts,
	resetAll,
} from "./page-fixture.ts";

const draft = "Draft 草稿";

async function measure(page: OpenedPage, paths: Awaited<ReturnType<typeof examples>>, old: boolean) {
	const b = page.browser;
	const active = old
		? "document.documentElement.dataset.localTypography"
		: "document.documentElement.dataset.ltActive";
	const result: Record<string, { stack: string; metrics: string; faces: string[] }> = {};
	async function read(key: string, selector: string) {
		const faces = await renderedFonts(b, selector);
		const { stack, metrics } = await b.evaluate<{ stack: string; metrics: string }>(`(() => {
			const s = getComputedStyle(document.querySelector('${selector}'));
			return { stack: s.fontFamily, metrics: [s.fontSize, s.lineHeight, s.letterSpacing, s.fontWeight].join(' ') };
		})()`);
		result[key] = { stack, metrics, faces };
	}
	async function markdown(key: string, scope: string) {
		await b.wait(`${active} && document.querySelector('${scope} pre code')?.textContent.includes('中文注释')`);
		await read(key, `${scope} p:first-of-type`);
		await read(`${key}Inline`, `${scope} p code`);
		await read(`${key}Block`, `${scope} pre code`);
	}
	await page.open(paths.document);
	await markdown("docs", docs);
	// Identify the bilingual workspace title in the host sidebar, not a plugin preview.
	await b.evaluate(`(() => {
		const title = [...document.querySelectorAll('body *')].find(e => e.childElementCount === 0 &&
			e.textContent === 'Typography 字体' && e.getBoundingClientRect().width);
		if (!title) throw Error('No visible synthetic workspace title');
		title.dataset.upgradeTitle = '';
	})()`);
	await read("ui", "[data-upgrade-title]");
	await page.open(paths.session);
	if (old) {
		await b.type("[data-message]", "Example 示例");
		await b.enter();
	}
	await markdown("chat", chat);
	await read("user", "[data-transcript-user=own] p");
	if (!(await b.text("[data-message]"))) await b.type("[data-message]", draft);
	assert.equal(await b.text("[data-message]"), draft);
	await read("composer", "[data-message]");
	return result;
}

it("restore 0.1.0 appearance in Preferences Studio; reset stays reset", { timeout: 85_000 }, async () => {
	const page = await open();
	const b = page.browser;
	const plugin = join(page.server.userRoot, "roam-typography");
	async function install(copy: string) {
		await rename(join(tmpdir(), copy), plugin);
		assert.equal((await page.server.apply(context)).stopped, undefined);
	}
	const inherited = async () => {
		await assertDefaults(b);
		assert(
			await b.evaluate(
				`!document.documentElement.dataset.ltActive && !document.documentElement.dataset.localTypography`,
			),
		);
	};
	try {
		const paths = await examples(page);
		await install("legacy");
		const before = await measure(page, paths, true);
		await openPreferences(b, true);
		await b.click("[data-me-close]");
		await b.wait("!document.querySelector('[data-me]')");
		await rm(plugin, { recursive: true });
		await install("candidate");
		// The browser receives the hot update after the server applies it. Wait for the old hold to unload.
		await b.wait("!document.documentElement.dataset.localTypography");
		await openFonts(b);
		await inherited();
		const label = await b.text("[data-lt=import]:enabled");
		assert.match(label, /^(恢复升级前的外观|Restore pre-upgrade appearance)$/);
		await b.click("[data-lt=import]");
		await b.wait("document.documentElement.matches('[data-lt-active~=code]')");
		const after = await measure(page, paths, false);
		await openPreferences(b);
		assert.equal(await b.text(`${fontsRow} .lt-entry-value`), "Courier Prime Code · Montserrat Variable");
		await openStudio(b);
		assert(await b.evaluate("document.querySelector('[data-lt=import]') === null"));

		assert.deepEqual(after, before);
		console.table(after, ["metrics", "faces"]);

		// Overview displays both primary and secondary fallback visibility.
		assert.match(await b.text("[data-lt-value=code]"), /Courier Prime Code/);
		assert.match(await b.text("[data-lt-value=chat]"), /Montserrat Variable.*\+LXGW WenKai GB Screen/);

		// Open Code role subview: check 7 fallbacks, test live hover preview (does not touch live document),
		// then click Montserrat Variable for instant save preserving all 7 imported fallbacks.
		const option = (name: string) => `[data-lt-option=name][data-family="${name}"]`;
		const family = (selector: string) => `getComputedStyle(document.querySelector('${selector}')).fontFamily`;
		const sample = family(".lt-preview[data-sample=code]");
		await openRole(b, "code");
		assert.equal(await b.text("[data-lt=current-code]"), "Courier Prime Code");
		const rest = await b.evaluate<string[]>(
			`Array.from(document.querySelectorAll('ol[data-lt=fallbacks-code] li'), e => e.dataset.fallbackName)`,
		);
		assert.equal(rest.length, 7);

		// Hovering a candidate updates the focused preview without modifying the live page.
		const hoverTarget = option("Source Code Pro Variable");
		const hoverBox = await b.box(hoverTarget);
		await b.call("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x: hoverBox.x + hoverBox.width / 2,
			y: hoverBox.y + hoverBox.height / 2,
		});
		await b.wait(`${sample}.startsWith('"Source Code Pro Variable"')`);
		assert.equal(await b.evaluate(family(`${chat} p code`)), before.chatInline.stack);

		// Picking Montserrat Variable saves immediately while keeping all seven imported fallbacks intact.
		await b.click(option("Montserrat Variable"));
		await b.wait(`${family(`${chat} p code`)}.startsWith('"Montserrat Variable"')`);
		const changed = await measure(page, paths, false);
		for (const key of ["ui", "user", "docs", "chat", "composer"]) assert.deepEqual(changed[key], before[key]);
		for (const key of ["docsInline", "docsBlock", "chatInline", "chatBlock"]) {
			assert.equal(changed[key].metrics, before[key].metrics);
			assert.equal(changed[key].stack, before[key].stack.replace('"Courier Prime Code"', '"Montserrat Variable"'));
		}

		// Phone drawer: search inline, navigate with keyboard (ArrowDown/ArrowUp + Enter), verify inline layout.
		await b.size(PHONE);
		await b.wait("document.querySelector('[data-top-bar=phone]')");
		await openFonts(b);
		await openRole(b, "code");
		assert.equal(await b.text("[data-lt=current-code]"), "Montserrat Variable");
		const phoneRest = await b.evaluate<string[]>(
			`Array.from(document.querySelectorAll('ol[data-lt=fallbacks-code] li'), e => e.dataset.fallbackName)`,
		);
		assert.deepEqual(phoneRest, rest);

		await b.type("input[data-lt=search-code]", "Source");
		const source = option("Source Code Pro Variable");
		await b.settled(source);
		const box = await b.box(source);
		assert(box.x >= 0 && box.x + box.width <= PHONE.width && box.y >= 0 && box.y + box.height <= PHONE.height);
		for (const key of ["ArrowDown", "ArrowUp"]) {
			for (const type of ["keyDown", "keyUp"]) await b.call("Input.dispatchKeyEvent", { type, key, code: key });
			const expected = key === "ArrowDown" ? option("Source Code Pro") : source;
			assert(await b.evaluate(`document.querySelector('${expected}').hasAttribute('data-highlighted')`), key);
		}
		await b.enter();
		await b.wait(`${family(`${chat} p code`)}.startsWith('"Source Code Pro Variable"')`);
		assert.equal(await b.text("[data-lt=current-code]"), "Source Code Pro Variable");

		// Reset code role via default option; legacy code block metrics can be cleared independently in Layout.
		await b.click("[data-lt-option=default]");
		await b.wait("document.documentElement.matches('[data-lt-active~=chat]:not([data-lt-active~=code])')");
		assert.match(await b.text("[data-lt=current-code]"), /^Pi Roam (default|默认)$/);
		await backToOverview(b);
		await openLayout(b);
		await b.wait("document.querySelector('[data-lt=legacy-block]') !== null");
		await b.click("button[data-lt=clear-block]");
		await b.wait("!document.documentElement.matches('[data-lt-active~=block]')");
		await backToOverview(b);

		// Restore all defaults via ConfirmPopover; reopen and verify import offer stays gone.
		await resetAll(b);
		await b.wait("!document.documentElement.dataset.ltActive");
		await closeStudio(b);
		await b.click("[data-me-back]");
		await b.click("[data-me-close]");
		await b.wait("!document.querySelector('[data-me]')");
		await openFonts(b);
		await inherited();
		assert(await b.evaluate("document.querySelector('[data-lt=import]') === null"));
		assert.deepEqual(b.errors, []);
	} finally {
		await page.close(context);
	}
});
