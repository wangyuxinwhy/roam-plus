import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, ThingPlace, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { withRoam } from "pi-roam-connect";

it("Agent Thing Participant can wake the routed worker as an independent Person", async () => {
	const pi = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(pi, { plugins: [], settings: "agent thing" }, ctx);
		try {
			const { session, workspace } = h,
				me = await owner(pi, ctx),
				client = await pi.client(me, ctx);
			const a = await pi.host.get(SessionAccess, { session, callerKey: callerKey(me) }, ctx);
			const thing = a.answer.value?.agentThing;
			assert.ok(thing);
			assert.ok((await client.get(ThingPlace, { thing }, ctx)).workspace.value === workspace);
			const user = await person(pi, { name: "Watcher test" }, ctx);
			const access = await pi.host.get(SessionAccess, { session, callerKey: callerKey(user) }, ctx);
			assert.deepEqual(access.answer.value?.ticks ?? [], []);
			const share = withTicks(await client.get(Workspace, { workspace }, ctx), "share");
			assert.ok(share);
			await share.setRole(
				{
					thing,
					party: { kind: "person", person: user.person },
					role: "participant",
				},
				ctx,
			);
			assert.deepEqual([...(access.answer.value?.ticks ?? [])].sort(), ["archive", "read", "send", "stop"]);
			await withRoam({ url: `ws://127.0.0.1:${pi.port}/chord`, token: pi.token(user) }, async (c) => {
				const ref = await c.get(AgentConversation, { session, conversation: ROOT_MAIN }, { readyTimeout: 3000 });
				const inbox = withTicks(ref, "send", "read");
				if (!inbox) throw Error("no send");
				await inbox.submit(
					{
						parts: ["Document changed: 42 → 89"],
						to: "agent",
						whenBusy: "followUp",
						requestId: "test-watch-1",
					},
					c,
				);
				for (let i = 0; i < 50; i++) {
					const contents = JSON.stringify(await inbox.entries({ limit: 10 }, c));
					if (contents.includes('"ok"')) {
						assert.ok(contents.includes("Watcher test") && contents.includes("42 → 89"));
						return;
					}
					await sleep(100);
				}
				throw Error("reply missing");
			});
		} finally {
			await h.close(ctx);
		}
	} finally {
		await pi.close(ctx);
	}
});
