// Server only. One-time import of the 0.5 files, never a second source of truth.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DEFAULTS, type Policy, validPolicy } from "../policy.ts";
import { proxyPort } from "./proxy.ts";

export type ProviderConfig = {
	readonly sandbox: boolean;
	readonly disableTelemetry: boolean;
	readonly maxContextWindow: number | undefined;
	readonly modelOverrides: ReadonlyMap<string, number>;
};

function invalid(reason: string): never {
	throw new Error(`Invalid Antigravity provider config: ${reason}`);
}

function object(value: unknown, field: string): Record<string, unknown> {
	if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(`${field} must be an object.`);
	return value as Record<string, unknown>;
}

// Old file input is validated before writing a complete policy.
function limit(value: unknown): number {
	if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 65_536) {
		invalid("maxContextWindow must be an integer of at least 65536 tokens.");
	}
	return value;
}

export function parseConfig(input: unknown): ProviderConfig {
	const {
		sandbox = true,
		disableTelemetry = true,
		maxContextWindow,
		modelOverrides = {},
		...extra
	} = object(input, "config");
	if (Object.hasOwn(extra, "providerMode")) invalid("Remove providerMode. The provider is always Pi-managed.");
	if (Object.keys(extra).length)
		invalid("Expected only sandbox, disableTelemetry, maxContextWindow and modelOverrides.");
	if (typeof sandbox !== "boolean" || typeof disableTelemetry !== "boolean")
		invalid("sandbox and disableTelemetry must be booleans.");
	const overrides = new Map<string, number>();
	for (const [id, entry] of Object.entries(object(modelOverrides, "modelOverrides"))) {
		const override = object(entry, "modelOverrides entry");
		if (
			!id ||
			id.trim() !== id ||
			Object.keys(override).length !== 1 ||
			!Object.hasOwn(override, "maxContextWindow")
		) {
			invalid("Each modelOverrides entry needs a model ID and exactly one maxContextWindow.");
		}
		overrides.set(id, limit(override.maxContextWindow));
	}
	return {
		sandbox,
		disableTelemetry,
		maxContextWindow: maxContextWindow === undefined ? undefined : limit(maxContextWindow),
		modelOverrides: overrides,
	};
}

/** These files are only migration inputs. */
export function providerConfig(
	path = process.env.PI_ANTIGRAVITY_CONFIG ?? join(homedir(), ".config", "pi", "edgardo.antigravity.json"),
): ProviderConfig {
	let raw: string;
	try {
		raw = readFileSync(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return parseConfig({});
		throw error;
	}
	let input: unknown;
	try {
		input = JSON.parse(raw);
	} catch {
		invalid("Expected JSON in the provider config file.");
	}
	return parseConfig(input);
}

export function importPolicy(): Policy {
	const old = providerConfig();
	const file = process.env.PI_ANTIGRAVITY_PROXY_FILE ?? join(homedir(), ".config", "pi", "edgardo.antigravity.proxy");
	let proxy: string | undefined;
	try {
		proxy = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const policy: Policy = {
		...DEFAULTS,
		proxyPort: proxyPort(proxy),
		sandbox: old.sandbox,
		disableTelemetry: old.disableTelemetry,
		maxContextWindow: old.maxContextWindow ?? null,
		overrides: [...old.modelOverrides].map(([id, window]) => ({ id, window })),
	};
	if (!validPolicy(policy)) invalid("Cannot import provider settings.");
	return policy;
}
