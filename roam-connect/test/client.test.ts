import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as base, Me } from "@earendil-works/pi-roam/v1";
import { person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { connect, withRoam } from "pi-roam-connect";
import { validate } from "../plugins/pi-roam-connect/contract.ts";

it("refuses mixed options, insecure destinations, invalid requests and profile paths", async () => {
	await assert.rejects(connect({ profile: "../private" }), /profile/);
	await assert.rejects(connect({ url: "ws://example.org/chord", token: "not-real" }), /wss/);
	await assert.rejects(
		connect({
			url: "ws://localhost/chord",
			profile: "mixed",
			token: "not-real",
		} as never),
		/OR/,
	);
	assert.throws(() => validate({ name: "Test", permissions: [] }));
	assert.throws(() =>
		validate({
			name: "Test",
			permissions: [{ thing: "" as never, role: "viewer" }],
		}),
	);
});
it("Me readiness, scoped and explicit lifetimes, invalid credentials and cancellation", async () => {
	const pi = await testServer({ plugins: [] }, base);
	try {
		const user = await person(pi, { name: "Reader" }, base);
		const url = `ws://127.0.0.1:${pi.port}/chord`;
		const login = { url, token: pi.token(user) };
		let entered = false;
		await assert.rejects(
			withRoam({ url, token: "invalid" }, async () => {
				entered = true;
			}),
			{ code: "authentication_failed" },
		);
		assert.equal(entered, false);
		const { defineFacet } = await import("@earendil-works/pi-roam/v1");
		await assert.rejects(
			connect({
				...login,
				facets: [
					{
						name: "fixture.bad",
						facet: defineFacet(() => {
							throw Error("bad setup");
						}),
					},
				],
			}),
			{ code: "facet_load_failed" },
		);
		const cancelled = new AbortController();
		const reason = new Error("Caller cancelled");
		await assert.rejects(
			withRoam({ ...login, signal: cancelled.signal }, async () => {
				cancelled.abort(reason);
			}),
			(error) => error === reason,
		);
		const scoped = await withRoam(login, (c) => c.get(Me, {}));
		assert.equal(scoped.state.value.kind, "ended");
		const host = await connect(login);
		const me = await host.get(Me, {}, base);
		assert.equal(me.state.value.kind, "live");
		await host.close(base);
		assert.equal(me.state.value.kind, "ended");
		const stop = new AbortController();
		const cancellable = await connect({ ...login, signal: stop.signal });
		const ref = await cancellable.get(Me, {}, base);
		const watch = await ref.state.watch(base);
		stop.abort();
		await watch.closed;
		assert.equal(ref.state.value.kind, "ended");
	} finally {
		await pi.close(base);
	}
});

it("checks profile privacy and the actual signed-in Person before running application code", async () => {
	const { mkdir, writeFile, chmod, rm, symlink } = await import("node:fs/promises");
	const { join } = await import("node:path");
	const { randomUUID } = await import("node:crypto");
	const pi = await testServer({ plugins: [] }, base);
	const old = process.env.HOME;
	const oldProfile = process.env.PI_ROAM_CONNECT_PROFILE;
	try {
		process.env.HOME = pi.home;
		const user = await person(pi, { name: "Reader" }, base);
		const profile = `rc-${randomUUID().replaceAll("-", "")}`;
		const dir = join(pi.home, ".pi-roam-connect"),
			file = join(dir, `${profile}.json`);
		await mkdir(dir, { mode: 0o700 });
		const data = { port: pi.port, token: pi.token(user), person: user.person };
		await writeFile(file, JSON.stringify({ ...data, person: "wrong" }), { mode: 0o600 });
		await assert.rejects(connect({ profile }), /identity mismatch/);
		await writeFile(file, JSON.stringify({ ...data, version: 2 }));
		await assert.rejects(connect({ profile }), { code: "invalid_profile" });
		await writeFile(file, JSON.stringify(data));
		await chmod(file, 0o644);
		await assert.rejects(connect({ profile }), /insecure/);
		await chmod(file, 0o600);
		await chmod(dir, 0o755);
		await assert.rejects(connect({ profile }), /private/);
		await chmod(dir, 0o700);
		process.env.PI_ROAM_CONNECT_PROFILE = profile;
		await withRoam(async (c) => {
			assert.equal((await c.get(Me, {})).me.value.kind, "person");
		});
		await rm(file);
		await symlink("missing", file);
		await assert.rejects(connect({ profile }), { code: "invalid_profile" });
	} finally {
		if (oldProfile === undefined) delete process.env.PI_ROAM_CONNECT_PROFILE;
		else process.env.PI_ROAM_CONNECT_PROFILE = oldProfile;
		if (old === undefined) delete process.env.HOME;
		else process.env.HOME = old;
		await pi.close(base);
	}
});

it("reports a refused connection without exposing credentials or retrying the callback", async () => {
	const pi = await testServer({ plugins: [] }, base);
	const url = `ws://127.0.0.1:${pi.port}/chord`;
	await pi.close(base);
	await assert.rejects(
		withRoam({ url, token: "fixture-only" }, async () => {
			assert.fail("callback ran");
		}),
		{ code: "connection_refused" },
	);
});
