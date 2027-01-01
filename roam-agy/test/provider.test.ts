// Antigravity as a model provider against the scripted `agy acp`: Pi's tools run in the middle of its turn, its own
// are refused, and each request sends only what its session hasn't seen.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AssistantMessage,
	cleanupSessionResources,
	type Message,
	normalizeContext,
	type SimpleStreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import { modelOf, offeredModels } from "../agy/model.ts";
import { streamAntigravity } from "../agy/provider.ts";

import { DEFAULTS, type Policy, SNAPSHOT_ENV, snapshot } from "../policy.ts";

const env = { [SNAPSHOT_ENV]: JSON.stringify(snapshot({ revision: 1, policy: DEFAULTS }, 8765)) };
const model = modelOf({ id: "neon", name: "Neon", contextWindow: 1_000_000, levels: ["low", "high"] });
const tools = [
	{ name: "bash", description: "Runs a command", parameters: { type: "object", properties: {} } as never },
];

let folder: string;
const home = process.env.HOME;
const cacheDir = (base = folder) => join(base, ".cache", "pi", "edgardo.antigravity", "v1");
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "antigravity-provider-test-"));
	process.env.HOME = folder;
	process.env.PI_ANTIGRAVITY_COMMAND = fileURLToPath(new URL("fake-agy.mjs", import.meta.url));
	process.env.FAKE_AGY_LOG = join(folder, "log");
	process.env.PI_ANTIGRAVITY_CONFIG = join(folder, "provider.json");
});
afterEach(() => {
	cleanupSessionResources("c1");
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	delete process.env.FAKE_AGY_LOST;
	delete process.env.FAKE_AGY_CANCEL;
	for (const name of [
		"PI_ANTIGRAVITY_COMMAND",
		"FAKE_AGY_LOG",
		"FAKE_AGY_SIGNED_OUT",
		"PI_ANTIGRAVITY_CONFIG",
		"FAKE_AGY_OLD",
		"FAKE_AGY_FALLBACK",
		"FAKE_AGY_WRONG",
		"FAKE_AGY_WRONG_LEVEL",
	])
		delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

const user = (content: string): Message => ({ role: "user", content, timestamp: 0 });
const result = (toolCallId: string, text: string): Message => ({
	role: "toolResult",
	toolCallId,
	toolName: "bash",
	content: [{ type: "text", text }],
	isError: false,
	timestamp: 0,
});
const ask = (messages: Message[], options: SimpleStreamOptions = {}): Promise<AssistantMessage> =>
	streamAntigravity(model, normalizeContext({ systemPrompt: "Be Pi.", messages, tools }), {
		sessionId: "c1",
		env,
		...options,
	}).result();
const textOf = ({ content }: AssistantMessage) =>
	content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
const callsOf = ({ content }: AssistantMessage) =>
	content.flatMap((block) => (block.type === "toolCall" ? [block] : []));
/** The fake appends JSONL. A poll may see only part of a large append, even before its first LF. */
function sent(method: string, mode: "poll" | "complete" = "complete") {
	const log = readFileSync(join(folder, "log"), "utf8");
	if (mode === "complete") assert.ok(log.endsWith("\n"), "Incomplete fake ACP log record");
	return log
		.split("\n")
		.slice(0, -1)
		.map((line) => JSON.parse(line))
		.filter((message) => message.method === method);
}

it("polls only newline-terminated fake log records and rejects complete bad lines", () => {
	const log = join(folder, "log");
	const first = { method: "test/result", result: "first" };
	const second = { method: "test/result", result: "large".repeat(50000) };
	const line = JSON.stringify(second);
	writeFileSync(log, "");
	assert.deepEqual(sent("test/result", "poll"), []);
	appendFileSync(log, `${JSON.stringify(first)}\n${line.slice(0, 2589)}`);
	assert.deepEqual(sent("test/result", "poll"), [first]);
	assert.throws(() => sent("test/result"), /Incomplete fake ACP log record/);
	appendFileSync(log, line.slice(2589));
	assert.deepEqual(sent("test/result", "poll"), [first]);
	appendFileSync(log, "\n");
	assert.deepEqual(sent("test/result", "poll"), [first, second]);
	appendFileSync(log, '{"method":"broken\n');
	assert.throws(() => sent("test/result", "poll"), SyntaxError);
	assert.throws(() => sent("test/result"), SyntaxError);
});

it("uses a private managed agent and preserves it across a tool change until cleanup", async () => {
	const first = await ask([user("echo one")]);
	assert.equal(first.stopReason, "stop", first.errorMessage);
	const { cwd, _meta } = sent("session/new")[0].params;
	assert.doesNotMatch(_meta.antigravity.systemPrompt.append, /web search works/);
	const agent = join(cwd, ".agents", "agents", "pi-managed.md");
	const definition = readFileSync(agent, "utf8");
	assert.match(definition, /inheritCustomizations: false/);
	assert.match(definition, /excludeDefaultComponents: true/);
	assert.match(definition, /tools: \[\]/);
	assert.doesNotMatch(definition, /Be Pi/);
	writeFileSync(join(folder, "provider.json"), '{"sandbox":false}');
	const second = await streamAntigravity(
		model,
		normalizeContext({ systemPrompt: "Be Pi.", messages: [user("echo one"), first, user("echo two")], tools: [] }),
		{
			sessionId: "c1",
			env: {
				[SNAPSHOT_ENV]: JSON.stringify(
					snapshot({ revision: 2, policy: { ...DEFAULTS, sandbox: false, nativeTools: ["search_web"] } }, 9999),
				),
			},
		},
	).result();
	assert.equal(second.stopReason, "stop", second.errorMessage);
	assert.equal(sent("session/resume")[0].params.cwd, cwd);
	assert.equal(readFileSync(agent, "utf8"), definition);
	assert.deepEqual(
		sent("initialize").map((m) => m.port),
		["8765", "8765"],
	);
	const flags = ["acp", "--agent=pi-managed", "--sandbox", "--disable-telemetry"];
	assert.deepEqual(
		sent("initialize").map((m) => m.argv),
		[flags, flags],
	);
	cleanupSessionResources("c1");
	assert.equal(existsSync(cwd), false);
});

it("fails closed without a valid authorize snapshot", async () => {
	for (const value of [
		undefined,
		"{}",
		"bad",
		...[
			{ version: 1 },
			{ version: 3 },
			{ nativeTools: undefined },
			{ nativeTools: ["search_web", "search_web"] },
			{ nativeTools: ["*"] },
			{ nativeTools: ["mcp_pi_bash"] },
			{ nativeTools: ["search_web\ntools: [run_command]"] },
			{ proxyPort: 65536 },
			{ idleMinutes: 0 },
			{ waitSeconds: 151 },
			{ revision: 0 },
		].map((change) => JSON.stringify({ ...JSON.parse(env[SNAPSHOT_ENV]), ...change })),
	]) {
		const answer = await ask([user("echo hi")], { env: value === undefined ? {} : { [SNAPSHOT_ENV]: value } });
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /snapshot/);
	}
	assert.equal(existsSync(join(folder, "log")), false);
});

for (const key of ["FAKE_AGY_OLD", "FAKE_AGY_FALLBACK"]) {
	it(`does not prompt or retry with a different profile on ${key}`, async () => {
		process.env[key] = "1";
		const answer = await ask([user("echo hi")]);
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /Pi-managed/);
		assert.equal(sent("session/prompt").length, 0);
		assert.equal(sent("initialize").length, 1);
	});
}

it("reports an executor error even on end_turn, but preserves a model quoting the same text", async () => {
	const failed = await ask([user("executor error")]);
	assert.equal(failed.stopReason, "error");
	assert.match(textOf(failed), /failed to construct/);
	const quoted = await ask([user("quote diagnostic")]);
	assert.equal(quoted.stopReason, "stop");
	assert.equal(sent("session/new").length, 2);
});

it("runs Pi's tools in the middle of one turn, both calls at once, and takes a message sent meanwhile", async () => {
	const first = await ask([user("two tools")]);
	assert.equal(first.stopReason, "toolUse");
	assert.equal(textOf(first), "Looking.");
	const calls = callsOf(first);
	assert.deepEqual(calls.map((call) => call.arguments).toSorted(), [{ command: "ls" }, { command: "pwd" }]);
	assert.equal(first.usage.totalTokens, 110);

	const results = calls.map((call, index) => result(call.id, `out${index}`));
	const second = await ask([user("two tools"), first, ...results, user("hurry")]);
	assert.equal(second.stopReason, "stop", second.errorMessage);
	assert.match(textOf(second), /out0/);
	assert.match(textOf(second), /out1/);
	assert.match(textOf(second), /hurry/);
	const system = sent("session/new")[0].params._meta.antigravity.systemPrompt.append;
	const tag = system.match(/<(pi_update_[0-9a-f-]+)>/)?.[1];
	assert.ok(tag);
	assert.ok(textOf(second).includes(`<${tag}>`) && textOf(second).includes(`</${tag}>`));
	assert.equal(second.usage.totalTokens, 125);
	assert.equal(sent("session/prompt").length, 1);
});

it("sends only what is new, and tells the conversation again when Pi changed it", async () => {
	const first = await ask([user("echo one")]);
	const second = await ask([user("echo one"), first, user("echo two")]);
	assert.equal(textOf(second), '["echo two"]');
	assert.equal(sent("session/new").length, 1);
	// Compacted: the previous answers are gone. Retelling in the old session would leave its old memory intact.
	const third = await ask([user("Summary: we said one and two."), user("echo three")], {
		env: { [SNAPSHOT_ENV]: JSON.stringify(snapshot({ revision: 2, policy: DEFAULTS }, 9234)) },
	});
	assert.deepEqual(
		sent("initialize").map((m) => m.port),
		["8765", "9234"],
	);
	assert.match(textOf(third), /Summary/);
	assert.equal(sent("session/new").length, 2);
	assert.equal(sent("session/resume").length, 0);
	const elsewhere = { ...first, responseId: "other", provider: "x", model: "y" } as AssistantMessage;
	const fourth = await ask([user("echo a"), elsewhere, user("echo b")]);
	assert.match(textOf(fourth), /<conversation>.*echo a.*Assistant.*echo b/s);
});

it("keeps the session for an incremental Code Mode namespace update", async () => {
	const first = await ask([user("echo one")]);
	const delta: Message = {
		role: "system",
		content: "",
		timestamp: 1,
		sections: { codemode: "local__daemons__daemon" },
	};
	const second = await ask([user("echo one"), first, delta, user("echo tools")]);
	assert.equal(second.stopReason, "stop", second.errorMessage);
	assert.match(textOf(second), /pi_instructions_update.*local__daemons__daemon/);
	assert.equal(sent("session/new").length, 1);
});

for (const [reason, expected] of [
	["cancelled", "aborted"],
	["refusal", "error"],
	["max_turn_requests", "error"],
	["unrecognized", "error"],
	["", "error"],
	["end_turn", "stop"],
	["max_tokens", "length"],
] as const) {
	it(`maps ${reason || "a missing stop reason"} to ${expected} and keeps streamed text`, async () => {
		const input = user(`finish:${reason}`);
		const answer = await ask([input]);
		assert.equal(answer.stopReason, expected, answer.errorMessage);
		assert.equal(textOf(answer), "partial");
		if (expected === "aborted" || expected === "error") {
			assert.ok(answer.errorMessage?.includes(reason || "missing stop reason"));
			const next = await ask([input, answer, user("echo retry")]);
			assert.equal(next.stopReason, "stop", next.errorMessage);
			assert.equal(sent("session/new").length, 2);
		}
	});
}

it("refuses Antigravity's own tools and sends it on", async () => {
	const answer = await ask([user("own tool")]);
	assert.equal(textOf(answer), "nudged");
	assert.equal(answer.stopReason, "stop");
});

it("discards an interrupted partial answer, and the next request starts afresh", async () => {
	const stop = new AbortController();
	const hanging = ask([user("hang")], { signal: stop.signal });
	setTimeout(() => stop.abort(), 300);
	assert.equal((await hanging).stopReason, "aborted");
	assert.match(textOf(await ask([user("hang"), user("echo again")])), /echo again/);
	assert.equal(sent("session/new").length, 2);
});

it("goes on in a new session when the one with the open calls is gone", async () => {
	const first = await ask([user("two tools")]);
	cleanupSessionResources("c1");
	const calls = callsOf(first);
	const answer = await ask([user("two tools"), first, ...calls.map(({ id }) => result(id, "late")), user("echo on")]);
	assert.match(textOf(answer), /Result of bash.*late.*echo on/s);
});

it("answers with an error when its session can't even be made", { timeout: 10_000 }, async () => {
	const before = process.env.TMPDIR;
	process.env.TMPDIR = join(folder, "gone");
	try {
		const answer = await ask([user("echo hi")]);
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /ENOENT/);
	} finally {
		if (before === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = before;
	}
});

it("gives Pi's instructions to the session, and says when nobody is signed in", async () => {
	await ask([user("echo hi")]);
	assert.match(sent("session/new")[0].params._meta.antigravity.systemPrompt.append, /Be Pi\./);
	cleanupSessionResources("c1");
	process.env.FAKE_AGY_SIGNED_OUT = "1";
	const answer = await ask([user("echo hi")]);
	assert.equal(answer.stopReason, "error");
	assert.match(answer.errorMessage ?? "", /agy login/);
});

it("lists the models agy offers, each with its window, and no thinking when it has none", async () => {
	const { models: offered } = await offeredModels(0);
	assert.deepEqual(sent("initialize")[0].argv, ["acp"]);
	assert.deepEqual(offered, [
		{ id: "neon", name: "Neon", contextWindow: 1_000_000, levels: [] },
		{ id: "carbon", name: "Carbon", contextWindow: 500_000, levels: [] },
	]);
	assert.equal(modelOf(offered[0]!).name, "Neon");
	assert.equal(modelOf(offered[0]!).reasoning, false);
});

it("exposes exactly the selected native tools, not approvals; a new session resets to its own list", async () => {
	const enabled = {
		[SNAPSHOT_ENV]: JSON.stringify(
			snapshot({ revision: 2, policy: { ...DEFAULTS, nativeTools: ["search_web", "write_file"] } }, 0),
		),
	};
	const answer = await ask([user("own tool")], { env: enabled });
	assert.equal(textOf(answer), "nudged");
	const definition = (i: number) =>
		readFileSync(join(sent("session/new")[i].params.cwd, ".agents/agents/pi-managed.md"), "utf8");
	assert.match(definition(0), /^tools: \["search_web","write_file"\]$/m);
	assert.match(definition(0), /^commandExecutionPolicy: off$/m);
	assert.doesNotMatch(definition(0), /Use only the session's Pi MCP tools/);
	cleanupSessionResources("c1");
	const fresh = await ask([user("echo ok")]);
	assert.equal(fresh.stopReason, "stop");
	assert.match(definition(1), /^tools: \[\]$/m);
});

// Compare the actual ACP and MCP payloads, not the fake model's recollection.
const picture = {
	type: "image" as const,
	mimeType: "image/png",
	data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=",
};
const illustrated: Message = {
	role: "user",
	timestamp: 0,
	content: [{ type: "text", text: "before-img" }, picture, { type: "text", text: "after-img" }],
};
const update = (value: string | null): Extract<Message, { role: "system" }> => ({
	role: "system",
	timestamp: 0,
	content: "",
	sections: { skills: value },
});
const prompts = () =>
	sent("session/prompt").map((call) => call.params.prompt as { type: string; text?: string; data?: string }[]);
function verifyImage(blocks: ReturnType<typeof prompts>[number]) {
	const at = blocks.findIndex((block) => block.type === "image");
	assert.equal(blocks.filter((block) => block.type === "image").length, 1);
	assert.deepEqual(blocks[at], picture);
	assert.match(blocks[at - 1]?.text ?? "", /before-img/);
	assert.match(blocks[at + 1]?.text ?? "", /after-img/);
}

it("keeps the same ordered user image on a warm turn, across a provider switch and after cleanup", async () => {
	const start = user("echo start");
	const first = await ask([start]);
	const a = await ask([start, first, illustrated]);
	verifyImage(prompts()[1]!);
	const other = {
		...a,
		provider: "external",
		responseId: "other",
		content: [{ type: "text", text: "other-answer" }],
	} as AssistantMessage;
	const history = [start, first, illustrated, a, illustrated, other, user("echo back")];
	await ask(history);
	verifyImage(prompts()[2]!);
	assert.match(JSON.stringify(prompts()[2]), /other-answer/);
	assert.equal(sent("session/new").length, 1);
	cleanupSessionResources("c1");
	await ask([illustrated, other, user("echo again")]);
	verifyImage(prompts()[3]!);
});

it("keeps image-only and mixed follow-ups with parallel MCP results exactly once", async () => {
	const start = user("two tools");
	const first = await ask([start]);
	const done = callsOf(first).map(({ id }) => result(id, "value"));
	await ask([
		start,
		first,
		...done,
		illustrated,
		update("new-skill"),
		{ role: "user", content: [picture], timestamp: 1 },
	]);
	const results = sent("test/result").map((m) => m.result.content);
	assert.equal(results.length, 2);
	const withNote = results.filter((blocks) => JSON.stringify(blocks).includes("before-img"));
	assert.equal(withNote.length, 1);
	const blocks = withNote[0];
	assert.equal(blocks.filter((b: { type: string }) => b.type === "image").length, 2);
	const at = blocks.findIndex((b: { text?: string }) => b.text?.includes("new-skill"));
	verifyImage(blocks.slice(0, at));
	assert.deepEqual(
		blocks.slice(at).filter((b: { type: string }) => b.type === "image"),
		[picture],
	);
	assert.equal(sent("session/prompt").length, 1);
});

it("replays the complete Pi-selected tool output with images, errors and call IDs, never private fields", async () => {
	const start = user("two tools");
	const first = await ask([start]);
	const [x, y] = callsOf(first);
	cleanupSessionResources("c1");
	const long = `${"z".repeat(135000)}tail-marker`;
	const tool: Message = {
		role: "toolResult",
		toolCallId: x!.id,
		toolName: "bash",
		isError: true,
		content: [{ type: "text", text: long }, picture],
		details: { private: "detail-hidden" },
		timestamp: 0,
	};
	const prior: AssistantMessage = {
		...first,
		content: [{ type: "thinking", thinking: "thinking-hidden" }, ...first.content],
	};
	const small = { ...model, contextWindow: 65536 };
	const answer = await streamAntigravity(
		small,
		normalizeContext({
			systemPrompt: "Be Pi.",
			messages: [start, prior, tool, result(y!.id, "other-marker"), user("continue")],
			tools,
		}),
		{ sessionId: "c1", env },
	).result();
	assert.equal(answer.stopReason, "stop");
	const prompt = prompts()[1]!;
	assert.deepEqual(
		prompt.filter((b) => b.type === "image"),
		[picture],
	);
	const content = prompt.map((b) => b.text).join("");
	assert.ok(content.includes(long) && content.includes("other-marker") && content.includes("failed"));
	for (const call of [x!, y!]) assert.equal(content.split(call.id).length, 3);
	assert.ok(!/thinking-hidden|detail-hidden|\[cut\]|Earlier messages left out/.test(content));
});

it("rebuilds even if an edited prefix or compaction retained the last response ID", async () => {
	const first = await ask([user("echo original")]);
	await ask([user("replacement-summary"), first, user("echo next")]);
	assert.equal(sent("session/new").length, 2);
	assert.match(JSON.stringify(prompts()[1]), /replacement-summary/);
});

it("starts cold with only Pi's effective sections, then sends incremental changes once", async () => {
	const history = [update("stale"), update(null), update("active"), user("echo one")];
	const first = await ask(history);
	const opening = sent("session/new")[0].params._meta.antigravity.systemPrompt.append;
	assert.match(opening, /active/);
	assert.doesNotMatch(opening, /stale/);
	assert.doesNotMatch(JSON.stringify(prompts()[0]), /stale|active/);
	await ask([...history, first, update(null), user("echo two")]);
	assert.match(JSON.stringify(prompts()[1]), /Removed system prompt section/);
});

it("replays interleaved results and user messages in order without changing launch policy", async () => {
	const start = user("two tools");
	const first = await ask([start]);
	const [a, b] = callsOf(first);
	const history = [start, first, result(a!.id, "first-output"), illustrated, result(b!.id, "other-output")];
	const answer = await ask(history, {
		env: { [SNAPSHOT_ENV]: JSON.stringify(snapshot({ revision: 2, policy: DEFAULTS }, 9876)) },
	});
	assert.equal(answer.stopReason, "stop", answer.errorMessage);
	assert.deepEqual(
		sent("initialize").map((m) => m.port),
		["8765", "8765"],
	);
	assert.equal(sent("session/new").length, 2);
	const replay = prompts()[1]!;
	assert.match(JSON.stringify(replay), /first-output.*before-img.*after-img.*other-output/);
	verifyImage(replay);
	await ask([...history, answer, user("echo after replay")]);
	assert.deepEqual(prompts()[2], [{ type: "text", text: "echo after replay" }]);
});

it("opens a resumed process with current instructions, without a second copy in its prompt", async () => {
	const start = user("echo start");
	const first = await ask([start]);
	const change: Message = { ...update("replacement"), toolsRemoved: [{ name: "bash" }] };
	await ask([start, first, change, user("echo resumed")]);
	assert.match(sent("session/resume")[0].params._meta.antigravity.systemPrompt.append, /replacement/);
	assert.deepEqual(prompts()[1], [{ type: "text", text: "echo resumed" }]);
});

it("delivers long tool results and follow-ups over MCP without restarting the turn", async () => {
	const start = user("two tools");
	const first = await ask([start]);
	const [a, b] = callsOf(first);
	const long = `${"字".repeat(24000)}middle-marker${"文".repeat(24000)}`;
	const output: Message = {
		role: "toolResult",
		toolName: "bash",
		toolCallId: a!.id,
		isError: false,
		timestamp: 0,
		content: [{ type: "text", text: long }, picture, { type: "text", text: "tail-marker" }],
	};
	const history = [start, first, output, result(b!.id, "other-output"), illustrated];
	const answer = await ask(history);
	assert.equal(answer.stopReason, "stop", answer.errorMessage);
	const results = sent("test/result").map((m) => m.result.content);
	assert.equal(results.length, 2);
	assert.deepEqual(
		results.find((blocks) => blocks[0].text === long),
		output.content,
	);
	verifyImage(results.find((blocks) => blocks[0].text === "other-output"));
	assert.equal(prompts().length, 1);
	await ask([...history, answer, user("echo next")]);
	assert.deepEqual(prompts()[1], [{ type: "text", text: "echo next" }]);
	assert.equal(sent("session/new").length, 1);
	assert.equal(sent("session/resume").length, 0);
});

it("recovers an idle worker from a private pointer, without persisting any prompt or output", async () => {
	const start = user("echo confidential-marker");
	const first = await ask([start]);
	cleanupSessionResources("c1");
	const dir = cacheDir();
	const files = readdirSync(dir);
	assert.equal(files.length, 1);
	const file = join(dir, files[0]!);
	assert.equal(statSync(dir).mode & 0o777, 0o700);
	assert.equal(statSync(file).mode & 0o777, 0o600);
	assert.doesNotMatch(readFileSync(file, "utf8"), /confidential-marker|Be Pi|proxyPort|nativeTools/);
	const second = await ask([start, first, user("echo next")]);
	assert.equal(second.stopReason, "stop", second.errorMessage);
	assert.equal(sent("session/new").length, 1);
	assert.equal(sent("session/resume").length, 1);
	assert.deepEqual(prompts()[1], [{ type: "text", text: "echo next" }]);
	await ask([start, first, user("echo next"), second, user("two tools")]);
	assert.deepEqual(readdirSync(dir), []);
});

async function budgetedTurn(messages: Message[], content: string, maxContextWindow: number, revision: number) {
	messages.push(user(content));
	const launch = snapshot({ revision, policy: { ...DEFAULTS, maxContextWindow } }, 8765);
	const answer = await streamAntigravity(
		{ ...model, contextWindow: maxContextWindow },
		normalizeContext({ systemPrompt: "Be Pi.", messages, tools }),
		{ sessionId: "c1", env: { [SNAPSHOT_ENV]: JSON.stringify(launch) } },
	).result();
	assert.equal(answer.stopReason, "stop", answer.errorMessage);
	messages.push(answer);
}

// Each request fits, but replaying all 210,000 bytes would hit the CLI input guard.
async function longHistory() {
	const messages: Message[] = [];
	for (const letter of "ABC") await budgetedTurn(messages, letter.repeat(70_000), 262144, 1);
	assert.deepEqual(
		prompts().map((blocks) => blocks.map((b) => b.text?.length)),
		[[70_000], [70_000], [70_000]],
	);
	assert.equal(readdirSync(cacheDir()).length, 1);
	return messages;
}

for (const [label, cold, budget, revision] of [
	["unchanged launch", true, 262144, 1],
	["warm budget edit", false, 362144, 2],
	["budget edit after cleanup", true, 362144, 2],
	["no-op save after cleanup", true, 262144, 2],
] as const) {
	it(`keeps long history incremental: ${label}`, async () => {
		const messages = await longHistory();
		if (cold) cleanupSessionResources("c1");
		await budgetedTurn(messages, "next?", budget, revision);
		assert.equal(sent("session/new").length, 1);
		assert.equal(sent("session/resume").length, cold ? 1 : 0);
		assert.deepEqual(prompts().slice(3), [[{ type: "text", text: "next?" }]]);
	});
}

for (const scenario of ["warm model", "cold model", "changed tools", "thinking level", "startup"]) {
	it(`preserves the idle checkpoint before prompt submission: ${scenario}`, async () => {
		const level = scenario === "thinking level";
		const startup = scenario === "startup";
		if (!startup) process.env[level ? "FAKE_AGY_WRONG_LEVEL" : "FAKE_AGY_WRONG"] = "1";
		const messages = await longHistory();
		if (scenario === "cold model" || startup) cleanupSessionResources("c1");
		const command = process.env.PI_ANTIGRAVITY_COMMAND!;
		if (startup) process.env.PI_ANTIGRAVITY_COMMAND = join(folder, "missing-agy");
		messages.push(user("pending"));
		const failed = await streamAntigravity(
			level || startup ? model : { ...model, id: "carbon" },
			normalizeContext({ systemPrompt: "Be Pi.", messages, tools: scenario === "changed tools" ? [] : tools }),
			{ sessionId: "c1", env, ...(level ? { reasoning: "high" } : {}) },
		).result();
		process.env.PI_ANTIGRAVITY_COMMAND = command;
		assert.equal(failed.stopReason, "error");
		assert.match(
			failed.errorMessage ?? "",
			startup ? /isn't installed/ : level ? /confirm.*thinking level/ : /confirm.*model/,
		);
		assert.equal(prompts().length, 3);
		const resumes = scenario === "cold model" || scenario === "changed tools" ? 1 : 0;
		assert.equal(sent("session/resume").length, resumes);
		// Pi keeps the unsent user request, not the error assistant. Retry it alone or with a follow-up.
		cleanupSessionResources("c1");
		const pending = [{ type: "text", text: "pending" }];
		if (scenario !== "cold model") {
			messages.push(user("next?"));
			pending.push({ type: "text", text: "next?" });
		}
		const next = await ask(messages);
		assert.equal(next.stopReason, "stop", next.errorMessage);
		assert.equal(sent("session/new").length, 1);
		assert.equal(sent("session/resume").length, resumes + 1);
		assert.equal(sent("session/resume")[resumes].params.sessionId, "s1");
		assert.deepEqual(
			sent("session/set_config_option").map(({ params }) => params.value),
			startup ? [] : [level ? "high" : "carbon"],
		);
		assert.deepEqual(prompts().slice(3), [pending]);
	});
}

for (const scenario of ["crash", "lost", "wrong-id"]) {
	it(`never restores an unsafe checkpoint: ${scenario}`, async () => {
		const messages = await longHistory();
		cleanupSessionResources("c1");
		const submitted = scenario === "crash";
		if (!submitted) process.env.FAKE_AGY_LOST = scenario === "lost" ? "1" : "wrong-id";
		messages.push(user(submitted ? "crash" : "pending"));
		const failed = await ask(messages);
		delete process.env.FAKE_AGY_LOST;
		assert.equal(failed.stopReason, "error");
		assert.match(
			failed.errorMessage ?? "",
			submitted ? /CLI ended/ : scenario === "lost" ? /history replay/ : /different session/,
		);
		assert.deepEqual(readdirSync(cacheDir()), []);
		const next = await ask([...messages, user("next?")]);
		assert.equal(next.stopReason, "error");
		assert.match(next.errorMessage ?? "", /history replay/);
		assert.equal(sent("session/new").length, 1);
		assert.equal(sent("session/resume").length, 1);
		assert.deepEqual(prompts().slice(3), submitted ? [[{ type: "text", text: "crash" }]] : []);
	});
}

it("keeps the idle checkpoint when aborted during resume", { timeout: 8000 }, async () => {
	const messages = await longHistory();
	cleanupSessionResources("c1");
	const file = join(cacheDir(), readdirSync(cacheDir())[0]!);
	const original = JSON.parse(readFileSync(file, "utf8"));
	process.env.FAKE_AGY_LOST = "hang";
	messages.push(user("pending"));
	const stop = new AbortController();
	const pending = ask(messages, { signal: stop.signal });
	await waitForRequest("session/resume");
	stop.abort();
	assert.equal((await pending).stopReason, "aborted");
	delete process.env.FAKE_AGY_LOST;
	assert.equal(prompts().length, 3);
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), original);
	const next = await ask([...messages, user("next?")]);
	assert.equal(next.stopReason, "stop", next.errorMessage);
	assert.equal(sent("session/new").length, 1);
	assert.deepEqual(
		sent("session/resume").map(({ params }) => params.sessionId),
		["s1", "s1"],
	);
	assert.deepEqual(prompts().slice(3), [
		[
			{ type: "text", text: "pending" },
			{ type: "text", text: "next?" },
		],
	]);
});

it("retires the idle checkpoint on unconfirmed abort after submission", { timeout: 8000 }, async () => {
	process.env.FAKE_AGY_CANCEL = "ignore";
	const messages = await longHistory();
	messages.push(user("quiet hang"));
	const stop = new AbortController();
	const pending = ask(messages, { signal: stop.signal });
	await waitForRequest("session/prompt", 4);
	stop.abort();
	assert.equal((await pending).stopReason, "aborted");
	assert.deepEqual(readdirSync(cacheDir()), []);
	const next = await ask([...messages, user("next?")]);
	assert.equal(next.stopReason, "error");
	assert.match(next.errorMessage ?? "", /history replay/);
	assert.equal(sent("session/resume").length, 0);
	assert.equal(sent("session/new").length, 1);
	assert.deepEqual(prompts().slice(3), [[{ type: "text", text: "quiet hang" }]]);
});

for (const revision of [1, 2]) {
	it(`reads a 0.9.1 pointer only for its original launch: revision ${revision}`, async () => {
		const start = user("echo original");
		const first = await ask([start]);
		assert.equal(first.stopReason, "stop", first.errorMessage);
		cleanupSessionResources("c1");
		// Freeze the 0.9.1 reader's path and full binding independently of the current writer.
		const digest = (parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
		const file = join(cacheDir(), `${digest(["c1", "Be Pi."])}.json`);
		const pointer = JSON.parse(readFileSync(file, "utf8"));
		assert.equal(pointer.revision, 1);
		assert.equal(pointer.binding, digest([file, env[SNAPSHOT_ENV]]));
		assert.equal(pointer.sessionId, "s1");
		assert.equal(pointer.last.id, first.responseId);
		assert.equal(pointer.last.size, 2);
		assert.match(pointer.last.digest, /^[0-9a-f]{64}$/);
		// Downgrade the fixture to the exact fields the old writer emitted.
		const { binding, sessionId, last } = pointer;
		writeFileSync(file, JSON.stringify({ binding, sessionId, last }));
		const launch = snapshot({ revision, policy: DEFAULTS }, 8765);
		const next = await ask([start, first, user("echo next")], { env: { [SNAPSHOT_ENV]: JSON.stringify(launch) } });
		assert.equal(next.stopReason, "stop", next.errorMessage);
		assert.equal(sent("session/resume").length, revision === 1 ? 1 : 0);
		assert.equal(sent("session/new").length, revision === 1 ? 1 : 2);
		if (revision === 1) assert.deepEqual(prompts()[1], [{ type: "text", text: "echo next" }]);
		else assert.match(JSON.stringify(prompts()[1]), /<conversation>.*echo next/);
	});
}

it("rejects a copied resume pointer without consuming the original on rollback", async () => {
	const start = user("echo original");
	const first = await ask([start]);
	cleanupSessionResources("c1");
	// Change the absolute cache path only. A copied pointer is not a transferable session.
	const isolated = join(folder, "other-home");
	cpSync(cacheDir(), cacheDir(isolated), { recursive: true });
	process.env.HOME = isolated;
	const replay = await ask([start, first, user("echo probe")]);
	assert.equal(replay.stopReason, "stop", replay.errorMessage);
	assert.equal(sent("session/resume").length, 0);
	assert.equal(sent("session/new").length, 2);
	cleanupSessionResources("c1");
	process.env.HOME = folder;
	const rollback = await ask([start, first, user("echo rollback")]);
	assert.equal(rollback.stopReason, "stop", rollback.errorMessage);
	assert.equal(sent("session/resume").length, 1);
	assert.deepEqual(prompts()[2], [{ type: "text", text: "echo rollback" }]);
});

const launchChanges: Record<string, Partial<Policy>> = {
	proxy: { proxyPort: 9876 },
	sandbox: { sandbox: false },
	telemetry: { disableTelemetry: false },
	nativeTools: { nativeTools: ["read_file"] },
	idle: { idleMinutes: 6 },
	wait: { waitSeconds: 60 },
};
for (const scenario of ["edited", "corrupt", "lost", ...Object.keys(launchChanges)]) {
	it(`checks worker continuation before sending and replays once: ${scenario}`, async () => {
		const start = user("echo original");
		const first = await ask([start]);
		cleanupSessionResources("c1");
		if (scenario === "lost") process.env.FAKE_AGY_LOST = "1";
		if (scenario === "corrupt") writeFileSync(join(cacheDir(), readdirSync(cacheDir())[0]!), "broken");
		const change = launchChanges[scenario];
		const launch = snapshot(
			{ revision: change ? 2 : 1, policy: { ...DEFAULTS, ...change } },
			change?.proxyPort ?? 8765,
		);
		const answer = await ask([scenario === "edited" ? user("edit") : start, first, user("echo next")], {
			env: { [SNAPSHOT_ENV]: JSON.stringify(launch) },
		});
		assert.equal(answer.stopReason, "stop", answer.errorMessage);
		assert.equal(sent("session/resume").length, scenario === "lost" ? 1 : 0);
		assert.equal(sent("session/new").length, 2);
		assert.equal(prompts().length, 2);
		assert.match(JSON.stringify(prompts()[1]), /<conversation>.*echo next/);
	});
}

it("resumes a confirmed cancellation after MCP results with just the new user request", async () => {
	const start = user("stop after results");
	const first = await ask([start]);
	const history = [start, first, ...callsOf(first).map((c) => result(c.id, "large".repeat(50000)))];
	const stop = new AbortController();
	const pending = ask(history, { signal: stop.signal });
	await waitForRequest("test/result", 2, 100);
	stop.abort();
	assert.equal((await pending).stopReason, "aborted");
	assert.equal(sent("test/result").length, 2);
	assert.equal(sent("session/cancel").length, 1);
	const answer = await ask([...history, user("echo 直接回答我")]);
	assert.equal(answer.stopReason, "stop", answer.errorMessage);
	assert.equal(sent("session/resume").length, 1);
	assert.deepEqual(prompts()[1], [{ type: "text", text: "echo 直接回答我" }]);
});

for (const mode of ["ignore", "late", "native"]) {
	it(`does not recover an unsafe cancellation: ${mode}`, { timeout: 8000 }, async () => {
		process.env.FAKE_AGY_CANCEL = mode;
		const start = user("quiet hang");
		const stop = new AbortController();
		const launch =
			mode !== "native"
				? env
				: {
						[SNAPSHOT_ENV]: JSON.stringify(
							snapshot({ revision: 2, policy: { ...DEFAULTS, nativeTools: ["read_file"] } }, 8765),
						),
					};
		const pending = ask([start], { signal: stop.signal, env: launch });
		await waitForRequest("session/prompt");
		stop.abort();
		assert.equal((await pending).stopReason, "aborted");
		await ask([start, user("echo after")], { env: launch });
		assert.equal(sent("session/resume").length, 0);
		assert.equal(sent("session/new").length, 2);
	});
}

async function waitForRequest(method: string, count = 1, attempts = 300) {
	for (let i = 0; i < attempts; i++) {
		if (existsSync(join(folder, "log")) && sent(method, "poll").length >= count) return;
		await new Promise((r) => setTimeout(r, 10));
	}
	assert.fail(`Fake ACP peer never got ${method} #${count}`);
}

it("never resumes a cancelled input against a replacement prefix", async () => {
	const stop = new AbortController();
	const pending = ask([user("quiet hang")], { signal: stop.signal });
	await waitForRequest("session/prompt");
	stop.abort();
	assert.equal((await pending).stopReason, "aborted");
	assert.equal(readdirSync(cacheDir()).length, 1);
	await ask([user("other"), user("echo hello")]);
	assert.equal(sent("session/resume").length, 0);
	assert.equal(sent("session/new").length, 2);
});

it("fails closed on oversized replay or current UTF-8 input, but never limits a matching prefix or MCP replies", async () => {
	const giant = "字".repeat(65000);
	const fresh = await ask([user(giant)]);
	assert.ok(!existsSync(join(folder, "log")));
	assert.equal(fresh.stopReason, "error");
	// Each UTF-8 character takes three bytes, plus two bytes for the single block's separator.
	assert.match(fresh.errorMessage ?? "", /this input exceeds the safe CLI text limit/);
	assert.match(fresh.errorMessage ?? "", /195,002 \/ 190,000 UTF-8 bytes including separators/);
	assert.match(fresh.errorMessage ?? "", /Shorten the input/);
	const first = await ask([user("echo small")]);
	const oversized = await ask([user("echo small"), first, user(giant)]);
	assert.equal(oversized.stopReason, "error");
	assert.equal(oversized.errorMessage, fresh.errorMessage);
	const retry = await ask([user("echo small"), first, user("echo ok")]);
	assert.equal(retry.stopReason, "stop");
	assert.deepEqual(prompts()[1], [{ type: "text", text: "echo ok" }]);
	const rejected = await ask([user(giant), first, user("do not lose this instruction")]);
	assert.equal(rejected.stopReason, "error");
	// The replay includes both history labels, the earlier echo, the new input and nine separators.
	assert.match(rejected.errorMessage ?? "", /this history replay exceeds the safe CLI text limit/);
	assert.match(rejected.errorMessage ?? "", /195,200 \/ 190,000 UTF-8 bytes including separators/);
	assert.match(rejected.errorMessage ?? "", /Compact the conversation.*larger model window won't raise this limit/);
	assert.equal(sent("session/prompt").length, 2);
});
