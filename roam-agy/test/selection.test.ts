// Exercise runtime choices on a managed ACP session, not the catalog probe.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { AntigravitySession } from "../agy/session.ts";
import { DEFAULTS, snapshot } from "../policy.ts";

function peer(t: TestContext, flag?: string) {
	const folder = mkdtempSync(join(tmpdir(), "antigravity-selection-"));
	const log = join(folder, "requests");
	const original = process.env;
	process.env = {
		PATH: original.PATH,
		HOME: folder,
		PI_ANTIGRAVITY_COMMAND: fileURLToPath(new URL("fake-agy.mjs", import.meta.url)),
		FAKE_AGY_LOG: log,
	};
	if (flag) process.env[flag] = "1";
	t.after(() => {
		process.env = original;
		rmSync(folder, { recursive: true, force: true });
	});
	const session = new AntigravitySession(() => {}, JSON.stringify(snapshot({ revision: 1, policy: DEFAULTS }, 0)));
	t.after(() => session.close());
	const sent = (method: string) =>
		readFileSync(log, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line))
			.filter((request) => request.method === method);
	const start = (model: string, level?: string) =>
		session.start([{ role: "user", content: "hello", timestamp: 0 }], { model, level, tools: [], system: "" });
	const complete = async () => {
		for (;;) {
			const event = await session.next(t.signal);
			if (event.kind === "failed") throw event.error;
			if (event.kind === "done") return assert.equal(event.reason, "end_turn");
		}
	};
	return { session, sent, start, complete };
}

for (const [flag, model, level, expected, change] of [
	["FAKE_AGY_NO_MODEL", "neon", undefined, /model/, undefined],
	["FAKE_AGY_WRONG", "carbon", undefined, /confirm.*model/, "carbon"],
	["FAKE_AGY_WRONG_LEVEL", "neon", "high", /confirm.*thinking level/, "high"],
	["FAKE_AGY_WRONG_LEVEL", "neon", "medium", /thinking level/, undefined],
	["FAKE_AGY_WRONG_LEVEL", "neon", "off", /thinking level/, undefined],
	[undefined, "neon", "high", /thinking level/, undefined],
] as const) {
	it(`refuses ${model}/${level ?? "default"} before prompting (${flag ?? "no thinking control"})`, async (t) => {
		const { start, sent, session } = peer(t, flag);
		await assert.rejects(start(model, level), expected);
		assert.equal(session.running, false);
		assert.deepEqual(
			sent("session/set_config_option").map(({ params }) => params.value),
			change ? [change] : [],
		);
		assert.equal(sent("session/prompt").length, 0);
	});
}

it("switches models on a warm turn without requiring a thinking control for implicit or explicit off", async (t) => {
	const { start, sent, complete } = peer(t);
	await start("neon");
	await complete();
	await start("carbon", "off");
	await complete();
	assert.equal(sent("session/new").length, 1);
	assert.equal(sent("session/prompt").length, 2);
	assert.deepEqual(
		sent("session/set_config_option").map(({ params }) => params.value),
		["carbon"],
	);
});

it("keeps a confirmed level but refuses an unconfirmed change on the next turn", async (t) => {
	const { start, sent, complete } = peer(t, "FAKE_AGY_WRONG_LEVEL");
	await start("neon", "low");
	await complete();
	await assert.rejects(start("neon", "high"), /confirm.*thinking level/);
	assert.equal(sent("session/new").length, 1);
	assert.equal(sent("session/prompt").length, 1);
	assert.deepEqual(
		sent("session/set_config_option").map(({ params }) => params.value),
		["high"],
	);
});
