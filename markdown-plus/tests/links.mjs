import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, uuidv7, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	openPage,
	owner,
	person,
	DESKTOP,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { request as github } from "../plugin/core/links-github/resource.ts";
import { Titles as GitHubTitles } from "../plugin/core/links-github/titles.ts";
import { request as feishu } from "../plugin/core/links-feishu/resource.ts";
import { Titles as FeishuTitles } from "../plugin/core/links-feishu/titles.ts";
import { LinkProviders } from "../plugin/core/links/contract.web.ts";
import { https } from "../plugin/core/links/spec.ts";

assert.equal(LinkProviders.name, "edic.markdown.link-providers");
assert.equal(GitHubTitles.name, "edic.markdown.github-titles");
assert.equal(FeishuTitles.name, "edic.markdown.feishu-titles");

const pr = "https://github.com/demo/project/pull/42";
const doc = "https://team.feishu.cn/docx/Example123";
for (const url of [
	pr.replace("github.com", "github.com.invalid"),
	pr.replace("github.com", "github.com@evil.example"),
	pr.replace("42", "0"),
	pr + "/files",
	pr.replace("pull", "search"),
	pr.replace("https", "http"),
])
	assert.equal(github(url), undefined);
for (const url of [
	doc.replace("feishu.cn", "notfeishu.cn"),
	doc.replace("feishu.cn", "feishu.cn.example"),
	doc + "/x",
	doc.replace("docx", "other"),
])
	assert.equal(feishu(url), undefined);
for (const url of [
	"http://foo",
	"https://foo:3333",
	"https://a:b@foo",
	"javascript:alert(1)",
	"https://a\\b",
	"//missing",
	"file:///tmp",
])
	assert.equal(https(url), undefined);
assert.equal(github(pr + "?t=1#L123").args[3], "repos/demo/project/pulls/42");
assert.equal(github("https://github.com/demo/project/commit/0cba202").args[3], "repos/demo/project/commits/0cba202");
assert.equal(feishu(doc + "?q=sensitive").args.at(-1), doc);
assert.equal(feishu(doc).title({ ok: true, identity: "bot", data: { title: "bot" } }), undefined);
console.log("PASS: HTTPS and resource boundaries, fixed CLI arguments, no query/fragment forwarding");

// Never touch a real binding, credential or service. CLI fixtures are local, silent shell scripts.
const oldHome = process.env.HOME;
const home = await mkdtemp(join(tmpdir(), "md-links-"));
process.env.HOME = home;
const dir = join(home, ".config", "pi-roam-md-plus");
const demo = [
	`An [authored **description**](${pr}#review) and [文档](${doc}).`,
	pr,
	doc,
	`<LinkCard url="${pr}" />`,
	`<LinkCard url="${doc}" label="My document" />`,
	"[Unrelated](https://example.org/path)",
	"`" + pr + "`",
	'<LinkCard url="https://example.org/resource" label="Fallback" />',
	"https://github.com/other/private/issues/123",
].join("\n\n");
let page;
try {
	await mkdir(dir, { recursive: true });
	page = await openPage({ plugins: [TEST_MODEL_PROVIDER, resolve("plugin/core")], as: owner, viewport: DESKTOP }, ctx);
	const { server, browser: b, as: by } = page;
	const root = (fn) => server.host.root(fn, ctx);
	const pi = await root(async (c) => (await c.get(Things, {})).pi({}, c));
	const provider = await testModelProvider(server, { workspace: pi, by, script: [demo] }, ctx);
	const { workspace } = await root(async (c) =>
		makeWorkspace(
			await c.get(Things, {}),
			SessionWorkspace,
			{
				workspace: pi,
				name: "Links",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: by.person },
			},
			c,
		),
	);
	const path = "/at/w/" + workspace;
	const bind = async (person) => {
		for (const [provider, allowed, answer] of [
			["github", "demo/project", { title: "Resolve links" }],
			["feishu", "team.feishu.cn", { ok: true, identity: "user", data: { title: "应用架构" } }],
		]) {
			const cli = join(home, provider === "github" ? "gh" : "lark-cli");
			await writeFile(cli, `#!/bin/sh\necho "$@" >> "$HOME/invocations"\necho '${JSON.stringify(answer)}'\n`, {
				mode: 0o700,
			});
			await writeFile(join(dir, provider + ".json"), JSON.stringify({ cli, person, allow: [allowed] }), {
				mode: 0o600,
			});
		}
	};
	// Exercise admission directly, without the web component's independent owner check.
	const reader = await person(server, { name: "Reader" }, ctx);
	const lookup = (principal, service, url) =>
		server.host.root(async (c) => (await c.get(service, {})).lookup({ url }, c), ctx, { principal });
	const services = [[GitHubTitles, pr], [FeishuTitles, doc]];
	for (const [service, url] of services) assert.equal(await lookup(by, service, url), "");
	await bind(reader.person);
	for (const [service, url] of services) {
		await assert.rejects(lookup(reader, service, url), { code: "forbidden" });
		assert.equal(await lookup(by, service, url), "");
	}
	console.log("PASS: both Markdown+ remotes default off and reject non-owners even with a matching CLI binding");
	await page.open(path);
	await root(async (c) =>
		(await c.get(SessionControl, { session: sessionOf(workspace) })).send(
			{ requestId: uuidv7(), text: "Smart links", author: by },
			c,
		),
	);
	async function wait(expr) {
		for (let i = 0; i < 130; i++) {
			if (await b.evaluate(expr)) return;
			await new Promise((r) => setTimeout(r, 100));
		}
		assert.fail(
			expr +
				" " +
				(await b.evaluate("document.body.innerText.slice(-650)")) +
				" " +
				JSON.stringify(b.errors).slice(0, 400),
		);
	}
	const inline = `Array.from(document.querySelectorAll('[data-md-link]'))`;
	const cards = `Array.from(document.querySelectorAll('[data-md-link-card]'))`;
	const ready = () =>
		wait(`!!document.querySelector('[data-transcript-answer-foot]') && ${inline}.length===5 && ${cards}.length===2`);
	await ready();
	await new Promise((r) => setTimeout(r, 450));
	assert.deepEqual(await b.evaluate(`${inline}.map(e=>e.textContent)`), [
		"authored description",
		"文档",
		pr,
		doc,
		"https://github.com/other/private/issues/123",
	]);
	assert.equal(await b.evaluate(`${inline}[0].closest('a').href`), pr + "#review");
	assert.ok(
		await b.evaluate(
			`!!${inline}[0].querySelector('strong') && ${inline}.every(el=>!!el.querySelector('svg') && !!el.closest('a') && !el.querySelector('a'))`,
		),
	);
	assert.equal(
		await b.evaluate(`document.querySelector('a[href="https://example.org/resource"]').textContent`),
		"Fallback",
	);
	// Check the decorative glyph, not the card's separate external action icon.
	const githubMark = "b9b3b853d453448426fabeb3bde9df1660b7daa0e458b0eadbef0dcb86226deb";
	const removedFeishuMark = "b955002e1d4241adc9cff5c8c8c2919c8e19b2e3e31d293c2564c0d786353617";
	for (const list of [inline, cards]) {
		const glyph = (index) => `${list}[${index}].querySelector(':scope > span[aria-hidden="true"] > svg')`;
		const digest = async (index) => {
			const paths = await b.evaluate(
				`Array.from(${glyph(index)}.querySelectorAll('path'), p=>p.getAttribute('d')).join('|')`,
			);
			return createHash("sha256").update(paths).digest("hex");
		};
		assert.equal(await digest(0), githubMark);
		assert.notEqual(await digest(1), removedFeishuMark);
		assert.ok(await b.evaluate(`(() => {
			const svg = ${glyph(1)}, link = svg.closest('a');
			return svg.matches('[aria-hidden="true"][focusable="false"]:not([tabindex])') &&
				svg.matches('[fill="none"][stroke="currentColor"]') &&
				svg.querySelector('path[d]') && !svg.querySelector('[fill], [stroke], image, use, title, [tabindex]') &&
				link.tabIndex === 0 && link.href === ${JSON.stringify(doc)} && !link.closest('[aria-hidden="true"]');
		})()`));
	}
	assert.ok(
		await b.evaluate(
			`${cards}.every(c=>c.matches('a[target="_blank"]') && !c.querySelector('button, a') && c.querySelector(':scope > svg[aria-hidden="true"]') && !c.textContent.includes('↗'))`,
		),
	);
	await assert.rejects(readFile(join(home, "invocations")), { code: "ENOENT" });
	console.log("PASS: native labels, code, navigation, icons and card fallback without account binding");
	await bind(by.person);
	await b.reload();
	await ready();
	await wait(
		`${inline}[2].textContent==='Resolve links' && ${inline}[3].textContent==='应用架构' && ${cards}[0].textContent.includes('Resolve links')`,
	);
	assert.deepEqual(await b.evaluate(`${inline}.map(e=>e.textContent)`), [
		"authored description",
		"文档",
		"Resolve links",
		"应用架构",
		"https://github.com/other/private/issues/123",
	]);
	assert.ok(await b.evaluate(`${cards}[1].textContent.includes('My document')`));
	const box = await b.box("[data-md-link]");
	await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x + box.width / 2, y: box.y + box.height / 2 });
	await wait(`document.querySelector('[data-md-link-preview]')?.textContent.includes('Resolve links')`);
	await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
	await b.evaluate("Object.defineProperty(navigator.clipboard,'writeText',{value:async t=>{window.copied=t}});true");
	await b.evaluate("document.querySelector('[data-transcript-answer-foot] button').click();true");
	await wait("typeof window.copied==='string'");
	assert.equal(await b.evaluate("window.copied"), demo);
	const calls = await readFile(join(home, "invocations"), "utf8");
	assert.doesNotMatch(calls, /other|private|#review/);
	assert.ok(calls.trim().split("\n").length <= 6);
	await b.size({ width: 390, height: 844, phone: true });
	await wait(`window.innerWidth===390`);
	assert.ok(
		await b.evaluate(`(()=>{
		const card=${cards}[1], title=card.querySelector('bdi');
		title.textContent='Separate Markdown reading enhancements from explicit elements';
		return title.offsetHeight > parseFloat(getComputedStyle(title).lineHeight) && card.scrollWidth<=card.clientWidth && card.getBoundingClientRect().right<=innerWidth;
	})()`),
	);
	console.log("PASS: GitHub mark, decorative Feishu document icon, native external action and wrapping title at 390px");
	assert.deepEqual(b.errors, []);
	console.log("PASS: simulated owner-bound title lookup, labels vs bare URLs, cards, scope checks and raw copy");
} finally {
	await page?.close(ctx);
	if (oldHome === undefined) delete process.env.HOME;
	else process.env.HOME = oldHome;
	await rm(home, { force: true, recursive: true });
}
