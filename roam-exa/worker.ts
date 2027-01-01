// Worker facet for `edic.exa`:
// - Tracks the nearest held `ExaConnectionKind` thing (inherited from Global or overridden in a workspace).
// - Exposes `search`, `contents`, and `find_similar` behind Code Mode via `switchedTools` + `switchesTools` on
//   `ExaToolsKind`, so each workspace/session can toggle tools independently of API key credentials.

import { type Context, defineFacet, forbidden, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type HeldThing, switchedTools, switchesTools, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { EXA_SWITCHES, ExaConnectionKind, ExaToolsKind } from "./contract.ts";
import { EXA_DESCRIPTION, EXA_INSTRUCTIONS, type ExaUseConnection, exaTools } from "./exa-tools.ts";

type HeldConnection = HeldThing<typeof ExaConnectionKind>;

export default defineFacet((_host, self) => {
	let nearestConnection: HeldConnection | undefined;

	thingHarness(self, ExaConnectionKind, (things) => {
		nearestConnection = things.at(-1);
		return {};
	});

	const resolveConnection = async (context: Context): Promise<ExaUseConnection> => {
		const current = nearestConnection;
		if (current === undefined) {
			throw forbidden(
				"Exa connection is disabled or unavailable in this workspace. Ask a workspace admin to enable Exa in Settings.",
			);
		}
		if (current.ref.state.value.kind === "loading") {
			await settled(current.ref.state, context);
		}
		if (nearestConnection?.thing !== current.thing) {
			return resolveConnection(context);
		}
		const use = current.ref.state.value.kind === "live" ? withTicks(current.ref, "use") : undefined;
		if (use === undefined) {
			throw forbidden(
				"Exa API access is not granted in this session. Ask a workspace admin to enable Exa in Settings.",
			);
		}
		return use;
	};

	switchedTools(self, ExaToolsKind, exaTools(resolveConnection));
	switchesTools(self, ExaToolsKind, {
		description: EXA_DESCRIPTION,
		instructions: EXA_INSTRUCTIONS,
		names: EXA_SWITCHES,
		seed: "Exa tools",
	});
});

async function settled(state: HeldConnection["ref"]["state"], context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
