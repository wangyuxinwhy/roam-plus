import assert from "node:assert/strict";
import { it } from "node:test";
import {
	AllPeople,
	agentKind,
	agentTool,
	BACKGROUND_CONTEXT as ctx,
	RequestInbox,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import {
	Access,
	AccessRequest,
	CONNECT_SWITCHES,
	CONNECT_TITLE,
	ConnectToolsKind,
	Discovery,
	UpgradeRequest,
} from "../plugins/pi-roam-connect/contract.ts";

const kind = ConnectToolsKind.name;
const namespace = agentKind(kind);
const name = (verb: string) => agentTool(kind, verb);
const management = ["make", "config", "switch"];

it("Roam Connect tool switches control new calls, not pending decisions, existing identities or revocation", async () => {
	assert.equal(CONNECT_TITLE, "Roam Connect tools");
	assert.equal(AccessRequest.title, "Roam Connect");
	assert.equal(UpgradeRequest.title, "Roam Connect");
	assert.equal(namespace, "edic__roam__connect__tools");
	assert.deepEqual([...CONNECT_SWITCHES].sort(), ["extend", "profiles", "request", "status"]);
	const root = process.env.CONNECT_TEST_SOURCE;
	assert.ok(root);
	const pi = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const me = await owner(pi, ctx);
		const client = await pi.client(me, ctx);
		const store = await thingsStore(pi.host, ctx);
		const seeds = (await store.placesIn(store.pi, ctx)).filter((p) => p.kind === kind);
		assert.equal(seeds.length, 1);
		const h = await testHarness(pi, { plugins: [root] }, ctx);
		try {
			const { workspace } = h;
			const by = { kind: "person", person: me.person } as const;
			const ask = async (code: string, error?: RegExp) => {
				h.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
					fauxAssistantMessage("done"),
				]);
				assert.equal((await h.ask("Check Roam Connect tools", ctx)).status, "done");
				const result = h.results().at(-1);
				assert.ok(result);
				assert.equal(result.isError, !!error, result.text);
				if (error) assert.match(result.text, error);
				return result.text.split("\nOutput:\n").at(-1) ?? "";
			};
			const call = (tool: string, args: object, error?: RegExp) =>
				ask(`return await tools.${tool}(${JSON.stringify(args)})`, error);
			const inventory = async (...disabled: string[]) => {
				const expected = [...CONNECT_SWITCHES, ...management]
					.filter((verb) => !disabled.includes(management.includes(verb) ? "manage" : verb))
					.map(name)
					.sort();
				const help = await ask(`return await api("${namespace}")`);
				const listed = [...help.matchAll(/^tools\.(\w+)\(/gm)].map((m) => m[1]);
				assert.deepEqual(listed.sort(), expected);
				const prompt = h.sections().get("codemode") ?? "";
				assert.doesNotMatch(prompt, /pi_roam_connect/);
				assert.equal(prompt.match(/^- edic__roam__connect__tools:/gm)?.length, 1);
				const visible = await ask(
					`return Object.keys(tools).filter(n => n.startsWith("${namespace}__") || n.startsWith("pi_roam_connect__")).sort()`,
				);
				assert.deepEqual(JSON.parse(visible), expected);
			};
			const inbox = await client.get(RequestInbox, {}, ctx);
			const pending = async () =>
				(await inbox.page({ closed: false, limit: 10 }, ctx)).rows.filter(
					(r) => r.type === AccessRequest.name || r.type === UpgradeRequest.name,
				);
			const access = await client.get(Access, {}, ctx);
			const discovery = await h.host.get(Discovery, {}, ctx);
			await h.held(seeds[0].thing, (held) => held.granted.has("use"), within("inherited Connect", ctx));
			await inventory();
			const doc = await store.make(
				{ kind: DocumentKind.name, name: "Draft", workspace, by, input: { markdown: "Test" } },
				ctx,
			);
			const args = { name: "Reader", why: "Read a draft", permissions: [{ thing: doc, role: "viewer" }] };
			await call("pi_roam_connect__request", args, /does not exist/);
			const receipt = JSON.parse(await call(name("request"), args));
			const [first] = await pending();
			assert.equal(first.type, AccessRequest.name);
			assert.equal(receipt.request, first.request);
			const key = { request: first.request };

			// An Editor agent can inspect the local override but cannot switch its own access back on.
			const thing = await store.make(
				{ kind, workspace, name: "Local Connect", by, input: { disabled: ["request"] } },
				ctx,
			);
			await h.held(thing, (held) => held.granted.has("use"), within("local Connect", ctx));
			await inventory("request");
			assert.deepEqual(JSON.parse(await call(name("config"), { thing })), { disabled: ["request"] });
			await call(name("switch"), { thing, tool: "request", on: true }, /not edit/);
			await call(name("request"), args, /does not exist/);
			await call("pi_roam_connect__request", args, /does not exist/);
			assert.deepEqual(
				(await pending()).map((r) => r.request),
				[first.request],
			);
			assert.equal(JSON.parse(await call(name("status"), key)).status, "open");
			const profile = await access.approve(key, ctx);
			const [identity] = (await discovery.list({}, ctx)).profiles;
			assert.equal(identity.profile, profile);
			const upgrade = { origin: first.request, thing: doc, role: "participant", why: "Comment on draft" };
			const second = JSON.parse(await call(name("extend"), upgrade));
			const [extra] = await pending();
			assert.equal(extra.type, UpgradeRequest.name);
			assert.equal(second.request, extra.request);

			const local = await client.hold(ConnectToolsKind.contract, { workspace, thing }, ctx);
			try {
				await until(local.state, (s) => s.kind === "live", within("local settings", ctx));
				const edit = withTicks(local, "edit");
				assert.ok(edit);
				const worker = withTicks(await h.host.get(ConnectToolsKind.contract, { workspace, thing }, ctx), "read");
				assert.ok(worker);
				for (const tool of ["manage", "extend"] as const) {
					await edit.switchTool({ tool, on: false }, ctx);
					await until(worker.disabled, (off) => off.includes(tool), within(`worker drops ${tool}`, ctx));
				}
				await inventory("request", "extend", "manage");
				await call(name("switch"), { thing, tool: "manage", on: true }, /does not exist/);
				await call(name("extend"), upgrade, /does not exist/);
				assert.deepEqual(
					(await pending()).map((r) => r.request),
					[extra.request],
				);
				assert.equal(await access.approve({ request: extra.request }, ctx), profile);
				assert.deepEqual(await pending(), []);
				// A resolved card points back to status, never to a second request or the old namespace.
				for (const [type, request] of [
					[AccessRequest, first.request],
					[UpgradeRequest, extra.request],
				] as const) {
					const hint = type.toAgent({ kind: "resolved", request, at: ids.epochMs(1), result: {}, answers: [] });
					assert.ok(hint);
					assert.deepEqual(hint.match(/(?:pi_roam_connect|edic__roam__connect__tools)__\w+/g), [name("status")]);
				}
			} finally {
				await local.release();
			}

			await store.remove({ workspace, thing }, ctx);
			await h.held(seeds[0].thing, (held) => held.granted.has("use"), within("Connect inherited again", ctx));
			await inventory();
			assert.deepEqual(JSON.parse(await call(name("status"), key)), { status: "ready", profile });
			const { profiles } = JSON.parse(await call(name("profiles"), { things: [doc] }));
			assert.deepEqual(profiles, [{ ...identity, roles: [{ thing: doc, role: "participant" }] }]);
			const item = { kind: "thing", thing: seeds[0].thing } as const;
			await store.setSwitch({ workspace, item, shown: false }, ctx);
			try {
				await call(name("profiles"), {}, /does not exist/);
				assert.equal((await access.status(key, ctx)).status, "ready");
				await (await client.get(AllPeople, {}, ctx)).removePerson({ person: identity.person }, ctx);
			} finally {
				await store.setSwitch({ workspace, item }, ctx);
			}
			await h.held(seeds[0].thing, (held) => held.granted.has("use"), within("Connect restored", ctx));
			assert.equal(JSON.parse(await call(name("status"), key)).status, "unavailable");
			assert.deepEqual(JSON.parse(await call(name("profiles"), {})).profiles, []);
			assert.equal(h.errors.length, 0);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await pi.close(ctx);
	}
});
