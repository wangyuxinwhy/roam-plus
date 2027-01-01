// Exercise old approvals with a real gap between sources on a disposable Pi.
import assert from "node:assert/strict";
import { cpSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, RequestInbox, until } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Access, AccessRequest, ConnectToolsKind, UpgradeRequest } from "../plugins/pi-roam-connect/contract.ts";

const old = process.argv[2];
assert.ok(old, "Pass the trusted v0.2.0 plugin directory containing plugin.json");
const manifest = JSON.parse(readFileSync(join(old, "plugin.json"), "utf8"));
assert.equal(manifest.name, "edic.roam.connect");
assert.equal(manifest.version, "0.2.0");
const next = join(process.env.CONNECT_TEST_SOURCE, "plugins/pi-roam-connect");
const previous = "pi_roam_connect",
	current = "edic__roam__connect__tools";
const pi = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, ctx);
try {
	const root = join(pi.userRoot, "connect");
	async function change(source) {
		if (source) cpSync(source, root, { recursive: true });
		else rmSync(root, { recursive: true });
		await until(pi.plugins, (s) => s.set || s.dirty.length > 0, within("source change", ctx));
		await pi.apply(ctx);
		assert.equal(pi.errors.length, 0);
	}
	await change(old);
	const h = await testHarness(pi, { plugins: [root] }, ctx);
	try {
		const me = await owner(pi, ctx),
			client = await pi.client(me, ctx),
			workspace = h.workspace;
		const guest = await pi.client(await person(pi, { name: "Not owner", in: [workspace], role: "admin" }, ctx), ctx);
		const store = await thingsStore(pi.host, ctx),
			by = { kind: "person", person: me.person };
		const thing = await store.make(
			{ kind: DocumentKind.name, name: "Draft", workspace, by, input: { markdown: "Test" } },
			ctx,
		);
		const inbox = await client.get(RequestInbox, {}, ctx);
		const pending = async () =>
			(await inbox.page({ closed: false, limit: 20 }, ctx)).rows.filter(
				(r) => r.type === AccessRequest.name || r.type === UpgradeRequest.name,
			);
		const call = async (ns, verb, args) => {
			const code = `return await tools.${ns}__${verb}(${JSON.stringify(args)})`;
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage("done"),
			]);
			assert.equal((await h.ask("Verify upgrade", ctx)).status, "done");
			const answer = h.results().at(-1);
			assert.ok(answer && !answer.isError);
			return JSON.parse(answer.text.split("\nOutput:\n").at(-1));
		};
		const access = () => client.get(Access, {}, ctx);
		const denied = async (key) => {
			const ref = await guest.get(Access, {}, ctx);
			await assert.rejects(ref.status(key, ctx));
			await assert.rejects(ref.approve(key, ctx));
		};
		const request = async (name) => ({
			request: (await call(previous, "request", { name, why: "Test", permissions: [{ thing, role: "viewer" }] }))
				.request,
		});
		const first = await request("Reader");
		await denied(first);
		const profile = await (await access()).approve(first, ctx);
		const other = await request("Second reader");
		const extension = {
			request: (await call(previous, "extend", { origin: first.request, thing, role: "participant", why: "Test" }))
				.request,
		};
		await denied(other);
		assert.equal((await pending()).length, 2);
		const replace = async (source, ns) => {
			await change();
			await change(source);
			await h.reload(ctx);
			const delivered = await call(ns, "status", first);
			assert.ok(delivered.status === "ready" && delivered.profile === profile);
			await denied(first);
		};
		await replace(next, current);
		for (const key of [other, extension]) {
			assert.equal((await call(current, "status", key)).status, "open");
			await denied(key);
		}
		const second = await (await access()).approve(other, ctx);
		assert.ok(second !== profile);
		assert.ok((await (await access()).approve(extension, ctx)) === profile);
		// A per-workspace override should survive replacement, even though 0.2.0 cannot enforce it.
		const local = await store.make(
			{ kind: ConnectToolsKind.name, workspace, name: "Restricted", by, input: { disabled: ["request", "extend"] } },
			ctx,
		);
		await replace(old, previous);
		assert.ok((await call(previous, "status", other)).profile === second);
		assert.ok((await call(previous, "status", extension)).profile === profile);
		await replace(next, current);
		await h.held(local, (held) => held.granted.has("use"), within("restored override", ctx));
		assert.deepEqual((await call(current, "config", { thing: local })).disabled, ["request", "extend"]);
		assert.ok((await call(current, "status", extension)).profile === profile);
		assert.deepEqual(await pending(), []);
		assert.equal(h.errors.length, 0);
		console.log(
			"Upgrade, rollback and re-upgrade preserved approvals, identities, non-owner denial and the saved override.",
		);
	} finally {
		await h.close(ctx);
	}
} finally {
	await pi.close(ctx);
}
