import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, LocaleChoice } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { callerKey, makeThing, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

import { Discovery } from "../plugins/pi-roam-connect/contract.ts";

const root = process.env.CONNECT_TEST_SOURCE ?? fileURLToPath(new URL("../plugins/pi-roam-connect/", import.meta.url));

it(
	"shows Roam Connect in Plugins and Agent tools with localized plugin descriptions",
	{ skip: BROWSER_SKIP },
	async () => {
		const page = await openPage({ plugins: [root], as: owner, viewport: DESKTOP }, ctx);
		try {
			const client = await page.server.client(page.as, ctx);
			const language = await client.get(LocaleChoice, {}, ctx);
			const b = page.browser;
			await page.open("/-/plugin/edic.roam.connect?app=pi.chrome.plugins");
			const heading = "[data-chrome-plugin-view] h2";
			for (const [locale, description] of [
				["zh-Hans", "授权外部程序访问 Pi Roam。"],
				["zh-Hant", "授權外部程式存取 Pi Roam。"],
				["de", "Give external programs controlled access to Pi Roam."],
			] as const) {
				await language.choose(locale, ctx);
				await b.wait(
					`document.documentElement.lang === "${locale}" && document.querySelector("${heading}")?.nextElementSibling?.textContent === "${description}"`,
				);
				assert.equal(await b.text(heading), "Roam Connect");
			}
			await language.choose("en", ctx);
			const store = await thingsStore(page.server.host, ctx);
			const seed = (await store.placesIn(store.pi, ctx)).find((row) => row.kind === "edic.roam.connect.tools");
			assert.ok(seed);
			await page.open(`/w/${store.pi}/settings`);
			await b.click('[data-things-interface-group="pi.harness.agent-tools"]');
			const row = `[data-things-kind-item="${seed.thing}"]`;
			await b.wait(`document.querySelector('${row}')`);
			assert.equal((await b.text(row)).trim(), "Roam Connect tools");
			await b.click(row);
			await b.wait(`document.querySelector('[data-switch="request"]')`);
			assert.match(await b.text("[data-things-thing-settings]"), /Ask the owner for a new identity/);
			assert.deepEqual(b.errors, []);
		} finally {
			await page.close(ctx);
		}
	},
);

for (const [scenario, title] of [
	["approve", "approval from the native Inbox in Chrome"],
	["phone", "decline from the phone Inbox in Chrome"],
	["conflict", "file conflict stays visible after the Inbox settles"],
	["stale", "a stale extension stays open with Share guidance"],
]) {
	it(title, { skip: BROWSER_SKIP }, async () => {
		const phone = scenario === "phone";
		const page = await openPage(
			{
				plugins: [root, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: phone ? PHONE : DESKTOP,
				ownServer: "dedicated session worker",
			},
			ctx,
		);
		const pi = page.server,
			b = page.browser;
		const wait = async (selector: string) => {
			for (let i = 0; i < 70; i++) {
				if (await b.evaluate(`!!document.querySelector('${selector}')`)) return;
				await sleep(90);
			}
			assert.fail(
				selector +
					" " +
					(await b.evaluate("document.body.innerText.slice(-460)")) +
					JSON.stringify(b.errors).slice(-260),
			);
		};
		try {
			const h = await testHarness(pi, { plugins: [root] }, ctx);
			try {
				const make = async (name: string) =>
					pi.host.root(
						async (c) =>
							(
								await makeThing(
									await c.get(Things, {}),
									DocumentKind,
									{
										workspace: h.workspace,
										name,
										by: { kind: "person", person: page.as.person },
										input: { markdown: name },
									},
									c,
								)
							).thing,
						ctx,
					);
				const access = await pi.host.get(SessionAccess, { session: h.session, callerKey: callerKey(page.as) }, ctx);
				const agentThing = access.answer.value?.agentThing;
				assert.ok(agentThing);
				const args = {
					name: "Document watcher",
					why: "Send one diff to this conversation after 3 seconds of quiet.",
					permissions: [
						{ thing: await make("Release notes"), role: "viewer" },
						{ thing: agentThing, role: "participant" },
					],
				};
				const code = `return await tools.edic__roam__connect__tools__request(${JSON.stringify(args)})`;
				h.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], {
						stopReason: "toolUse",
					}),
					fauxAssistantMessage([fauxText("done")]),
				]);
				assert.equal((await h.ask("Test the approval form.", ctx)).status, "done");
				assert.match(h.results()[0]?.text ?? "", /open/);
				const workspace = (await thingsStore(pi.host, ctx)).pi;
				await page.open(`/w/${workspace}/-/~inbox?app=pi.coding.app`);
				await wait("[data-coding-inbox-row]");
				await b.click("[data-coding-inbox-row]");
				await wait("[data-pi-roam-connect-approve]:not(:disabled)");
				await sleep(500);
				if (process.env.PI_ROAM_CONNECT_SHOT)
					await b.screenshot(
						phone ? `${process.env.PI_ROAM_CONNECT_SHOT}.phone.png` : process.env.PI_ROAM_CONNECT_SHOT,
					);
				const text = String(await b.evaluate("document.body.innerText"));
				for (const label of [
					"Document watcher",
					"Release notes",
					"Send one diff",
					"read transcripts",
					"Viewer",
					"Participant",
				])
					assert.ok(text.includes(label), text);
				if (phone) {
					assert.equal(await b.evaluate("document.documentElement.scrollWidth<=innerWidth"), true);
					await b.click("[data-pi-roam-connect-decline]");
					for (let i = 0; i < 50; i++) {
						await sleep(90);
						if (await b.evaluate('!document.querySelector("[data-pi-roam-connect-approve]")')) {
							assert.deepEqual(await readdir(join(pi.home, ".pi-roam-connect")).catch(() => []), []);
							assert.deepEqual(b.errors, []);
							return;
						}
					}
					assert.fail(String(await b.evaluate("document.body.innerText.slice(-300)")));
				}
				if (scenario === "conflict") {
					const id = await b.evaluate(
						'document.querySelector("[data-coding-inbox-detail]").getAttribute("data-coding-inbox-detail")',
					);
					assert.ok(typeof id === "string" && id);
					const file = `rc-${createHash("sha256").update(id).digest("hex").slice(0, 32)}.json`;
					const dir = join(pi.home, ".pi-roam-connect");
					await mkdir(dir, { mode: 0o700 });
					await writeFile(join(dir, file), "occupied", { mode: 0o600, flag: "wx" });
					await b.click("[data-pi-roam-connect-approve]");
					await wait('[data-pi-roam-connect-warning][aria-label="Roam Connect"] button');
					assert.match(
						String(await b.evaluate("document.body.innerText")),
						/Access not confirmed[\s\S]*All people/,
					);
					await b.click("[data-pi-roam-connect-warning] button");
					assert.deepEqual(b.errors, []);
					return;
				}
				const origin = await b.evaluate(
					'document.querySelector("[data-coding-inbox-detail]").getAttribute("data-coding-inbox-detail")',
				);
				assert.ok(typeof origin === "string" && origin);
				await b.click("[data-pi-roam-connect-approve]");
				for (let i = 0; i < 80; i++) {
					const files = await readdir(join(pi.home, ".pi-roam-connect")).catch(() => []);
					if (files.some((f) => /^rc-.*\.json$/.test(f))) {
						const action = {
							origin,
							thing: args.permissions[0].thing,
							role: "participant",
							why: "Edit release notes.",
						};
						const code = `return await tools.edic__roam__connect__tools__extend(${JSON.stringify(action)})`;
						h.respond([
							fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
							fauxAssistantMessage([fauxText("done")]),
						]);
						await h.ask("Ask for one additional role", ctx);
						await wait("[data-coding-inbox-row]");
						await b.click("[data-coding-inbox-row]");
						await wait("[data-pi-roam-connect-approve]:not(:disabled)");
						const updated = String(await b.evaluate("document.body.innerText"));
						assert.match(updated, /Additional access/);
						assert.match(updated, /Viewer → Participant/);
						assert.match(updated, /All programs using this Person/);
						if (scenario === "stale") {
							const { profiles } = await (await h.host.get(Discovery, {}, ctx)).list({}, ctx);
							await (await pi.host.get(SignIns, {}, ctx)).revokeOf({ persons: [profiles[0].person] }, ctx);
							await b.click("[data-pi-roam-connect-approve]");
							await wait('[data-pi-roam-connect-warning][aria-label="Roam Connect"] button');
							const warning = String(
								await b.evaluate('document.querySelector("[data-pi-roam-connect-warning]").innerText'),
							);
							assert.match(warning, /still open.*Share.*Decline/);
							assert.doesNotMatch(warning, /All people/);
							await b.click("[data-pi-roam-connect-warning] button");
							await wait("[data-pi-roam-connect-decline]:not(:disabled)");
							assert.deepEqual(b.errors, []);
							return;
						}
						await b.click("[data-pi-roam-connect-approve]");
						for (let j = 0; j < 50; j++) {
							await sleep(100);
							if (await b.evaluate('!document.querySelector("[data-pi-roam-connect-approve]")')) break;
						}
						assert.equal(
							await b.evaluate(
								'!!document.querySelector("[data-pi-roam-connect-warning], [data-pi-roam-connect-approve]")',
							),
							false,
						);
						assert.equal(
							(await readdir(join(pi.home, ".pi-roam-connect"))).filter((f) => f.endsWith(".json")).length,
							1,
						);
						assert.deepEqual(b.errors, []);
						return;
					}
					await sleep(80);
				}
				assert.fail(String(await b.evaluate("document.body.innerText.slice(-500)")));
			} finally {
				await h.close(ctx);
			}
		} finally {
			await page.close(ctx);
		}
	});
}
