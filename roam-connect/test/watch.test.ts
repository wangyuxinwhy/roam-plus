import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	AllPeople,
	BACKGROUND_CONTEXT as ctx,
	RequestInbox,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { callerKey, makeThing, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, AgentKind, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Access, AccessRequest } from "../plugins/pi-roam-connect/contract.ts";

function start(home: string, profile: string, script: string, ...args: string[]) {
	const proc = spawn(process.execPath, [`examples/${script}.ts`, ...args], {
		env: { HOME: home, PI_ROAM_CONNECT_PROFILE: profile },
		stdio: ["ignore", "pipe", "pipe"],
		timeout: 16000,
		killSignal: "SIGKILL",
	});
	let stdout = "",
		stderr = "";
	const armed = Promise.withResolvers<void>();
	proc.stdout.on("data", (data) => {
		stdout += data;
		if (/Watching |Armed ·/.test(stdout)) armed.resolve();
	});
	proc.stderr.on("data", (data) => {
		stderr += data;
	});
	const closed = new Promise<number | null>((resolve) =>
		proc.on("close", (code) => {
			armed.reject(Error(`Watcher failed before ready: ${stderr.slice(0, 300)}`));
			resolve(code);
		}),
	);
	return { ready: armed.promise, closed, output: () => stdout, errors: () => stderr, stop: () => proc.kill("SIGINT") };
}

it("approved profile → real Node watcher → one debounced subagent wake; interrupt vs revocation", async () => {
	const root = process.env.CONNECT_TEST_SOURCE;
	assert.ok(root);
	const pi = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(pi, { plugins: [root], settings: "agent thing" }, ctx);
		try {
			const me = await owner(pi, ctx),
				client = await pi.client(me, ctx),
				{ workspace, session } = h;
			const thing = (
				await makeThing(
					await pi.host.get(Things, {}, ctx),
					DocumentKind,
					{ workspace, name: "Draft", by: { kind: "person", person: me.person }, input: { markdown: "start" } },
					ctx,
				)
			).thing;
			const agent = (await pi.host.get(SessionAccess, { session, callerKey: callerKey(me) }, ctx)).answer.value
				?.agentThing;
			assert.ok(agent);
			const args = {
				name: "Diff notifier",
				why: "Notify this conversation once",
				permissions: [
					{ thing, role: "viewer" },
					{ thing: agent, role: "participant" },
				],
			};
			const code = `return await tools.edic__roam__connect__tools__request(${JSON.stringify(args)})`;
			h.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("done")]),
			]);
			await h.ask("Ask for access", ctx);
			const inbox = await client.get(RequestInbox, {}, ctx);
			const row = (await inbox.page({ closed: false, limit: 10 }, ctx)).rows.find(
				(r) => r.type === AccessRequest.name,
			);
			assert.ok(row);
			const access = await client.get(Access, {}, ctx),
				key = { request: row.request };
			const profile = await access.approve(key, ctx);
			assert.equal((await access.status(key, ctx)).status, "ready");
			const doc = withTicks(await client.get(DocumentKind.contract, { workspace, thing }, ctx), "write");
			assert.ok(doc);
			// Spawn on the routed worker, not the separate in-process harness that requested the profile.
			const settings = withTicks(
				await client.get(AgentKind.contract, { workspace, thing: agent }, ctx),
				"configure",
			);
			const main = withTicks(
				await client.get(AgentConversation, { session, conversation: ROOT_MAIN }, ctx),
				"send",
				"read",
			);
			assert.ok(settings && main);
			const route = `
                const here = await tools.edic__roam__connect__tools__profiles({});
                if (here.conversation === "${ROOT_MAIN}") {
                    return await tools.pi__subagents__tools__spawn({name: "Observer", task: "Find destination", wait: true});
                }
                return [here.session, here.conversation, here.profiles.length].join(":");`;
			const provider = await testModelProvider(
				pi,
				{ workspace, by: me, script: [callAnswer("codemode", { code: route }), "armed", "notified"] },
				ctx,
			);
			await settings.setModel(
				{ conversation: ROOT_MAIN, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
				ctx,
			);
			await main.submit(
				{ to: "agent", whenBusy: "followUp", requestId: "watch-setup", parts: ["Start observer"] },
				ctx,
			);
			const { rows } = await until(
				settings.subagents,
				(list) => list.rows.some((r) => r.run.kind === "idle"),
				within("routed observer", ctx),
			);
			const conversation = rows[0].conversation;
			assert.notEqual(conversation, ROOT_MAIN);
			const watcher = start(pi.home, profile, "document-watch-directed", thing, session, conversation);
			await watcher.ready;
			await doc.writeText({ markdown: "transient" }, ctx);
			await sleep(250);
			await doc.writeText({ markdown: "final edit!" }, ctx);
			assert.equal(await watcher.closed, 0, watcher.errors());
			assert.match(watcher.output(), /Submitted once/);
			const target = withTicks(await client.get(AgentConversation, { session, conversation }, ctx), "read");
			assert.ok(target);
			let text = "";
			for (let i = 0; i < 70; i++) {
				text = JSON.stringify(await target.entries({ limit: 20 }, ctx));
				if (text.includes('"notified"') && text.includes("final edit")) break;
				await sleep(100);
			}
			assert.match(text, /"notified"/);
			assert.ok(text.includes(`${session}:${conversation}:1`));
			assert.doesNotMatch(JSON.stringify(await main.entries({ limit: 30 }, ctx)), /final edit|transient/);
			assert.equal(text.match(/final edit/g)?.length, 1);
			assert.doesNotMatch(text, /transient/);
			assert.match(text, /Diff notifier/);
			const interrupted = start(pi.home, profile, "document-watch", thing);
			await interrupted.ready;
			interrupted.stop();
			assert.equal(await interrupted.closed, 0);
			const revoked = start(pi.home, profile, "document-watch", thing);
			await revoked.ready;
			const people = await client.get(AllPeople, {}, ctx),
				list = await people.list.watch(ctx);
			const user = list.value.rows.find((r) => r.name === "Diff notifier");
			await list.stop();
			assert.ok(user);
			const share = withTicks(await client.get(Workspace, { workspace }, ctx), "share");
			assert.ok(share);
			const grant = { party: { kind: "person" as const, person: user.person }, thing };
			await share.unsetRole(grant, ctx);
			assert.equal(await revoked.closed, 1);
			assert.match(revoked.errors(), /lost|unexpectedly|readable/);
			assert.equal((await access.status(key, ctx)).status, "ready");
			await share.setRole({ ...grant, role: "viewer" }, ctx);
			const signedOut = start(pi.home, profile, "document-watch-directed", thing, session, conversation);
			await signedOut.ready;
			await (await pi.host.get(SignIns, {}, ctx)).revokeOf({ persons: [user.person] }, ctx);
			assert.equal(await signedOut.closed, 1);
			assert.equal((await access.status(key, ctx)).status, "unavailable");
			assert.doesNotMatch(signedOut.output(), /Submitted/);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await pi.close(ctx);
	}
});
