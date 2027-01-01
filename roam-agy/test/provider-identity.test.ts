import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, ThingKinds, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { kindServer, owner, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { AntigravityProvider } from "../contract.ts";
import { antigravityPlugin } from "../plugin.ts";
import { DEFAULTS, type Stored } from "../policy.ts";
import antigravityServer from "../server.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const candidate = "edic.antigravity";

// Run the same server and contract with a different namer, never editing the checkout or loading a worker.
async function candidateServer(folder: string) {
	for (const file of [
		"package.json",
		"server.ts",
		"provider-server.ts",
		"contract.ts",
		"messages.ts",
		"policy.ts",
		"agy",
	]) {
		cpSync(join(root, file), join(folder, file), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(folder, "node_modules"), "junction");
	writeFileSync(
		join(folder, "plugin.ts"),
		`import { plugin } from "@earendil-works/pi-roam/v1";
export const antigravityPlugin = plugin("${candidate}");`,
	);
	const { AntigravityProvider: Kind }: typeof import("../contract.ts") = await import(
		pathToFileURL(join(folder, "contract.ts")).href
	);
	const { default: server }: typeof import("../server.ts") = await import(
		pathToFileURL(join(folder, "server.ts")).href
	);
	return { Kind, server };
}

it("keeps keyed providers separate across a Kind switch, owner policy transfer and rollback", async (t) => {
	const folder = mkdtempSync(join(tmpdir(), "agy-identity-"));
	const env = process.env;
	t.after(() => {
		process.env = env;
		rmSync(folder, { recursive: true, force: true });
	});
	process.env = {
		HOME: folder,
		TMPDIR: folder,
		PATH: dirname(process.execPath),
		PI_ANTIGRAVITY_COMMAND: join(root, "test/fake-agy.mjs"),
		PI_ANTIGRAVITY_CONFIG: join(folder, "config.json"),
		PI_ANTIGRAVITY_PROXY_FILE: join(folder, "proxy"),
	};
	const { Kind, server } = await candidateServer(folder);
	assert.equal(AntigravityProvider.name, "edgardo.antigravity.provider");
	assert.equal(Kind.name, "edic.antigravity.provider");
	// The harness can replace a named facet. An empty slot registers no Kind or provider.
	const off = defineFacet(() => {});
	const k = await kindServer(
		{ name: antigravityPlugin.name, root, server: antigravityServer },
		AntigravityProvider,
		context,
		[{ name: candidate, facet: off }],
	);
	try {
		const person = await owner(k, context);
		const oldId = thingIdFor(k.pi, AntigravityProvider, "antigravity");
		const newId = thingIdFor(k.pi, Kind, "antigravity");
		assert.notEqual(oldId, newId);
		t.diagnostic(`Pi ${k.pi}, key antigravity: ${AntigravityProvider.name} ${oldId}, ${Kind.name} ${newId}`);
		const active = async () => {
			const kinds = await k.host.registry(ThingKinds, context);
			return [AntigravityProvider.name, Kind.name].filter((name) => kinds.value.has(name));
		};
		// A reload publishes its registrations before the provider's onLive make has necessarily committed.
		const waitFor = (id: string) =>
			k.host.root(async (ctx) => {
				const gives = await ctx.get(Gives, { workspace: k.pi, callerKey: callerKey(person) });
				await until(gives.answers, (answers) => !!answers[id], within(`owner can open ${id}`, ctx));
			}, context);
		assert.deepEqual(await active(), [AntigravityProvider.name]);
		await waitFor(oldId);
		const emptyCache = { retention: "short", warm: false };
		const { saved, cache } = await k.holding(person, k.pi, oldId, async (ref, ctx) => {
			const first = await until(ref.dashboard!, (v) => v.health === "ready", within("old catalog", ctx));
			assert.deepEqual(first.settings, { revision: 1, policy: DEFAULTS });
			const policy = { ...DEFAULTS, idleMinutes: 9, maxContextWindow: 131072 };
			await ref.savePolicy!({ revision: 1, policy }, ctx);
			const edited: Stored = { revision: 2, policy: { ...policy, nativeTools: ["read_file"] } };
			await ref.savePolicy!(edited, ctx);
			const last = await until(ref.dashboard!, (v) => v.settings.revision === 3, within("old settings", ctx));
			assert.deepEqual(last.settings, { revision: 3, policy: edited.policy });
			assert.deepEqual(ref.promptCache.value, emptyCache);
			const cache = await ref.setPromptCache!({ retention: "long" }, ctx);
			assert.deepEqual(cache, { retention: "long", warm: false });
			return structuredClone({ saved: last.settings, cache });
		});
		const other = await k.person("Restricted editor");
		const accessOld = () => k.granted(other, k.pi, oldId);
		assert.ok((await accessOld()).includes("dashboard"));
		await k.role(k.pi, oldId, { kind: "person", person: other.person }, "none");
		await refused(accessOld());
		const original = await k.things.thing(oldId, context);
		assert.equal(original?.kind, AntigravityProvider.name);
		await k.world.reload(antigravityPlugin.name, context, off);
		assert.deepEqual(await active(), []);
		assert.equal(await k.things.thing(newId, context), undefined);
		await k.world.reload(candidate, context, server);
		assert.deepEqual(await active(), [Kind.name]);
		await waitFor(newId);
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(Kind.contract, { workspace: k.pi, thing: newId });
				const first = await until(ref.dashboard!, (v) => v.health === "ready", within("new catalog", ctx));
				assert.deepEqual(first.settings, { revision: 1, policy: DEFAULTS });
				assert.equal((await k.things.thing(newId, ctx))?.kind, Kind.name);
				assert.deepEqual(ref.promptCache.value, emptyCache);
				// Transfer policy only. The destination owns its revision, not the source.
				await assert.rejects(ref.savePolicy!(saved, ctx), /conflict/);
				await ref.savePolicy!({ revision: first.settings.revision, policy: saved.policy }, ctx);
				const copied = await until(
					ref.dashboard!,
					(v) => v.settings.revision === 2,
					within("transferred policy", ctx),
				);
				assert.deepEqual(copied.settings, { revision: 2, policy: saved.policy });
				assert.deepEqual(
					copied.models.map((m) => m.effective),
					[131072, 131072],
				);
				assert.deepEqual(ref.promptCache.value, emptyCache);
				assert.deepEqual(await ref.setPromptCache!(cache, ctx), cache);
			},
			context,
			{ principal: person },
		);
		// A fresh hold after reload sees the transferred settings. The old denial is scoped to the old Thing.
		await k.world.reload(candidate, context);
		await waitFor(newId);
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(Kind.contract, { workspace: k.pi, thing: newId });
				const view = await until(ref.dashboard!, (v) => v.health === "ready", within("new editor access", ctx));
				assert.deepEqual(view.settings, { revision: 2, policy: saved.policy });
				assert.deepEqual(ref.promptCache.value, cache);
				assert.equal(view.owner, false);
				await refused(ref.savePolicy!({ revision: 2, policy: DEFAULTS }, ctx), "forbidden", "ownerRequired");
			},
			context,
			{ principal: other },
		);
		await k.world.reload(candidate, context, off);
		assert.deepEqual(await active(), []);
		assert.deepEqual(await k.things.thing(oldId, context), original);
		await k.world.reload(antigravityPlugin.name, context, antigravityServer);
		assert.deepEqual(await active(), [AntigravityProvider.name]);
		await waitFor(oldId);
		await refused(accessOld());
		await k.holding(person, k.pi, oldId, async (ref, ctx) => {
			const restored = await until(ref.dashboard!, (v) => v.health === "ready", within("rollback", ctx));
			assert.deepEqual(restored.settings, saved);
			assert.deepEqual(ref.promptCache.value, cache);
		});
	} finally {
		await k.close();
	}
});
