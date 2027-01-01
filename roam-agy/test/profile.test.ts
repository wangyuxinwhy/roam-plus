import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { parseConfig, providerConfig } from "../agy/config.ts";
import { forPi, modelOf } from "../agy/model.ts";
import { providerFlags } from "../agy/profile.ts";
import { DEFAULTS } from "../policy.ts";

it("keeps the managed agent when optional flags are off and rejects legacy or invalid configuration", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "agy-profile-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const file = join(dir, "profile.json");
	assert.equal(providerConfig(file).maxContextWindow, undefined);
	writeFileSync(file, '{"sandbox":false, "disableTelemetry":false}');
	assert.deepEqual(providerFlags(providerConfig(file)), ["--agent=pi-managed"]);
	for (const raw of [
		"",
		"null",
		"[]",
		'{"providerMode":"pi-managed"}',
		'{"sandbox":"true"}',
		'{"disableTelemetry":1}',
		'{"args":[]}',
	]) {
		writeFileSync(file, raw);
		assert.throws(() => providerConfig(file), /Invalid Antigravity provider config/);
	}
});

it("rejects bad windows and misspelled overrides instead of silently using a larger context", () => {
	for (const value of [null, 0, -1, 65535, 100000.1, "256K", Number.MAX_SAFE_INTEGER + 1]) {
		assert.throws(() => parseConfig({ maxContextWindow: value }), /maxContextWindow/);
		assert.throws(() => parseConfig({ modelOverrides: { neon: { maxContextWindow: value } } }), /maxContextWindow/);
	}
	for (const modelOverrides of [
		null,
		[],
		{ neon: {} },
		{ neon: { window: 100000 } },
		{ " ": { maxContextWindow: 100000 } },
	]) {
		assert.throws(() => parseConfig({ modelOverrides }), /modelOverrides/);
	}
});

it("applies exact ID overrides above or below the default, never above native capacity or to max output", () => {
	const raw = { id: "gemini-4-neon", name: "Gemini Neon", levels: ["high"], contextWindow: 1048576 };
	const policy = {
		...DEFAULTS,
		maxContextWindow: 262144,
		overrides: [
			{ id: "gemini-4-neon", window: 393216 },
			{ id: "claude-sonnet-5-5", window: 204800 },
		],
	};
	const effective = (id: string, contextWindow = raw.contextWindow) =>
		modelOf(forPi({ ...raw, id, contextWindow }, policy));
	assert.equal(effective(raw.id).contextWindow, 393216);
	assert.equal(effective("claude-sonnet-5-5").contextWindow, 204800);
	assert.equal(effective("gemini-pro-orchestrator-neon").contextWindow, 262144);
	assert.equal(effective(raw.id, 131072).contextWindow, 131072);
	assert.equal(effective(raw.id).maxTokens, modelOf(raw).maxTokens);
	assert.equal(forPi(raw, DEFAULTS).contextWindow, 1048576);
	assert.equal(raw.contextWindow, 1048576);
});
