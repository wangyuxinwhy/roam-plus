// Pure policy shared by the thing, its settings face and the provider worker.
import { arr, bool, checkValue, int, lit, nul, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";

const Limit = int({ min: 65536, max: Number.MAX_SAFE_INTEGER });
const Port = int({ min: 0, max: 65535 }); // zero inherits the process's network
// Exact CLI component IDs. Never accept arbitrary YAML, wildcard grants or MCP names.
export const NATIVE_TOOLS = [
	"search_web",
	"read_file",
	"edit_file",
	"write_file",
	"run_command",
	"manage_task",
] as const;
const nativeTools = arr(oneOf(...NATIVE_TOOLS), { max: NATIVE_TOOLS.length });
const LaunchV1 = {
	sandbox: bool(),
	disableTelemetry: bool(),
	proxyPort: Port,
	idleMinutes: int({ min: 1, max: 60 }),
	waitSeconds: int({ min: 10, max: 150 }),
};
const PolicyV1 = {
	...LaunchV1,
	maxContextWindow: union([Limit, nul()]),
	overrides: arr(obj({ id: str({ min: 1, max: 200 }), window: Limit }), { max: 512 }),
};
export const Policy = obj({ ...PolicyV1, nativeTools });
export type Policy = Static<typeof Policy>;
export const DEFAULTS: Policy = {
	nativeTools: [],
	sandbox: true,
	disableTelemetry: true,
	proxyPort: 0,
	idleMinutes: 5,
	waitSeconds: 150,
	maxContextWindow: null,
	overrides: [],
};
const revision = int({ min: 0 });
export const StoredV1 = obj({ revision, policy: obj(PolicyV1) });
export const Stored = obj({ revision, policy: Policy });
export type Stored = Static<typeof Stored>;
export const Budget = obj({ id: str(), name: str(), native: int(), effective: int() });
const status = {
	owner: bool(),
	networkManaged: bool(),
	networkInvalid: bool(),
	effectivePort: Port,
	models: arr(Budget),
	agentVersion: str(),
	checkedAt: int(),
	health: oneOf("loading", "migration", "network", "login", "failed", "ready", "changed"),
};
export const DashboardV1 = obj({ settings: StoredV1, ...status });
export const Dashboard = obj({ settings: Stored, ...status });
export type Dashboard = Static<typeof Dashboard>;

export function migrateSettings(old: unknown, from: number): Stored {
	if (from !== 1 || checkValue(StoredV1, old) !== undefined) throw new Error("Invalid previous Antigravity settings.");
	const stored = old as Static<typeof StoredV1>;
	return { revision: stored.revision, policy: { ...stored.policy, nativeTools: [] } };
}

function unique(tools: Policy["nativeTools"]) {
	return new Set(tools).size === tools.length;
}

export function validPolicy(policy: Policy): boolean {
	if (checkValue(Policy, policy) !== undefined || !unique(policy.nativeTools)) return false;
	const ids = new Set<string>();
	for (const { id } of policy.overrides) {
		if (id.trim() !== id || ids.has(id)) return false;
		ids.add(id);
	}
	return true;
}

export function effectiveWindow(policy: Policy, id: string, native: number): number {
	return Math.min(native, policy.overrides.find((one) => one.id === id)?.window ?? policy.maxContextWindow ?? native);
}

export const SNAPSHOT_ENV = "PI_ANTIGRAVITY_LAUNCH";
const Snapshot = obj({ version: lit(2), revision: int({ min: 1 }), ...LaunchV1, nativeTools });
export type Snapshot = Static<typeof Snapshot>;

export function snapshot({ revision, policy }: Stored, proxyPort: number): Snapshot {
	const { sandbox, disableTelemetry, idleMinutes, waitSeconds } = policy;
	return {
		version: 2,
		revision,
		nativeTools: [...policy.nativeTools],
		sandbox,
		disableTelemetry,
		proxyPort,
		idleMinutes,
		waitSeconds,
	};
}

export function received(text: string | undefined): Snapshot {
	let value: unknown;
	try {
		value = JSON.parse(text ?? "null");
	} catch {
		value = null;
	}
	if (checkValue(Snapshot, value) !== undefined || !unique((value as Snapshot).nativeTools))
		throw new Error("Missing or invalid Antigravity launch snapshot. Reload the provider.");
	return value as Snapshot;
}
