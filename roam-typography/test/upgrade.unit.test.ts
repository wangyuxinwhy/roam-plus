// Exercise the actual personal preference store across restarts; no browser or live Pi.
import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Fonts, inherit, Previous } from "../contract.ts";

const original = {
	mode: "auto",
	ui: "mdx",
	chat: "mdx",
	docs: "mdx",
	code: "mdx",
	size: 15.5,
	leading: 1.75,
	spacing: 0,
};
// Minimal old declaration: a missing value was indistinguishable from an explicit Auto in 0.1.0.
const oldServer = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { typography } from "./plugin.ts";
import { legacySchema } from "./contract.ts";
const settings = typography.preference("settings", {version: 1, schema: legacySchema, default: ${JSON.stringify(original)}});
export default defineFacet((_host,self) => self.contribute(Preferences,[settings]));`;

async function preference(
	server: TestServer,
	who: PagePerson,
	key: string,
	write?: { version: number; value: unknown },
) {
	const client = await server.client(who, ctx);
	const ref = await client.hold(MyPreferences, { key }, ctx);
	try {
		await until(ref.state, (s) => s.kind === "live", within(key, ctx));
		if (write) await ref.set(write, ctx);
		return ref.current.value;
	} finally {
		await ref.release();
	}
}

it("v1 → current → v1 → current on the same Pi: other people, no row, saved Auto, disabled, rollback writes", async () => {
	const dir = await mkdtemp(join(tmpdir(), "lt-upgrade-"));
	let server: TestServer | undefined;
	const copy = (name: string) => copyFile(new URL(`../${name}`, import.meta.url), join(dir, name));
	const legacy = () => writeFile(join(dir, "server.ts"), oldServer);
	try {
		for (const file of ["plugin.json", "plugin.ts", "package.json", "contract.ts"]) await copy(file);
		await legacy();
		server = await testServer({ plugins: [dir] }, ctx);
		const me = await owner(server, ctx);
		const auto = await person(server, { name: "Another" }, ctx);
		const paused = await person(server, { name: "Paused" }, ctx);
		const off = { ...original, mode: "off", code: "system", docs: "roam", size: 17 };
		const key = Previous.name;
		assert.deepEqual(await preference(server, me, key), { version: 1, value: original });
		await preference(server, auto, key, { version: 1, value: original });
		await preference(server, paused, key, { version: 1, value: off });
		await server.stop(ctx);
		await copy("server.ts");
		server = await server.restart(ctx);
		assert.deepEqual(await preference(server, me, key), { version: 2, value: null });
		assert.deepEqual(await preference(server, auto, key), { version: 2, value: original });
		assert.deepEqual(await preference(server, paused, key), { version: 2, value: off });
		const pick = { version: Fonts.version, value: { ...inherit, code: ["Test Mono", "测试"] } };
		await preference(server, paused, Fonts.name, pick);
		assert.deepEqual(await preference(server, auto, Fonts.name), { version: Fonts.version, value: null });
		await assert.rejects(
			preference(server, paused, Fonts.name, { version: Fonts.version, value: { ...inherit, code: ['X";'] } }),
		);
		await server.stop(ctx);
		await legacy();
		server = await server.restart(ctx);
		assert.deepEqual(await preference(server, paused, key), { version: 1, value: off });
		assert.deepEqual(await preference(server, paused, Fonts.name), { version: 0, value: null });
		const changed = { ...off, mode: "on" };
		await preference(server, paused, key, { version: 1, value: changed });
		await server.stop(ctx);
		await copy("server.ts");
		server = await server.restart(ctx);
		assert.deepEqual(await preference(server, paused, key), { version: 2, value: changed });
		assert.deepEqual(await preference(server, paused, Fonts.name), pick);
	} finally {
		await server?.close(ctx);
		await rm(dir, { recursive: true, force: true });
	}
});
