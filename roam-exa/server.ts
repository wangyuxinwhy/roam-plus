// Server facet for `edic.exa`:
// - Serves `ExaToolsKind` switches via `serveToolSwitches`.
// - Serves `ExaConnectionKind` with non-secret defaults in a `thingValue` and the Exa API key encrypted in `pi.secrets`.
// - Executes all Exa HTTP calls on the server so API keys never reach pages, workers, transcripts, or models.

import {
	type Ctx,
	defineFacet,
	int,
	invalid,
	obj,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	DEFAULT_CONNECTION_CONFIG,
	EXA_SWITCHES,
	type ExaConnectionId,
	ExaConnectionKind,
	ExaToolsKind,
	resolveConnectionConfig,
	validateApiKey,
} from "./contract.ts";
import { callExaContents, callExaFindSimilar, callExaPing, callExaSearch, ExaApiError } from "./exa-client.ts";
import { exaPlugin } from "./plugin.ts";

/** Stored per-connection state on the server. `secretToken` is an opaque Secrets handle and is never exposed. */
const StoredConnection = obj({
	secretToken: str(),
	baseUrl: str(),
	defaultMaxCharacters: int(),
	timeoutMs: int(),
});
type StoredConnection = Static<typeof StoredConnection>;

const EMPTY_STORED: StoredConnection = {
	secretToken: "",
	...DEFAULT_CONNECTION_CONFIG,
};

/** Per-thing persistent state for `ExaConnectionKind`. */
const ConnectionState = exaPlugin.thingValue(ExaConnectionKind, "state", {
	version: 1,
	schema: StoredConnection,
	empty: EMPTY_STORED,
});

/** Per-thing switches for `ExaToolsKind`. */
const ExaSwitches = exaPlugin.thingValue(ExaToolsKind, "switches", switchesValue(EXA_SWITCHES));

/** Per-thing async serialization queue for key mutations and cleanup. */
class KeyedQueue {
	readonly #tails = new Map<string, Promise<void>>();

	async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
		const previous = this.#tails.get(key) ?? Promise.resolve();
		let release: (() => void) | undefined;
		const current = new Promise<void>((resolve) => {
			release = resolve;
		});
		const next = previous.then(() => current);
		this.#tails.set(key, next);
		await previous;
		try {
			return await fn();
		} finally {
			release?.();
			if (this.#tails.get(key) === next) {
				this.#tails.delete(key);
			}
		}
	}
}

export default defineFacet((host) => {
	const keyQueue = new KeyedQueue();

	serveToolSwitches(host, ExaToolsKind, EXA_SWITCHES, ExaSwitches);

	thingServer(host, ExaConnectionKind, {
		values: [ConnectionState],
		making: async ({ thing, input }, ctx) => {
			const resolved = resolveConnectionConfig(input, DEFAULT_CONNECTION_CONFIG);
			await ConnectionState.start(
				thing,
				{
					secretToken: "",
					...resolved,
				},
				ctx,
			);
		},
		deleted: async (thing, ctx) => {
			await keyQueue.run(thing, async () => {
				const secrets = await ctx.get(Secrets, {});
				await secrets.keepOnly({ thing, tokens: [] }, ctx);
			});
		},
		implement: ({ thing, self }) => {
			const state = ConnectionState.at(self, thing);
			const secrets = self.get(Secrets, {});

			const runWithKey = async <T>(
				ctx: Ctx<PiRoamPrincipal>,
				action: (apiKey: string, snapshot: StoredConnection) => Promise<T>,
			): Promise<T> => {
				const snapshot = state.value.value;
				if (snapshot.secretToken === "") {
					throw new PluginError(
						exaPlugin.id("not-configured"),
						"Exa API key is not configured. Ask a workspace admin to set an API key in Settings → Exa.",
					);
				}
				try {
					return await withSecret(
						secrets,
						{ thing, token: snapshot.secretToken },
						(bytes) => {
							const apiKey = new TextDecoder().decode(bytes);
							return action(apiKey, snapshot);
						},
						ctx,
					);
				} catch (error) {
					if (valueUnavailable(error)) {
						throw new PluginError(
							exaPlugin.id("key-unavailable"),
							"The saved Exa API key can no longer be unlocked. Ask a workspace admin to save a new key in Settings → Exa.",
						);
					}
					throw error;
				}
			};

			return {
				configured: () => self.derive([state.value], ([v]) => v.secretToken !== ""),
				baseUrl: () => self.derive([state.value], ([v]) => v.baseUrl),
				defaultMaxCharacters: () => self.derive([state.value], ([v]) => v.defaultMaxCharacters),
				timeoutMs: () => self.derive([state.value], ([v]) => v.timeoutMs),

				configure: async (input, ctx) => {
					await state.update((current) => {
						const nextConfig = resolveConnectionConfig(input, {
							baseUrl: current.baseUrl,
							defaultMaxCharacters: current.defaultMaxCharacters,
							timeoutMs: current.timeoutMs,
						});
						// Changing the destination must never forward an existing vaulted key to another endpoint.
						if (current.secretToken !== "" && nextConfig.baseUrl !== current.baseUrl) {
							throw invalid("args", "Remove the saved Exa API key before changing the API base URL.");
						}
						return { secretToken: current.secretToken, ...nextConfig };
					}, ctx);
					return null;
				},

				setApiKey: async ({ apiKey }, ctx) => {
					const validated = validateApiKey(apiKey);
					const expectedBaseUrl = state.value.value.baseUrl;
					await keyQueue.run(thing, async () => {
						await saveKey(secrets, thing, validated, expectedBaseUrl, state, ctx);
					});
					return null;
				},

				clearApiKey: async (ctx) => {
					await keyQueue.run(thing, async () => {
						await state.update((current) => ({ ...current, secretToken: "" }), ctx);
						await secrets.keepOnly({ thing, tokens: [] }, ctx).catch(() => undefined);
					});
					return null;
				},

				testConnection: async (ctx) => {
					const snapshot = state.value.value;
					if (snapshot.secretToken === "") {
						return {
							ok: false,
							error: "No API key is saved yet. Save an Exa API key first.",
						};
					}
					try {
						const result = await runWithKey(ctx, (apiKey, current) =>
							callExaPing({
								baseUrl: current.baseUrl,
								apiKey,
								timeoutMs: current.timeoutMs,
								signal: ctx.abortSignal,
							}),
						);
						return {
							ok: true,
							...(result.resolvedSearchType === undefined
								? {}
								: { resolvedSearchType: result.resolvedSearchType }),
						};
					} catch (error) {
						if (ctx.abortSignal?.aborted) throw error;
						if (error instanceof ExaApiError) {
							return {
								ok: false,
								error: error.message,
								...(error.httpStatus === undefined ? {} : { httpStatus: error.httpStatus }),
							};
						}
						return {
							ok: false,
							error: error instanceof Error ? error.message : String(error),
						};
					}
				},

				search: (req, ctx) =>
					runWithKey(ctx, (apiKey, current) =>
						callExaSearch(req, {
							baseUrl: current.baseUrl,
							apiKey,
							timeoutMs: current.timeoutMs,
							signal: ctx.abortSignal,
						}),
					),

				contents: (req, ctx) =>
					runWithKey(ctx, (apiKey, current) =>
						callExaContents(req, current.defaultMaxCharacters, {
							baseUrl: current.baseUrl,
							apiKey,
							timeoutMs: current.timeoutMs,
							signal: ctx.abortSignal,
						}),
					),

				findSimilar: (req, ctx) =>
					runWithKey(ctx, (apiKey, current) =>
						callExaFindSimilar(req, {
							baseUrl: current.baseUrl,
							apiKey,
							timeoutMs: current.timeoutMs,
							signal: ctx.abortSignal,
						}),
					),
			};
		},
	});
});

async function saveKey(
	secrets: Reference<typeof Secrets>,
	thing: ExaConnectionId,
	validatedKey: string,
	expectedBaseUrl: string,
	state: ReturnType<typeof ConnectionState.at>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const bytes = new TextEncoder().encode(validatedKey);
	let newToken: string;
	try {
		newToken = await secrets.put({ thing, value: bytes }, ctx);
	} finally {
		bytes.fill(0);
	}

	try {
		await state.update((current) => {
			if (current.baseUrl !== expectedBaseUrl) {
				throw invalid("args", "Exa API base URL changed while saving. Verify the destination before retrying.");
			}
			return { ...current, secretToken: newToken };
		}, ctx);
	} catch (error) {
		await secrets.remove({ thing, token: newToken }, ctx).catch(() => undefined);
		throw error;
	}

	// Best-effort cleanup of any previous token(s) bound to this connection.
	await secrets.keepOnly({ thing, tokens: [newToken] }, ctx).catch(() => undefined);
}
