import assert from "node:assert/strict";
import { cp, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import {
	assertDefaults,
	backToOverview,
	chat,
	closeStudio,
	context,
	DESKTOP,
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
	theme,
} from "./page-fixture.ts";

const root = fileURLToPath(new URL("../", import.meta.url));

it(
	"owner inherits, edits live stacks instantaneously, undoes, pauses, resumes and resets across real documents and chat",
	{ timeout: 85_000 },
	async () => {
		const page = await open();
		const b = page.browser;
		try {
			const paths = await examples(page);
			const settings = async () => {
				await page.open(paths.document);
				await openFonts(b);
			};
			const pickCustom = async (role: string, text: string) => {
				await openRole(b, role);
				await b.type(`input[data-lt=search-${role}]`, text);
				await b.click("[data-lt-option=custom]");
				await b.wait(
					`document.querySelector('[data-lt=current-${role}]')?.textContent?.trim() === ${JSON.stringify(text)}`,
				);
			};
			const preview = async (key: string, name: string) => {
				const selector = `.lt-preview[data-sample=${key}]`;
				await b.wait(`document.querySelector('${selector}')?.checkVisibility()`);
				assert((await family(selector)).includes(name));
			};
			const active = (role: string) => b.wait(`document.documentElement.matches('[data-lt-active~=${role}]')`);
			const inherited = () => b.wait("!document.documentElement.dataset.ltActive");
			const family = (selector: string) =>
				b.evaluate<string>(`getComputedStyle(document.querySelector('${selector}')).fontFamily`);
			const styles = async (scope: string) => {
				await b.wait(`document.querySelector('${scope} pre code') && document.querySelector('${scope} p code')`);
				return b.evaluate(`['body', '${scope} p', '${scope} p code', '${scope} pre code'].map((selector, index) => {
				const s = getComputedStyle(document.querySelector(selector));
				return [index < 2 ? s.fontFamily : null, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing];
			})`);
			};
			const checkCode = async (scope: string) => {
				for (const selector of ["p code", "pre code"]) {
					assert.match(
						await family(`${scope} ${selector}`),
						/^"Eidetic Missing 723", "?Menlo"?, "PingFang SC", "Niphra Mono",/,
					);
				}
				assert.deepEqual(await renderedFonts(b, `${scope} p code`), ["Menlo", "PingFang SC"]);
			};

			await page.open(paths.session);
			await b.type("[data-message]", "Show a code example");
			await b.enter();
			const originalChat = await styles(chat);
			await page.open(paths.document);
			const originalDocs = await styles(docs);
			const block = `${docs} pre code`;
			const native = await family(block);

			// Use the test server's private plugin directory, not a root containing the host's node_modules.
			const copy = join(page.server.userRoot, "roam-typography");
			await cp(root, copy, {
				recursive: true,
				filter: (path) => !["node_modules", "test"].includes(basename(path)),
			});
			assert.equal((await page.server.apply(context)).stopped, undefined);
			await openPreferences(b);
			await inherited();
			assert.deepEqual(await styles(docs), originalDocs);
			assert.equal(await family(block), native);
			assert.match(await b.text(`${fontsRow} .lt-entry-value`), /^Pi Roam (default|默认)$/);

			// Open studio: no saved names, no bundled fonts — generic family applies immediately and can be undone.
			await openStudio(b);
			await assertDefaults(b);
			await b.click("[data-lt=stage-docs]");
			await b.wait("document.querySelector('[data-lt-stage] [data-sample=docs]') !== null");
			await b.click("[data-lt=stage-chat]");
			await openRole(b, "code");
			await b.click("[data-lt-option=name][data-family=monospace]");
			await preview("code", "monospace");
			await active("code");
			assert.equal(await family(block), "monospace");
			assert.deepEqual(await styles(docs), originalDocs);

			// Session undo restores the opening snapshot cleanly.
			await backToOverview(b);
			await b.wait("document.querySelector('button[data-lt=undo]:enabled') !== null");
			await b.click("button[data-lt=undo]");
			await inherited();
			await assertDefaults(b);
			assert.equal(await family(block), native);

			// Close studio and verify an adjacent native preference still changes independently.
			await closeStudio(b);
			await b.click(theme);
			await b.click("[data-pick-option=dark]");
			await b.wait("document.documentElement.dataset.colorScheme === 'dark'");
			await b.click(theme);
			await b.click("[data-pick-option=system]");
			await b.wait("!document.documentElement.dataset.colorScheme");

			// Pick a custom primary and build an ordered fallback chain with multi-add + reorder.
			await openStudio(b);
			await pickCustom("code", "Example Typewriter");
			await preview("code", "Example Typewriter");
			await active("code");
			assert.equal(await family(block), `"Example Typewriter", ${native}`);
			assert.deepEqual(await styles(docs), originalDocs);

			const first = "Eidetic Missing 723";
			await b.type("input[data-lt=search-code]", first);
			await b.click("[data-lt-option=custom]");
			await b.type("input[data-lt=add-fallback-code]", "PingFang SC, Menlo");
			await b.click("button[data-lt=fallback-add]");
			await b.wait("document.querySelectorAll('ol[data-lt=fallbacks-code] li').length === 2");
			// Reorder Menlo above PingFang SC using the Up arrow button on the second item.
			await b.click("ol[data-lt=fallbacks-code] li:nth-child(2) button[data-lt=fallback-up]");
			await b.wait(`/Menlo"?, "PingFang SC"/.test(getComputedStyle(document.querySelector('${block}')).fontFamily)`);
			await preview("code", "PingFang SC");
			assert.deepEqual(await styles(docs), originalDocs);
			await checkCode(docs);

			// Verify meaningful summary on Preferences → Appearance row and persistence across reload.
			await backToOverview(b);
			await closeStudio(b);
			assert.match(await b.text(`${fontsRow} .lt-entry-value`), /^(Code|代码) · Eidetic Missing 723$/);
			await b.click("[data-me-close]");
			await b.wait("!document.querySelector('[data-me]')");
			await b.reload();
			await openFonts(b);
			await active("code");
			assert.match(await b.text("[data-lt-value=code]"), /Eidetic Missing 723/);
			await openRole(b, "code");
			const order = await b.evaluate<string[]>(
				`Array.from(document.querySelectorAll('ol[data-lt=fallbacks-code] li'), e => e.dataset.fallbackName)`,
			);
			assert.deepEqual(order, ["Menlo", "PingFang SC"]);
			await backToOverview(b);
			assert.deepEqual(await styles(docs), originalDocs);
			await checkCode(docs);

			// Pause via native SwitchRow; editing another role while paused must not re-enable custom fonts.
			await b.click("[data-lt=toggle]");
			await inherited();
			assert.equal(await family(block), native);
			await b.wait("document.querySelector('[data-lt-paused]') !== null");
			// Simulate a new host mono token while paused, not a cached restoration.
			await b.evaluate(
				`document.documentElement.style.setProperty('--primitive-font-family-mono', 'Courier, monospace')`,
			);
			assert.equal(await family(block), "Courier, monospace");
			await b.evaluate(`document.documentElement.style.removeProperty('--primitive-font-family-mono')`);
			await pickCustom("ui", "Verdana");
			await backToOverview(b);
			await inherited();
			await b.click("[data-lt=toggle]");
			await active("ui");
			assert.match(await family("body"), /^"?Verdana"?,/);

			// Reset single role via Use default button.
			await openRole(b, "ui");
			await b.click("button[data-lt=role-default]:enabled");
			await b.wait("document.documentElement.dataset.ltActive === 'code'");
			await active("code");
			await checkCode(docs);

			await page.open(paths.session);
			await active("code");
			assert.deepEqual(await styles(chat), originalChat);
			await checkCode(chat);

			await settings();
			for (const [role, name] of Object.entries({ ui: "Arial", chat: "Verdana", docs: "Georgia" })) {
				await pickCustom(role, name);
				await preview(role, name);
				await backToOverview(b);
			}
			// Also test Layout subview chips (no native <select>).
			await openLayout(b);
			assert.equal(await b.evaluate("document.querySelectorAll('[data-lt-studio] select').length"), 0);
			await b.click("button[data-lt='size-17']");
			await b.wait("document.documentElement.matches('[data-lt-active~=size]')");
			await b.click("button[data-lt=layout-reset]:enabled");
			await b.wait("!document.documentElement.matches('[data-lt-active~=size]')");
			await backToOverview(b);

			await active("docs");
			await styles(docs);
			assert.match(await family("body"), /^"?Arial"?,/);
			assert.match(await family(`${docs} p`), /^"?Georgia"?,/);
			await checkCode(docs);
			await page.open(paths.session);
			await active("chat");
			await styles(chat);
			assert.match(await family(`${chat} p`), /^"?Verdana"?,/);
			assert.match(await family("[data-message]"), /^"?Verdana"?,/);
			await checkCode(chat);

			// Phone layout checks: no horizontal overflow on overview, role subview, or layout subview.
			await b.size(PHONE);
			await b.wait("document.querySelector('[data-top-bar=phone]')");
			await openFonts(b);
			const checkNoOverflow = async () => {
				assert(
					await b.evaluate(
						"(() => { const e = document.querySelector('[data-lt-studio]'); return e && e.clientWidth > 0 && e.scrollWidth <= e.clientWidth + 1; })()",
					),
				);
			};
			await checkNoOverflow();
			await openRole(b, "code");
			await checkNoOverflow();
			await backToOverview(b);
			await openLayout(b);
			await checkNoOverflow();
			await backToOverview(b);

			// Restore all defaults via ConfirmPopover.
			await resetAll(b);
			await inherited();
			await b.size(DESKTOP);
			await settings();
			await inherited();
			assert.deepEqual(await styles(docs), originalDocs);
			assert.equal(await family(block), native);

			// Unload while active and verify cleanup on the same live document.
			await pickCustom("code", "Example Typewriter");
			await active("code");
			assert.equal(await family(block), `"Example Typewriter", ${native}`);
			const started = await b.evaluate("performance.timeOrigin");
			await rm(copy, { recursive: true });
			assert.equal((await page.server.apply(context)).stopped, undefined);
			await inherited();
			assert.equal(await b.evaluate("performance.timeOrigin"), started);
			assert.equal(await b.evaluate("document.documentElement.style.getPropertyValue('--lt-code')"), "");
			assert.equal(await family(block), native);
			assert.deepEqual(b.errors, []);
		} finally {
			await page.close(context);
		}
	},
);

it(
	"localizes Plugins list title and description across languages and falls back to English when disabled",
	{ timeout: 85_000 },
	async () => {
		const page = await open();
		const b = page.browser;
		try {
			const copy = join(page.server.userRoot, "roam-typography");
			await cp(root, copy, {
				recursive: true,
				filter: (path) => !["node_modules", "test"].includes(basename(path)),
			});
			assert.equal((await page.server.apply(context)).stopped, undefined);

			const client = await page.server.client(page.as, context);
			const lang = await client.hold(MyPreferences, { key: "pi.chrome.language" }, context);
			await until(lang.state, (s) => s.kind === "live", context);
			const setLanguage = (value: string | null) => lang.set({ version: 1, value }, context);

			const row = '[data-chrome-plugin="roam-typography"]';
			const readRow = () =>
				b.evaluate<{ text: string; state: string | null }>(
					`(() => {
						const el = document.querySelector('${row}');
						const host = el?.closest('li') ?? el;
						return { text: host?.textContent?.trim() ?? '', state: el?.getAttribute('data-chrome-plugin-state') ?? null };
					})()`,
				);
			const expectWords = async (step: string, title: string, description: string, state = "loaded") => {
				const deadline = Date.now() + 15_000;
				let actual = await readRow();
				while (
					Date.now() < deadline &&
					!(actual.state === state && actual.text.includes(title) && actual.text.includes(description))
				) {
					await new Promise((resolve) => setTimeout(resolve, 100));
					actual = await readRow();
				}
				assert(
					actual.state === state && actual.text.includes(title) && actual.text.includes(description),
					`[${step}] expected (${state}, "${title}", "${description}"), got (${actual.state}, ${JSON.stringify(actual.text)})`,
				);
			};

			await setLanguage("en");
			await page.open("/?app=pi.chrome.plugins");
			await b.wait(`document.querySelector('[data-chrome-plugins]') && document.querySelector('${row}')`);
			await expectWords("en", "Typography", "Customize fonts and spacing.");

			await setLanguage("zh-Hans");
			await expectWords("zh-Hans", "字体排版", "自定义字体和间距。");

			await setLanguage("zh-Hant");
			await expectWords("zh-Hant", "字體排版", "自訂字體與間距。");

			// Unsupported locale falls back to English plugin.json metadata.
			await setLanguage("ja");
			await expectWords("ja", "Typography", "Customize fonts and spacing.");

			// Disabling the plugin unloads its web PluginTexts facet, so the Plugins list falls back to English.
			await setLanguage("zh-Hans");
			await expectWords("zh-Hans-before-off", "字体排版", "自定义字体和间距。");
			const toggleSwitch = async () => {
				const clicked = await b.evaluate<boolean>(
					`(() => {
						const el = document.querySelector('${row}');
						const sw = el?.matches('[role=switch]') ? el : (el?.closest('li') ?? el)?.querySelector('[role=switch]');
						if (!(sw instanceof HTMLElement)) return false;
						sw.click();
						return true;
					})()`,
				);
				assert.equal(clicked, true, "Plugin switch control not found");
			};
			await toggleSwitch();
			await expectWords("zh-Hans-off", "Typography", "Customize fonts and spacing.", "off");

			// Re-enabling restores zh-Hans title and description.
			await toggleSwitch();
			await expectWords("zh-Hans-on", "字体排版", "自定义字体和间距。", "loaded");
			await lang.release();
			await client.close(context);
			assert.deepEqual(b.errors, []);
		} finally {
			await page.close(context);
		}
	},
);
