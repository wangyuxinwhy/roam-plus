import assert from "node:assert/strict";
import { it } from "node:test";
import { agyEnvironment, proxyPort } from "../agy/proxy.ts";
import { SNAPSHOT_ENV } from "../policy.ts";

it("isolates AGY's network, keeps MCP direct and removes the policy carrier", () => {
	const env = {
		HTTP_PROXY: "old",
		NO_PROXY: "one.test, localhost",
		no_proxy: "two.test,one.test",
		[SNAPSHOT_ENV]: "private",
	};
	const child = agyEnvironment(proxyPort("http://localhost:8123/"), env);
	for (const key of ["http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY"])
		assert.equal(child[key], "http://127.0.0.1:8123");
	assert.equal(child.NO_PROXY, "localhost,127.0.0.1,::1,one.test,two.test");
	assert.equal(child.no_proxy, child.NO_PROXY);
	assert.equal(child[SNAPSHOT_ENV], undefined);
	assert.equal(agyEnvironment(proxyPort("inherit"), env).HTTP_PROXY, "old");
	assert.equal(agyEnvironment(0, env).NO_PROXY, child.NO_PROXY);
	assert.equal(env.HTTP_PROXY, "old");
	assert.equal(env.NO_PROXY, "one.test, localhost");
});
it("rejects any non-local or malformed explicit proxy and never quotes credentials", () => {
	for (const value of ["", "http://127.0.0.1:99999", "http://example.test:8080", "http://user:secret@localhost:8123"])
		assert.throws(() => proxyPort(value), {
			message: "Invalid Antigravity proxy. Use http://127.0.0.1:PORT or inherit.",
		});
});
