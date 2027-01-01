// Exercise discovery over a real ACP subprocess. The fake logs which model produced each
// window; the wire itself only carries the session ID and size, never that model ID.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { offeredModels } from "../agy/model.ts";

const original = process.env;
let folder: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "agy-discovery-"));
	process.env = {
		PATH: original.PATH,
		HOME: folder,
		TMPDIR: folder,
		PI_ANTIGRAVITY_COMMAND: fileURLToPath(new URL("fake-agy.mjs", import.meta.url)),
		FAKE_AGY_LOG: join(folder, "log"),
	};
});
afterEach(() => {
	process.env = original;
	rmSync(folder, { recursive: true, force: true });
});

type Event = { method: string; selected?: string; session?: string; params?: { value?: string } };
function events(): Event[] {
	return readFileSync(join(folder, "log"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
}

async function windows() {
	const { models, version } = await offeredModels(0);
	assert.equal(version, "1.6.7");
	assert.equal(
		events().some(({ method }) => method === "session/prompt"),
		false,
	);
	return models.map(({ id, contextWindow }) => [id, contextWindow]);
}

it("retains an initial size that arrives before session/new returns its ID", async () => {
	process.env.FAKE_AGY_INITIAL_DELAY_MS = "early";
	assert.deepEqual(await windows(), [
		["neon", 1_000_000],
		["carbon", 500_000],
	]);
});

it("waits for initial usage and for the new size after a model switch", async () => {
	process.env.FAKE_AGY_INITIAL_DELAY_MS = "130";
	process.env.FAKE_AGY_SWITCH_DELAY_MS = "170";
	assert.deepEqual(await windows(), [
		["neon", 1_000_000],
		["carbon", 500_000],
	]);
});

it("measures equal adjacent windows from a different capacity instead of trusting silence", async () => {
	process.env.FAKE_AGY_EQUAL = "1";
	assert.deepEqual(await windows(), [
		["neon", 1_000_000],
		["carbon", 500_000],
		["boron", 500_000],
	]);
	const reported = events()
		.filter(({ method }) => method === "test/window")
		.map(({ selected }) => selected);
	assert.deepEqual([...new Set(reported)].sort(), ["boron", "carbon", "neon"]);
});

it("never transfers an abandoned session's late size to another model", async () => {
	process.env.FAKE_AGY_STALE = "1";
	// A reader accepting the stale update as the next session's initial window would
	// then mistake that session's real initial window for the following switch.
	process.env.FAKE_AGY_INITIAL_DELAY_MS = "100";
	process.env.FAKE_AGY_SWITCH_DELAY_MS = "250";
	const got = await windows();
	const log = events();
	const stalled = log.find(({ method, params }) => method === "session/set_config_option" && params?.value !== "neon")
		?.params?.value;
	assert.ok(stalled === "boron" || stalled === "carbon");
	const late = log.findIndex(({ method, selected }) => method === "test/window" && selected === stalled);
	assert.ok(late > 0);
	assert.ok(log.slice(0, late).filter(({ method }) => method === "session/new").length >= 2);
	const fresh = log.slice(late + 1).find(({ method }) => method === "test/window");
	assert.equal(fresh?.selected, "neon");
	assert.notEqual(fresh?.session, log[late]?.session);
	assert.deepEqual(got, [
		["neon", 1_000_000],
		["carbon", stalled === "carbon" ? 0 : 500_000],
		["boron", stalled === "boron" ? 0 : 300_000],
	]);
});

it("returns unknown for a catalog with no usage reports instead of guessing a window", async () => {
	process.env.FAKE_AGY_NO_SIZE = "1";
	assert.deepEqual(await windows(), [
		["neon", 0],
		["carbon", 0],
	]);
});

it("rejects a successful selection response that still names another model", async () => {
	process.env.FAKE_AGY_WRONG = "1";
	await assert.rejects(offeredModels(0), /model/i);
	assert.ok(
		events().some(({ method, params }) => method === "session/set_config_option" && params?.value === "carbon"),
	);
});
