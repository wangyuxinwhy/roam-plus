// Worker & Code Mode end-to-end tests for `edic.exa`:
// - Verifies tool definitions (names, structuredOutputSchema, <400 char instructions, non-direct, non-replay-safe)
// - Runs real Code Mode scripts through `testHarness` against a local Exa HTTP stub
// - Verifies tool switches on `ExaToolsKind` toggle tools independently of `ExaConnectionKind` credentials

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { Secrets, valueUnavailable } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { EXA_SWITCHES, ExaConnectionKind, ExaToolsKind } from "../contract.ts";
import { EXA_DESCRIPTION, EXA_INSTRUCTIONS, exaTools } from "../exa-tools.ts";
import { EXA_CONTENTS, EXA_FIND_SIMILAR, EXA_SEARCH, EXA_TOOLS } from "../tool-names.ts";
import { StubExaServer, stagePluginDir, waitForVault } from "./helpers.ts";

describe("edic.exa tool definitions", () => {
	it("defines Code Mode tools with strict schemas, concise instructions, and no unsafe replay", () => {
		assert.equal(EXA_TOOLS, "edic__exa__tools");
		assert.equal(EXA_SEARCH, "edic__exa__tools__search");
		assert.equal(EXA_CONTENTS, "edic__exa__tools__contents");
		assert.equal(EXA_FIND_SIMILAR, "edic__exa__tools__find_similar");
		assert.deepEqual(EXA_SWITCHES, ["search", "contents", "find_similar"]);
		assert.deepEqual(
			[EXA_SEARCH, EXA_CONTENTS, EXA_FIND_SIMILAR],
			EXA_SWITCHES.map((key) => `${EXA_TOOLS}__${key}`),
		);
		assert.ok(EXA_DESCRIPTION.length > 20 && EXA_DESCRIPTION.length <= 200);
		assert.ok(
			EXA_INSTRUCTIONS.length < 400,
			`EXA_INSTRUCTIONS must stay under Code Mode's 400-char limit (was ${EXA_INSTRUCTIONS.length})`,
		);

		const tools = exaTools(async () => {
			throw new Error("unused");
		});
		assert.deepEqual(
			tools.map((t) => t.name),
			[EXA_SEARCH, EXA_CONTENTS, EXA_FIND_SIMILAR],
		);
		for (const tool of tools) {
			assert.ok(tool.structuredOutputSchema, `${tool.name} must declare structuredOutputSchema`);
			assert.equal(
				"direct" in tool && (tool as { direct?: boolean }).direct,
				false,
				`${tool.name} must stay in Code Mode`,
			);
			assert.notEqual(tool.replay, "safe", `${tool.name} must not be marked replay: "safe"`);
		}
	});
});

describe("edic.exa Code Mode end-to-end", () => {
	let staged: Awaited<ReturnType<typeof stagePluginDir>>;
	let server: TestServer;
	let harness: TestHarness;
	let stub: StubExaServer;

	before(async () => {
		stub = new StubExaServer();
		await stub.start();
		staged = await stagePluginDir();
		server = await testServer({ plugins: [staged.dir, TEST_MODEL_PROVIDER] }, context);
		await waitForVault(server, context);
		harness = await testHarness(server, { plugins: [staged.dir] }, context);

		// Configure the seeded ExaConnectionKind to point at our local stub with an API key.
		const store = await thingsStore(server.host, context);
		const connPlace = (await store.placesIn(store.pi, context)).find((p) => p.kind === ExaConnectionKind.name)!;
		const adminUser = await owner(server, context);
		const adminClient = await server.client(adminUser, context);
		const conn = await adminClient.hold(
			ExaConnectionKind.contract,
			{ workspace: store.pi, thing: connPlace.thing },
			context,
		);
		try {
			await until(conn.state, (s) => s.kind === "live", within("conn live", context));
			const edit = withTicks(conn, "edit")!;
			await edit.configure({ baseUrl: stub.baseUrl, defaultMaxCharacters: 25_000, timeoutMs: 10_000 }, context);
			await edit.setApiKey({ apiKey: "exa_worker_secret_key" }, context);
			await until(edit.configured, (v) => v === true, within("conn configured", context));
		} finally {
			await conn.release();
		}
	});

	after(async () => {
		await harness?.close(context);
		await server?.close(context);
		await staged?.cleanup();
		await stub?.stop();
	});

	it("advertises edic__exa__tools in codemode and executes search -> contents -> grep in a script", async () => {
		stub.handler = (req) => {
			if (req.path === "/search") {
				return {
					status: 200,
					body: {
						requestId: "req_s1",
						resolvedSearchType: "auto",
						results: [
							{ id: "1", url: "https://docs.example.com/guide", title: "Guide", highlights: ["Uses Code Mode"] },
							{ id: "2", url: "https://blog.example.com/noise", title: "Noise", highlights: ["Unrelated"] },
						],
					},
				};
			}
			if (req.path === "/contents") {
				return {
					status: 200,
					body: {
						requestId: "req_c1",
						results: [
							{
								id: "1",
								url: "https://docs.example.com/guide",
								title: "Guide",
								text: "Intro paragraph.\nKEY_FACT: Pi Roam plugins use Chord schemas.\nFooter text.",
							},
						],
						statuses: [{ id: "https://docs.example.com/guide", status: "success" }],
					},
				};
			}
			return {
				status: 200,
				body: {
					requestId: "req_f1",
					results: [
						{ id: "3", url: "https://related.example.org/spec", title: "Spec", highlights: ["Related spec"] },
					],
				},
			};
		};

		const script = `
			const doc = await api("edic__exa__tools");
			const s = await tools.edic__exa__tools__search({ query: "pi roam code mode", numResults: 2 });
			const urls = s.results.filter((r) => r.url.includes("docs.example.com")).map((r) => r.url);
			const c = await tools.edic__exa__tools__contents({ urls });
			const matched = c.results.flatMap((r) =>
				(r.text ?? "").split("\\n").filter((line) => line.includes("KEY_FACT")).map((line) => ({ url: r.url, line }))
			);
			const sim = await tools.edic__exa__tools__find_similar({ url: urls[0], numResults: 1 });
			return {
				hasInstructions: typeof doc === "string" && doc.includes("Two-step workflow") && doc.includes("262144"),
				searchCount: s.results.length,
				matched,
				similarUrl: sim.results[0]?.url,
			};
		`;

		harness.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
			fauxAssistantMessage("Done."),
		]);

		await harness.ask("Research Pi Roam via Exa.", context);

		const codemodeSection = harness.sections().get("codemode") ?? "";
		assert.match(codemodeSection, /edic__exa__tools/);

		const toolResult = harness.results().find((r) => r.tool === "codemode");
		assert.ok(toolResult, "expected codemode tool result");
		assert.equal(toolResult.isError, false, `codemode failed: ${toolResult.text}`);
		assert.match(toolResult.text, /"hasInstructions":\s*true/);
		assert.match(toolResult.text, /"searchCount":\s*2/);
		assert.match(toolResult.text, /KEY_FACT: Pi Roam plugins use Chord schemas\./);
		assert.match(toolResult.text, /https:\/\/related\.example\.org\/spec/);
		// Ensure raw API key never appears in tool result.
		assert.ok(!toolResult.text.includes("exa_worker_secret_key"));
	});

	async function runSearch() {
		const code = `return await tools.edic__exa__tools__search({ query: "check access" });`;
		harness.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage("Done."),
		]);
		await harness.ask("Check Exa access.", context);
		const result = harness.results().findLast((r) => r.tool === "codemode");
		assert.ok(result);
		return result;
	}

	it("preserves sanitized HTTP diagnostics across the server/worker boundary", async () => {
		stub.handler = ({ apiKey }) => ({ status: 429, body: { message: `slow down ${apiKey}` } });
		const result = await runSearch();
		assert.equal(result.isError, true);
		assert.match(result.text, /rate limit reached \(HTTP 429\)/);
		assert.ok(!result.text.includes("exa_worker_secret_key"));
	});

	it("does not fall back to a parent key when overridden and retires the local secrets on deletion", async () => {
		const store = await thingsStore(server.host, context);
		const admin = await owner(server, context);
		const workspace = harness.workspace;
		const makeLocal = () =>
			store.make(
				{
					kind: ExaConnectionKind.name,
					key: "edic.exa.test-override",
					name: "Local Exa",
					workspace,
					input: { baseUrl: stub.baseUrl },
					by: { kind: "person", person: admin.person },
				},
				context,
			);
		const thing = await makeLocal();
		const client = await server.client(admin, context);
		const local = await client.hold(ExaConnectionKind.contract, { workspace, thing }, context);
		const secrets = await server.host.get(Secrets, {}, context);
		try {
			await until(local.state, (s) => s.kind === "live", within("local connection", context));
			const edit = withTicks(local, "edit")!;
			assert.equal(edit.configured.value, false);
			await harness.held(thing, (held) => held.ref.state.value.kind === "live", within("worker override", context));
			stub.handler = () => ({ status: 200, body: { results: [] } });
			stub.requests.length = 0;
			const denied = await runSearch();
			assert.match(denied.text, /API key is not configured/);
			assert.equal(stub.requests.length, 0);
			await edit.setApiKey({ apiKey: "exa_local_test_key" }, context);
			assert.equal((await runSearch()).isError, false);
			assert.equal(stub.requests.at(-1)?.apiKey, "exa_local_test_key");

			// A synthetic second binding lets us verify retirement without exposing the plugin's token.
			const token = await secrets.put({ thing, value: new Uint8Array([42]) }, context);
			await store.remove({ workspace, thing }, context);
			// Deletion is asynchronous. Re-making the same keyed Thing waits for its retirement job.
			assert.equal(await makeLocal(), thing);
			await assert.rejects(() => secrets.get({ thing, token }, context), valueUnavailable);
			await store.remove({ workspace, thing }, context);
			const parent = (await store.placesIn(store.pi, context)).find((p) => p.kind === ExaConnectionKind.name)!;
			await harness.held(
				parent.thing,
				(held) => held.ref.state.value.kind === "live",
				within("inherited again", context),
			);
			assert.equal((await runSearch()).isError, false);
			assert.equal(stub.requests.at(-1)?.apiKey, "exa_worker_secret_key");
		} finally {
			await local.release();
			await secrets.release();
		}
	});

	it("refuses a hidden connection while the tool switches remain enabled", async () => {
		const store = await thingsStore(server.host, context);
		const parent = (await store.placesIn(store.pi, context)).find((p) => p.kind === ExaConnectionKind.name)!;
		const workspace = harness.workspace;
		const item = { kind: "thing", thing: parent.thing } as const;
		await store.setSwitch({ workspace, item, shown: false }, context);
		try {
			stub.requests.length = 0;
			const denied = await runSearch();
			assert.equal(denied.isError, true);
			assert.match(denied.text, /connection is disabled or unavailable/);
			assert.equal(stub.requests.length, 0);
		} finally {
			await store.setSwitch({ workspace, item }, context);
		}
	});

	it("toggles ExaToolsKind switches without affecting the vaulted API key on ExaConnectionKind", async () => {
		stub.handler = () => ({ status: 200, body: { results: [] } });
		const store = await thingsStore(server.host, context);
		const toolsPlace = (await store.placesIn(store.pi, context)).find((p) => p.kind === ExaToolsKind.name)!;
		const adminUser = await owner(server, context);
		const adminClient = await server.client(adminUser, context);
		const switchSimilar = async (on: boolean) => {
			const toolsRef = await adminClient.hold(
				ExaToolsKind.contract,
				{ workspace: store.pi, thing: toolsPlace.thing },
				context,
			);
			try {
				await until(toolsRef.state, (s) => s.kind === "live", within("tools live", context));
				const edit = withTicks(toolsRef, "edit")!;
				await edit.switchTool({ tool: "find_similar", on }, context);
				await until(edit.disabled, (d) => d.includes("find_similar") === !on, within("disabled updated", context));
			} finally {
				await toolsRef.release();
			}

			// Wait until worker reflects the switch change.
			await harness.held(
				toolsPlace.thing,
				(held) => {
					const ref = held.ref as { disabled?: { value?: readonly string[] } };
					return ref.disabled?.value?.includes("find_similar") === !on;
				},
				within("worker sees switch", context),
			);
		};
		await switchSimilar(false);
		const script = `
			const searchRes = await tools.edic__exa__tools__search({ query: "still works" });
			return {
				searchOk: Array.isArray(searchRes.results),
				hasFindSimilar: "edic__exa__tools__find_similar" in tools,
			};
		`;

		harness.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
			fauxAssistantMessage("Verified switch."),
		]);

		await harness.ask("Check switches.", context);
		const toolResult = harness.results().findLast((r) => r.tool === "codemode");
		assert.ok(toolResult);
		assert.equal(toolResult.isError, false, `codemode failed: ${toolResult.text}`);
		assert.match(toolResult.text, /"searchOk":\s*true/);
		assert.match(toolResult.text, /"hasFindSimilar":\s*false/);

		// The v1 switch stores the encoded suffix, not the source verb. Re-enable it and run an old script.
		await switchSimilar(true);
		stub.requests.length = 0;
		const code = `return await tools.edic__exa__tools__find_similar({ url: "https://example.org/" });`;
		harness.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage("Verified compatibility."),
		]);
		await harness.ask("Check the saved script.", context);
		const result = harness.results().findLast((r) => r.tool === "codemode");
		assert.equal(result?.isError, false, result?.text);
		assert.deepEqual(
			stub.requests.map((r) => r.path),
			["/findSimilar"],
		);
		assert.equal(stub.requests[0]?.apiKey, "exa_worker_secret_key");
	});
});
