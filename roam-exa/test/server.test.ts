// Server facet tests for `edic.exa`:
// - Seeds `ExaConnectionKind` ("Exa") and `ExaToolsKind` ("Exa tools") in the global workspace
// - Stores/rotates/clears API keys in `pi.secrets` vault without ever exposing secrets in state
// - Enforces tick permissions (Viewer read-only, Admin edit, agents-only use)
// - Validates defaults (`configure`) and tests manual `testConnection` (ok, unconfigured, HTTP 401 redaction)

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, viewer, withTicks } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import {
	DEFAULT_BASE_URL,
	DEFAULT_MAX_CHARACTERS,
	DEFAULT_TIMEOUT_MS,
	ExaConnectionKind,
	ExaToolsKind,
} from "../contract.ts";
import { StubExaServer, stagePluginDir, waitForVault } from "./helpers.ts";

describe("edic.exa server facet", () => {
	let staged: Awaited<ReturnType<typeof stagePluginDir>>;
	let server: TestServer;
	let stub: StubExaServer;

	before(async () => {
		stub = new StubExaServer();
		await stub.start();
		staged = await stagePluginDir();
		server = await testServer({ plugins: [staged.dir] }, context);
		await waitForVault(server, context);
	});

	after(async () => {
		await server?.close(context);
		await staged?.cleanup();
		await stub?.stop();
	});

	it("seeds ExaConnectionKind and ExaToolsKind with expected defaults", async () => {
		assert.equal(ExaConnectionKind.name, "edic.exa.connection");
		assert.equal(ExaToolsKind.name, "edic.exa.tools");
		const store = await thingsStore(server.host, context);
		const places = await store.placesIn(store.pi, context);
		const connPlace = places.find((p) => p.kind === ExaConnectionKind.name);
		const toolsPlace = places.find((p) => p.kind === ExaToolsKind.name);
		assert.ok(connPlace, "ExaConnectionKind should be seeded in Pi workspace");
		assert.ok(toolsPlace, "ExaToolsKind should be seeded in Pi workspace");

		const adminUser = await owner(server, context);
		const adminClient = await server.client(adminUser, context);
		const conn = await adminClient.hold(
			ExaConnectionKind.contract,
			{ workspace: store.pi, thing: connPlace.thing },
			context,
		);
		try {
			await until(conn.state, (s) => s.kind === "live", within("conn live", context));
			const read = withTicks(conn, "read");
			assert.ok(read);
			assert.equal(read.configured.value, false);
			assert.equal(read.baseUrl.value, DEFAULT_BASE_URL);
			assert.equal(read.defaultMaxCharacters.value, DEFAULT_MAX_CHARACTERS);
			assert.equal(read.timeoutMs.value, DEFAULT_TIMEOUT_MS);
		} finally {
			await conn.release();
		}
	});

	it("enforces permissions: Viewer gets read only, Admin gets edit, people never get agent-only use", async () => {
		const store = await thingsStore(server.host, context);
		const connPlace = (await store.placesIn(store.pi, context)).find((p) => p.kind === ExaConnectionKind.name)!;

		const adminUser = await owner(server, context);
		const viewerUser = await person(server, { name: "Viewer Bob", in: [store.pi], role: viewer }, context);

		const adminClient = await server.client(adminUser, context);
		const viewerClient = await server.client(viewerUser, context);

		const adminConn = await adminClient.hold(
			ExaConnectionKind.contract,
			{ workspace: store.pi, thing: connPlace.thing },
			context,
		);
		const viewerConn = await viewerClient.hold(
			ExaConnectionKind.contract,
			{ workspace: store.pi, thing: connPlace.thing },
			context,
		);
		try {
			await until(adminConn.state, (s) => s.kind === "live", within("admin live", context));
			await until(viewerConn.state, (s) => s.kind === "live", within("viewer live", context));

			assert.ok(withTicks(adminConn, "read"), "Admin should have read");
			assert.ok(withTicks(adminConn, "edit"), "Admin should have edit");
			assert.equal(withTicks(adminConn, "use"), undefined, "People must not receive agents-only use tick");

			assert.ok(withTicks(viewerConn, "read"), "Viewer should have read");
			assert.equal(withTicks(viewerConn, "edit"), undefined, "Viewer must not receive edit tick");
			assert.equal(withTicks(viewerConn, "use"), undefined, "Viewer must not receive use tick");
		} finally {
			await adminConn.release();
			await viewerConn.release();
		}
	});

	it("vaults, rotates, tests, and clears API keys and validates defaults", async () => {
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

			// Unconfigured testConnection fails cleanly without calling upstream.
			stub.requests.length = 0;
			const emptyTest = await edit.testConnection(context);
			assert.equal(emptyTest.ok, false);
			assert.match(emptyTest.error ?? "", /No API key/);
			assert.equal(stub.requests.length, 0);

			// Invalid configure rejected.
			await assert.rejects(() => edit.configure({ baseUrl: "http://insecure.example.com" }, context));
			await assert.rejects(() => edit.configure({ defaultMaxCharacters: 50 }, context));
			await assert.rejects(() => edit.configure({ timeoutMs: 500 }, context));

			// Valid configure persists normalized values.
			await edit.configure(
				{ baseUrl: `${stub.baseUrl}/`, defaultMaxCharacters: 22_000, timeoutMs: 12_000 },
				context,
			);
			await until(edit.baseUrl, (v) => v === stub.baseUrl, within("baseUrl updated", context));
			assert.equal(edit.defaultMaxCharacters.value, 22_000);
			assert.equal(edit.timeoutMs.value, 12_000);

			// Save API key -> configured becomes true -> testConnection sends key in x-api-key header.
			stub.handler = (req) => {
				if (req.apiKey === "exa_key_first") {
					return { status: 200, body: { resolvedSearchType: "fast", results: [] } };
				}
				return { status: 401, body: { error: `Bad key ${req.apiKey}` } };
			};

			await edit.setApiKey({ apiKey: "exa_key_first" }, context);
			await until(edit.configured, (v) => v === true, within("configured true", context));

			// A vaulted key is bound to its destination, including proxy path. Other settings remain editable.
			await assert.rejects(
				() => edit.configure({ baseUrl: `${stub.baseUrl}/another`, timeoutMs: 13_000 }, context),
				/Remove the saved Exa API key/,
			);
			assert.equal(edit.baseUrl.value, stub.baseUrl);
			assert.equal(edit.timeoutMs.value, 12_000);
			await edit.configure({ baseUrl: `${stub.baseUrl}/`, timeoutMs: 14_000 }, context);
			await until(edit.timeoutMs, (v) => v === 14_000, within("updated timeout", context));

			const okTest = await edit.testConnection(context);
			assert.deepEqual(okTest, { ok: true, resolvedSearchType: "fast" });
			assert.equal(stub.requests.at(-1)?.apiKey, "exa_key_first");

			// Rotate key to one that returns 401 -> testConnection reports error without leaking key.
			await edit.setApiKey({ apiKey: "exa_key_bad_999" }, context);
			const badTest = await edit.testConnection(context);
			assert.equal(badTest.ok, false);
			assert.equal(badTest.httpStatus, 401);
			assert.match(badTest.error ?? "", /rejected the API key/);
			assert.ok(!(badTest.error ?? "").includes("exa_key_bad_999"), "API key must never leak");

			// Clear key -> configured flips back to false.
			await edit.clearApiKey(context);
			await until(edit.configured, (v) => v === false, within("configured false", context));
			const clearedTest = await edit.testConnection(context);
			assert.equal(clearedTest.ok, false);
			await edit.configure({ baseUrl: `${stub.baseUrl}/another` }, context);
			await until(edit.baseUrl, (v) => v === `${stub.baseUrl}/another`, within("new endpoint", context));
		} finally {
			await conn.release();
		}
	});
});
