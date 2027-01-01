import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Browser, OpenedPage } from "@earendil-works/pi-roam/v1/testing";

// Never let a direct `node --test` discover the system Chrome.
assert.match(process.env.TMPDIR ?? "", /^\/private\/tmp\/lt-page-\w+$/, "Use npm run test:page");
assert.equal(process.env.HOME, `${process.env.TMPDIR}/home`);
assert(process.env.CHROMIUM_BIN?.endsWith("/chrome-headless-shell-mac-arm64/chrome-headless-shell"));
const { openPage, owner, targetPath, TEST_MODEL_PROVIDER, testModelProvider, DESKTOP, PHONE } = await import(
	"@earendil-works/pi-roam/v1/testing"
);

export { context, DESKTOP, PHONE };

export function open() {
	return openPage(
		{ plugins: [TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "installs and removes a plugin" },
		context,
	);
}

export const theme = '[data-preference-choice="pi.chrome.theme"]';
export const fontsRow = "button[data-lt=fonts]";

// Use the host's account menu. On a phone the section list is replaced by the selected page.
export async function openPreferences(b: Browser, legacy = false) {
	await b.click("[data-account]");
	await b.wait("document.querySelector('[data-me-section=preferences]')");
	// Both old entry points serve as positive controls before the hot upgrade.
	assert.equal(await b.evaluate("document.querySelectorAll('[data-me-section=typography]').length"), legacy ? 1 : 0);
	if (!legacy) {
		const sections = await b.evaluate<string[]>(
			`Array.from(document.querySelectorAll('[data-me-section]'), e => e.textContent.trim())`,
		);
		assert(!sections.includes("Fonts") && !sections.includes("字体"), `Duplicate Fonts entry: ${sections}`);
	}
	await b.click("[data-me-section=preferences]");
	await b.wait(`document.querySelector('[data-preferences] [data-preference-choice="pi.chrome.language"]')`);
	// The 0.1.0 source has a separate group; the new row must share Appearance with Theme.
	if (!legacy) await b.wait(`document.querySelector('[data-preferences] ${fontsRow}')`);
	assert.equal(
		await b.evaluate(
			`document.querySelectorAll('[data-preference-group=Fonts], [data-preference-group=字体]').length`,
		),
		legacy ? 1 : 0,
	);
	if (legacy) return;
	assert.equal(await b.evaluate(`document.querySelectorAll('${fontsRow}').length`), 1);
	assert.equal(
		await b.evaluate(`document.querySelector('${fontsRow}').closest('[data-preference-group]')
			.querySelector('${theme}') !== null`),
		true,
		"Fonts must be in the same Appearance group as Theme",
	);
	assert.equal(await b.evaluate("!document.querySelector('[data-lt-studio]')?.checkVisibility()"), true);
}

export async function openStudio(b: Browser) {
	await b.click(fontsRow);
	await b.wait("document.querySelector('[data-lt-studio=overview]')?.checkVisibility()");
	await b.settled("[data-sheet-frame]");
}

export async function closeStudio(b: Browser) {
	await b.click("[data-sheet-frame] [data-sheet-close]");
	await b.wait("!document.querySelector('[data-lt-studio]')");
}

export async function openFonts(b: Browser) {
	await openPreferences(b);
	await openStudio(b);
}

export async function openRole(b: Browser, role: string) {
	await b.click(`button[data-lt=role-${role}]`);
	await b.wait(`document.querySelector('[data-lt-studio=role-${role}]')?.checkVisibility()`);
}

export async function openLayout(b: Browser) {
	await b.click("button[data-lt=layout]");
	await b.wait("document.querySelector('[data-lt-studio=layout]')?.checkVisibility()");
}

export async function backToOverview(b: Browser) {
	await b.click("button[data-lt=back]");
	await b.wait("document.querySelector('[data-lt-studio=overview]')?.checkVisibility()");
}

export async function resetAll(b: Browser) {
	await b.click("button[data-lt=reset]:enabled");
	await b.wait("document.querySelector('[data-lt-confirm=reset] [data-things-confirm-go]')?.checkVisibility()");
	await b.click("[data-lt-confirm=reset] [data-things-confirm-go]");
	await b.wait("!document.querySelector('[data-lt-confirm=reset]')");
}

export async function assertDefaults(b: Browser) {
	await b.wait("document.querySelector('[data-lt-studio=overview]')?.checkVisibility()");
	for (const role of ["code", "chat", "docs", "ui"]) {
		assert.match(await b.text(`[data-lt-value=${role}]`), /^Pi Roam (default|默认)$/);
	}
}

export const docs = "[data-markdown-documents-text]";
export const chat = "[data-transcript-markdown]";
const markdown = "Reading 你好\n\n`sample123中`\n\n```js\nconst welcome = 1; // 中文注释\n```";

export async function examples({ server, as }: OpenedPage) {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(server, { workspace: pi, by: as, script: [markdown] }, context);
	const by = { kind: as.kind, person: as.person };
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Typography 字体",
				input: { model: { provider, model: "faux-1" as ModelId, thinking: "off" }, location: null },
				by,
			},
			ctx,
		);
		const { thing } = await makeThing(
			things,
			DocumentKind,
			{ workspace, name: "Reading 阅读", input: { markdown }, by },
			ctx,
		);
		return {
			document: targetPath([pi, workspace], { kind: "thing", workspace, thing }),
			session: targetPath([pi, workspace], { kind: "workspace", workspace }),
		};
	}, context);
}

// A computed stack alone doesn't say which face painted the inline code.
export async function renderedFonts(b: Browser, selector: string) {
	await b.evaluate("document.fonts.ready.then(() => true)");
	await b.call("DOM.enable");
	await b.call("CSS.enable");
	const { root } = (await b.call("DOM.getDocument")) as { root: { nodeId: number } };
	// Include token spans inside a highlighted block, not just direct text nodes.
	const { nodeIds } = (await b.call("DOM.querySelectorAll", {
		nodeId: root.nodeId,
		selector: `${selector}, ${selector} *`,
	})) as { nodeIds: number[] };
	const painted = new Set<string>();
	for (const nodeId of nodeIds) {
		const { fonts } = (await b.call("CSS.getPlatformFontsForNode", { nodeId })) as {
			fonts: { familyName: string; glyphCount: number }[];
		};
		for (const font of fonts) if (font.glyphCount > 0) painted.add(font.familyName);
	}
	assert(painted.size, `No painted glyphs for ${selector}`);
	return [...painted].sort();
}
