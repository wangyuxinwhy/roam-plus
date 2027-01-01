import assert from "node:assert/strict";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { BACKGROUND_CONTEXT as ctx, LocaleChoice } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

// Run from markdown-plus/. The root install candidate excludes the optional Glossary.
const source = process.env.MD_SOURCE ?? "plugin";
assert.ok(source === "plugin" || source === "candidate", "MD_SOURCE must be plugin or candidate");

// Expectations independent of the manifests and PluginTexts: English, Simplified and Traditional Chinese.
const words = {
	"edic.markdown": [
		["Markdown+", "Preview files, media, links and Things in chat."],
		["Markdown+", "在回答中预览文件、图片、音频、链接和 Things。"],
		["Markdown+", "在回答中預覽檔案、圖片、音訊、連結和 Things。"],
	],
	"edic.glossary": [
		["Glossary", "Look up terms in chat answers and edit their definitions."],
		["术语库", "在回答中查看术语释义并编辑词条。"],
		["術語庫", "在回答中查看術語解釋並編輯詞條。"],
	],
};
const names = Object.keys(words).filter((name) => source === "plugin" || name !== "edic.glossary").sort();

// SDK-tested plugins are required: their list subtitle says “Required”, not the description.
// Read the title on the list and follow each real link to check the description in its header.
function list() {
	const links = document.querySelectorAll('[data-chrome-plugins-list] a[href*="/-/plugin/edic."]');
	return [...links]
		.map((a) => {
			const name = new URL(a.href).pathname.split("/").at(-1);
			// Stock 1.12 ValueRow: optional icon, label lines (title, status), trailing control.
			const label = a.querySelector(":scope > span:nth-last-child(2) > span:first-child");
			return [name, label?.innerText];
		})
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function detail() {
	const heading = document.querySelector("[data-chrome-plugin-view] h2");
	return [location.pathname.split("/").at(-1), heading?.innerText, heading?.nextElementSibling?.innerText];
}

const page = await openPage({
	plugins: [resolve(source)],
	as: owner,
	viewport: DESKTOP,
	ownServer: "Change only this test owner's language preference",
}, ctx);
try {
	const b = page.browser;
	async function expectPage(locale, read, expected) {
		const expression = `[document.documentElement.lang, (${read})()]`;
		const wanted = [locale, expected];
		const deadline = Date.now() + 15_000;
		let seen;
		do {
			seen = await b.evaluate(expression);
			if (isDeepStrictEqual(seen, wanted)) return;
			await delay(50);
		} while (Date.now() < deadline);
		assert.deepEqual(seen, wanted);
	}

	await page.open("/?app=pi.chrome.plugins");
	// French is offered by stock Pi Roam, but not by Markdown+: require a French page with English rows.
	for (const [locale, column] of Object.entries({ en: 0, "zh-Hans": 1, "zh-Hant": 2, fr: 0 })) {
		await page.server.host.root(
			async (c) => (await c.get(LocaleChoice, {})).choose(locale, c),
			ctx,
			{ principal: page.as },
		);
		const rows = names.map((name) => {
			const [label, description] = words[name][column];
			return [name, name === "edic.markdown" ? label : `Markdown+ · ${label}`, description];
		});
		const titles = rows.map(([name, title]) => [name, title]);
		await expectPage(locale, list, titles);
		for (const row of rows) {
			const selector = `[data-chrome-plugins-list] a[href*="/-/plugin/${row[0]}?"]`;
			await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
			await expectPage(locale, detail, row);
			await b.evaluate(`document.querySelector('[data-chrome-plugin-up]').click()`);
			await expectPage(locale, list, titles);
		}
		assert.deepEqual(b.errors, []);
		console.log(`PASS: ${source} · ${locale} · ${rows.length} Markdown+ plugin titles and descriptions`);
	}
} finally {
	await page.close(ctx);
}
