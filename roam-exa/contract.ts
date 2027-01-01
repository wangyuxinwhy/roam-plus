// The `edic.exa` plugin's public contract (data only; imported by server, worker, and web facets).
//
// Two separate override kinds follow Pi Roam's separation of credentials from tool switches:
// - `ExaConnectionKind` (`edic.exa.connection`): holds the vaulted API key and request defaults; Admin-only edit/make.
// - `ExaToolsKind` (`edic.exa.tools`): implements `AgentTools` via `toolSwitches`, so workspaces and sessions can
//   toggle individual Exa tools or disable them without overriding the parent workspace's API key.

import { admin, bool, type IdOf, int, method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { exaPlugin } from "./plugin.ts";
import {
	ExaConnectionInput,
	ExaContentsRequest,
	ExaContentsResponse,
	ExaFindSimilarRequest,
	ExaFindSimilarResponse,
	ExaSearchRequest,
	ExaSearchResponse,
	ExaTestResult,
} from "./schemas.ts";

export { messages } from "./messages.ts";
export * from "./schemas.ts";

/** The switches of `ExaToolsKind`, in the order Settings shows them. */
export const EXA_SWITCHES = ["search", "contents", "find_similar"] as const;

/** A single tool switch name on `ExaToolsKind`. */
export type ExaSwitch = (typeof EXA_SWITCHES)[number];

/**
 * Exa API connection (`edic.exa.connection`): seeded in Global (`Exa`), overrideable per workspace.
 * - `read` (Viewer): sees whether a key is saved (`configured`) and non-secret defaults, never the key.
 * - `use` (agents, Viewer): invokes server-side Exa API calls (`search`, `contents`, `findSimilar`).
 * - `edit` (people, Admin): configures defaults, saves/clears the vaulted API key, and runs manual connection tests.
 */
export const ExaConnectionKind = exaPlugin.thing("connection", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	placeAtLeast: admin,
	override: true,
	state: {
		configured: bool(),
		baseUrl: str(),
		defaultMaxCharacters: int(),
		timeoutMs: int(),
	},
	methods: {
		configure: method(ExaConnectionInput),
		setApiKey: method(obj({ apiKey: str({ min: 1, max: 512 }) })),
		clearApiKey: method(),
		testConnection: method(undefined, ExaTestResult),
		search: method(ExaSearchRequest, ExaSearchResponse),
		contents: method(ExaContentsRequest, ExaContentsResponse),
		findSimilar: method(ExaFindSimilarRequest, ExaFindSimilarResponse),
	},
	ticks: {
		read: {
			label: messages.message("tickConnectionRead"),
			gives: ["configured", "baseUrl", "defaultMaxCharacters", "timeoutMs"],
			atLeast: viewer,
		},
		use: {
			label: messages.message("tickConnectionUse"),
			for: "agents",
			gives: ["read", "search", "contents", "findSimilar"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickConnectionEdit"),
			for: "people",
			gives: ["read", "configure", "setApiKey", "clearApiKey", "testConnection"],
			atLeast: admin,
		},
	},
	input: ExaConnectionInput,
	seed: { name: "Exa", input: {} },
});

/** An `ExaConnectionKind` thing's id. */
export type ExaConnectionId = IdOf<typeof ExaConnectionKind>;

/** Agent tool switches for Exa (`edic.exa.tools`), shown under Settings → Agent tools. */
export const ExaToolsKind = exaPlugin.thing("tools", toolSwitches(EXA_SWITCHES, "Exa tools"));

/** An `ExaToolsKind` thing's id. */
export type ExaToolsId = IdOf<typeof ExaToolsKind>;
