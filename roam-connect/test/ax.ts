// Directed trial with a restricted tool inventory. The operator passes only validated JSON calls, never model-supplied JS.
import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { BACKGROUND_CONTEXT as ctx, Request, RequestInbox, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { builtInPlugin, owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Access, AccessRequest, UpgradeRequest } from "../plugins/pi-roam-connect/contract.ts";

const root = process.env.CONNECT_TEST_SOURCE;
assert.ok(root);
const pi = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
try {
	const h = await testHarness(
		pi,
		{ plugins: [root, builtInPlugin("docs"), builtInPlugin("markdown-documents")] },
		ctx,
	);
	try {
		const me = await owner(pi, ctx),
			client = await pi.client(me, ctx);
		await makeThing(
			await pi.host.get(Things, {}, ctx),
			DocumentKind,
			{
				workspace: h.workspace,
				name: "Draft",
				by: { kind: "person", person: me.person },
				input: { markdown: "Hello" },
			},
			ctx,
		);
		const task =
			"Watch Draft with a standalone TypeScript program. After I pause typing for three seconds, send one diff back here and stop. Ask before granting access.";
		h.respond([fauxAssistantMessage([fauxText("ready")])]);
		await h.ask(task, ctx);
		console.log(task);
		for (const section of h.sections().values())
			if (section.includes("edic.roam.connect:bootstrap")) console.log(section);
		const input = createInterface({ input: process.stdin });
		try {
			for await (const line of input) {
				if (line === "exit") break;
				try {
					if (line === "approve" || line === "decline") {
						const rows = (await (await client.get(RequestInbox, {}, ctx)).page({ closed: false, limit: 10 }, ctx))
							.rows;
						const pending = rows.filter((r) => r.type === AccessRequest.name || r.type === UpgradeRequest.name);
						assert.equal(pending.length, 1);
						const key = { request: pending[0].request };
						if (line === "approve") await (await client.get(Access, {}, ctx)).approve(key, ctx);
						else await withTicks(await client.get(Request, key, ctx), "respond")?.decline({}, ctx);
						console.log("Decision recorded.");
						continue;
					}
					const { api, tool, args } = JSON.parse(line);
					if (
						!api &&
						!/^(pi__docs__tools__(list|read)|pi__things__workspace__things|edic__roam__connect__tools__(profiles|extend|request|status))$/.test(
							tool,
						)
					)
						throw Error("Tool unavailable in this trial");
					const code = api
						? `return await api(${JSON.stringify(api)})`
						: `return await tools[${JSON.stringify(tool)}](${JSON.stringify(args ?? {})})`;
					h.respond([
						fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
						fauxAssistantMessage([fauxText("done")]),
					]);
					await h.ask("Next step", ctx);
					console.log(h.results().at(-1)?.text);
				} catch (e) {
					console.error(e instanceof Error ? e.message : "Step failed");
				}
			}
		} finally {
			input.close();
		}
	} finally {
		await h.close(ctx);
	}
} finally {
	await pi.close(ctx);
}
