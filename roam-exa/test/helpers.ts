// Shared test helpers:
// - `stagePluginDir()`: stages the plugin source files (without `node_modules/`) in a temporary
//   directory so `testServer` / `testHarness` builds mirror production (where `@earendil-works/pi-roam`
//   lives outside the plugin's own directory rather than under `<plugin>/node_modules`).
// - `StubExaServer`: local loopback HTTP server simulating Exa's `/search`, `/contents`, and `/findSimilar`.

import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Context, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";

const PLUGIN_ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKIP_ENTRIES = new Set(["node_modules", ".git", "test"]);

/** Copies plugin source files (excluding `node_modules`, `.git`, `test`) into an isolated temp folder. */
export async function stagePluginDir(): Promise<{ readonly dir: string; cleanup(): Promise<void> }> {
	const dir = await mkdtemp(join(tmpdir(), "edic-exa-plugin-"));
	const entries = await readdir(PLUGIN_ROOT, { withFileTypes: true });
	for (const entry of entries) {
		if (SKIP_ENTRIES.has(entry.name)) continue;
		await cp(join(PLUGIN_ROOT, entry.name), join(dir, entry.name), { recursive: true });
	}
	return {
		dir,
		cleanup: () => rm(dir, { recursive: true, force: true }),
	};
}

/** Waits until Pi Roam's built-in file vault (`pi.secrets.file`) has finished seeding on a fresh `testServer`. */
export async function waitForVault(server: Pick<TestServer, "host">, context: Context): Promise<void> {
	const vault = await server.host.hold(OneThing, { kind: FileVaultKind.name }, context);
	try {
		await until(vault.state, (s) => s.kind === "live", within("vault live", context));
		await until(vault.thing, (id) => id !== "", within("vault seeded", context));
	} finally {
		await vault.release();
	}
}

export type StubRequest = {
	readonly path: string;
	readonly apiKey: string | undefined;
	readonly body: Record<string, unknown>;
};

export class StubExaServer {
	readonly #server;
	readonly requests: StubRequest[] = [];
	handler: (req: StubRequest) => { status: number; body: unknown } = () => ({ status: 200, body: { results: [] } });
	baseUrl = "";

	constructor() {
		this.#server = createServer((req: IncomingMessage, res: ServerResponse) => {
			const chunks: Buffer[] = [];
			req.on("data", (chunk: Buffer) => chunks.push(chunk));
			req.on("end", () => {
				const raw = Buffer.concat(chunks).toString("utf8");
				const parsed = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {};
				const entry: StubRequest = {
					path: req.url ?? "",
					apiKey: typeof req.headers["x-api-key"] === "string" ? req.headers["x-api-key"] : undefined,
					body: parsed,
				};
				this.requests.push(entry);
				const reply = this.handler(entry);
				res.writeHead(reply.status, { "content-type": "application/json" });
				res.end(JSON.stringify(reply.body));
			});
		});
	}

	async start(): Promise<void> {
		await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
		const addr = this.#server.address() as AddressInfo;
		this.baseUrl = `http://127.0.0.1:${addr.port}`;
	}

	async stop(): Promise<void> {
		this.#server.closeAllConnections();
		await new Promise<void>((resolve, reject) => this.#server.close((err) => (err ? reject(err) : resolve())));
	}
}
