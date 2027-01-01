// Antigravity's models as Pi's: what `agy acp` offers the account, read without asking a model anything.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "@earendil-works/pi-roam/v1/worker";
import { ANTIGRAVITY_API, ANTIGRAVITY_PROVIDER } from "../contract.ts";
import { effectiveWindow, type Policy } from "../policy.ts";
import { AcpProcess, asList, asRecord, asText, initialize, type Json } from "./acp.ts";

/** A model as `agy acp` offers it: `levels` its thinking levels (none: it takes none). */
export type OfferedModel = {
	readonly id: string;
	readonly name: string;
	readonly contextWindow: number;
	readonly levels: string[];
};

// A deadline bounds a missing event. Elapsed time never confirms a window.
const WINDOW_MS = 1200;
/** `agy` tells no output limit: what every model it offers takes. */
const MAX_TOKENS = 64_000;
/** Pi's thinking levels. */
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** The values of the option in category `category`, groups flattened; none when it isn't offered. */
export function optionOf(options: unknown, category: string) {
	const found = asList(options).find((one) => one.category === category);
	if (found === undefined) return undefined;
	const values = asList(found.options)
		.flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]))
		.map(({ value, name }) => ({ value: asText(value), name: asText(name) || asText(value) }));
	return { id: asText(found.id), value: asText(found.currentValue), values };
}

/** The account's models: no prompts, no inference. A zero window means unconfirmed, never a usable capacity. */
export async function offeredModels(proxyPort: number, signal?: AbortSignal) {
	const cwd = await mkdtemp(join(tmpdir(), "pi-antigravity-models-"));
	try {
		return await discover(cwd, proxyPort, signal);
	} finally {
		await rm(cwd, { recursive: true, force: true }).catch(() => {});
	}
}

// usage_update names a session, not a model. Buffer events that beat the RPC reply and
// never measure in a session again once a notification could still be outstanding.
class Windows {
	readonly #early = new Map<string, number>();
	#waiting: { id: string; resolve: (size: number) => void } | undefined;

	update(update: Json, id: string) {
		const size = update.size;
		if (
			!id ||
			update.sessionUpdate !== "usage_update" ||
			typeof size !== "number" ||
			!Number.isSafeInteger(size) ||
			size <= 0
		)
			return;
		if (this.#waiting?.id === id) this.#waiting.resolve(size);
		else this.#early.set(id, size);
	}

	async read(id: string, signal: AbortSignal) {
		signal.throwIfAborted();
		const early = this.#early.get(id);
		this.#early.clear();
		if (early) return early;
		const { promise, resolve } = Promise.withResolvers<number>();
		this.#waiting = { id, resolve };
		const timeout = setTimeout(resolve, WINDOW_MS, 0);
		const cancel = () => resolve(0);
		signal.addEventListener("abort", cancel, { once: true });
		try {
			const size = await promise;
			signal.throwIfAborted();
			return size;
		} finally {
			clearTimeout(timeout);
			signal.removeEventListener("abort", cancel);
			this.#waiting = undefined;
		}
	}
}

async function discover(cwd: string, proxyPort: number, signal?: AbortSignal) {
	const windows = new Windows();
	const end = new AbortController();
	const stopped = signal ? AbortSignal.any([signal, end.signal]) : end.signal;
	stopped.throwIfAborted();
	const agy = new AcpProcess(
		cwd,
		{
			update: (update, id) => windows.update(update, id),
			permission: async () => undefined,
			exited: (reason) => end.abort(new Error(reason)),
		},
		[],
		proxyPort,
	);
	const stop = () => agy.close();
	stopped.addEventListener("abort", stop, { once: true });
	const timeout = setTimeout(() => end.abort(new Error("Antigravity model discovery timed out.")), 60_000);
	try {
		const { agentInfo } = await initialize(agy);
		const version = asText(asRecord(agentInfo).version);
		const sessions = new Set<string>();
		const open = async () => {
			const { sessionId, configOptions } = await agy.request("session/new", { cwd, mcpServers: [] });
			const model = optionOf(configOptions, "model");
			if (
				typeof sessionId !== "string" ||
				!sessionId ||
				sessions.has(sessionId) ||
				!model?.id ||
				!model.value ||
				!model.values.some((v) => v.value === model.value)
			)
				throw new Error("Missing Antigravity model selection.");
			sessions.add(sessionId);
			return { sessionId, model, configOptions, size: await windows.read(sessionId, stopped) };
		};
		let current = await open();
		const { value: initial, values } = current.model;
		const measured = new Map<string, OfferedModel>();
		const record = (id: string, name: string, options: unknown, size: number) => {
			const levels = optionOf(options, "thought_level")?.values.map((one) => one.value) ?? [];
			measured.set(id, { id, name, contextWindow: size, levels });
		};
		const choose = async (value: string) => {
			const { sessionId, model } = current;
			const { configOptions } = await agy.request("session/set_config_option", {
				sessionId,
				configId: model.id,
				value,
			});
			if (optionOf(configOptions, "model")?.value !== value)
				throw new Error("Antigravity did not confirm the selected model.");
			current.size = current.size ? await windows.read(sessionId, stopped) : 0;
			return configOptions;
		};
		if (new Set(values.map((v) => v.value)).size !== values.length || values.some((v) => !v.value))
			throw new Error("Invalid Antigravity model catalog.");
		const first = values.find((v) => v.value === initial)!;
		const others = values.filter((v) => v.value !== initial);
		const baseline = current.size;
		record(initial, first.name, current.configOptions, baseline);
		// The CLI suppresses equal-size updates. Look for a second reference at the far end
		// of the list, then switch away from the default capacity before each measurement.
		// This only affects probe order: a window still needs its own positive report.
		let alternate: string | undefined;
		const missed = new Map<string, number>();
		for (const { value, name } of others.reverse()) {
			if (!current.size && baseline) current = await open();
			if (alternate && current.size === baseline) await choose(alternate);
			const from = current.size;
			const options = await choose(value);
			record(value, name, options, current.size);
			if (!current.size && from) missed.set(value, from);
			if (current.size && current.size !== baseline) alternate ??= value;
		}
		// A silent switch may be a capacity match OR a missed update. Retry just once from
		// a different confirmed window, never letting the old session answer for this one.
		for (const [id, from] of missed) {
			if (!alternate) break;
			if (!current.size || current.size === from) current = await open();
			if (current.size === from) await choose(alternate);
			if (!current.size || current.size === from) continue;
			const options = await choose(id);
			record(id, measured.get(id)!.name, options, current.size);
		}
		stopped.throwIfAborted();
		return {
			models: values.map((v) => measured.get(v.value)!),
			version: /^\d+\.\d+\.\d+$/.test(version) ? version : "",
		};
	} finally {
		clearTimeout(timeout);
		stopped.removeEventListener("abort", stop);
		agy.close();
	}
}

/** Apply policy to the native catalog, never to a previous effective window. */
export function forPi(model: OfferedModel, config: Policy): OfferedModel {
	return { ...model, contextWindow: effectiveWindow(config, model.id, model.contextWindow) };
}

/** An offered model as pi-ai defines one. It has no price: it counts against the Google plan's quota. */
export function modelOf({ id, name, contextWindow, levels }: OfferedModel): Model<typeof ANTIGRAVITY_API> {
	return {
		id,
		name,
		api: ANTIGRAVITY_API,
		provider: ANTIGRAVITY_PROVIDER,
		baseUrl: "process://agy",
		reasoning: levels.length > 0,
		// `null`: a level it doesn't take.
		thinkingLevelMap: Object.fromEntries(LEVELS.map((level) => [level, levels.includes(level) ? level : null])),
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow,
		maxTokens: MAX_TOKENS,
	};
}
