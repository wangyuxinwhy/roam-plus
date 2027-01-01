// A Pi tool boundary is not a completed ACP turn. Check what actually reached the CLI.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanupSessionResources, type Message, normalizeContext } from "@earendil-works/pi-roam/v1/worker";
import { ToolBridge } from "../agy/bridge.ts";
import { modelOf } from "../agy/model.ts";
import { streamAntigravity } from "../agy/provider.ts";
import { DEFAULTS, SNAPSHOT_ENV, snapshot } from "../policy.ts";

const user = (content: string): Message => ({ role: "user", timestamp: 0, content });
const tools = [{ name: "bash", description: "Synthetic", parameters: { type: "object", properties: {} } as never }];
const timeout = 8000;
const sessionId = "handoff";

async function handoff(t: TestContext, script: string) {
	const folder = mkdtempSync(join(tmpdir(), "agy-handoff-"));
	const log = join(folder, "log");
	const original = process.env;
	process.env = {
		PATH: original.PATH,
		HOME: folder,
		FAKE_AGY_LOG: log,
		FAKE_AGY_WRONG_LEVEL: "1",
		PI_ANTIGRAVITY_COMMAND: fileURLToPath(new URL("fake-agy.mjs", import.meta.url)),
	};
	t.after(() => {
		cleanupSessionResources(sessionId);
		process.env = original;
		rmSync(folder, { recursive: true, force: true });
	});
	const sent = (method: string | undefined) =>
		readFileSync(log, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line))
			.filter((m) => m.method === method);
	const env = { [SNAPSHOT_ENV]: JSON.stringify(snapshot({ revision: 1, policy: DEFAULTS }, 0)) };
	const ask = (messages: Message[], id = "neon", reasoning: "low" | "high" = "low") =>
		streamAntigravity(
			modelOf({ id, name: id, contextWindow: 500000, levels: ["low", "high"] }),
			normalizeContext({ systemPrompt: "Be Pi.", messages, tools }),
			{ sessionId, env, reasoning, signal: t.signal },
		).result();
	const start = user(`handoff:${script}`);
	const first = await ask([start]);
	assert.equal(first.stopReason, "toolUse", first.errorMessage);
	const call = first.content.find((block) => block.type === "toolCall");
	assert.ok(call && call.name === "bash");
	const history: Message[] = [
		start,
		first,
		{
			role: "toolResult",
			toolCallId: call.id,
			toolName: call.name,
			isError: false,
			content: [{ type: "text", text: "pi-result" }],
			timestamp: 0,
		},
		user("new-instruction"),
	];
	return { ask, history, sent, cache: join(folder, ".cache", "pi", "edgardo.antigravity", "v1") };
}

for (const mode of ["warm", "cold", "collect"]) {
	it(`checks delivery after the MCP wait expires: ${mode}`, { timeout }, async (t) => {
		// Fire only the bridge deadline, immediately before Pi supplies its result. No wall-clock race with the CLI.
		const timers = t.mock.method(globalThis, "setTimeout");
		const { ask, history, sent, cache } = await handoff(t, mode === "collect" ? "collect" : "abandon");
		const deadline = timers.mock.calls.find((c) => c.arguments[1] === DEFAULTS.waitSeconds * 1000);
		timers.mock.restore();
		assert.ok(deadline);
		deadline.arguments[0]();
		const answer = await ask(history);
		const results = sent("test/result");
		assert.match(results[0]?.result.content[0].text, /Still running/);
		assert.equal(sent("session/prompt").length, 1);
		if (mode === "collect") {
			assert.equal(answer.stopReason, "stop", answer.errorMessage);
			assert.equal(results.length, 2);
			assert.match(JSON.stringify(results[1]), /pi-result.*new-instruction/);
			cleanupSessionResources(sessionId);
			const follow = await ask([...history, answer, user("echo next")]);
			assert.equal(follow.stopReason, "stop", follow.errorMessage);
			assert.equal(sent("session/resume").length, 1);
			assert.deepEqual(sent("session/prompt")[1].params.prompt, [{ type: "text", text: "echo next" }]);
			return;
		}
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /not collected|not delivered/i);
		assert.equal(results.length, 1);
		assert.deepEqual(existsSync(cache) ? readdirSync(cache) : [], []);
		if (mode === "cold") cleanupSessionResources(sessionId);
		const follow = await ask([...history, user("echo next")]);
		assert.equal(follow.stopReason, "stop", follow.errorMessage);
		assert.equal(sent("session/resume").length, 0);
		assert.equal(sent("session/new").length, 2);
		assert.match(JSON.stringify(sent("session/prompt")[1].params.prompt), /pi-result.*new-instruction.*echo next/);
	});
}

for (const [id, level] of [
	["carbon", "low"],
	["neon", "high"],
] as const) {
	it(`rejects a switch to ${id}/${level} before delivering MCP results`, { timeout }, async (t) => {
		const { ask, history, sent } = await handoff(t, "once");
		const settle = t.mock.method(ToolBridge.prototype, "settle");
		const answer = await ask(history, id, level);
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /model or thinking/i);
		assert.equal(settle.mock.callCount(), 0);
		assert.equal(sent("test/result").length, 0);
		assert.equal(sent("session/prompt").length, 1);
		assert.equal(sent("session/set_config_option").length, 0);
		assert.ok(!answer.content.some((b) => b.type === "toolCall"));
	});
}

it("delivers the original result but refuses a second call to a removed Pi tool", { timeout }, async (t) => {
	const { ask, history, sent } = await handoff(t, "again");
	const answer = await ask([
		...history,
		{ role: "system", timestamp: 0, content: "", toolsRemoved: [{ name: "bash" }] },
	]);
	assert.equal(answer.stopReason, "stop", answer.errorMessage);
	assert.ok(!answer.content.some((b) => b.type === "toolCall"));
	assert.equal(sent("session/prompt").length, 1);
	const results = sent("test/result");
	assert.match(JSON.stringify(results[0]), /pi-result.*new-instruction/);
	const permission = sent(undefined).at(-1);
	if (results.length === 2) assert.equal(results[1].result.isError, true);
	else assert.equal(permission?.result.outcome.optionId, "deny");
});
