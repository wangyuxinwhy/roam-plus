import { type IdOf, nul, obj, viewer } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { antigravityPlugin } from "./plugin.ts";
import { Dashboard, DashboardV1, Stored, StoredV1 } from "./policy.ts";
/** The pi-ai provider id of Antigravity's models, and the API their requests go through (`agy/provider.ts`). */
export const ANTIGRAVITY_PROVIDER = "antigravity" as ProviderTypeId;
export const ANTIGRAVITY_API = "antigravity-acp";

/** Antigravity as a model provider: one thing, made in Pi by the plugin's server. `agy` owns the sign-in. */
const ProviderV1 = antigravityPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	ticks: {},
	input: obj({}),
});

const ProviderV2 = ProviderV1.evolve(
	(e) =>
		e
			.addState("dashboard", DashboardV1)
			.addMethod("savePolicy", StoredV1, nul())
			.addMethod("probe", obj({}), nul())
			.addTick("preferences", {
				label: messages.message("preferences"),
				gives: ["dashboard", "savePolicy", "probe"],
			}),
	{ for: { preferences: "people" }, atLeast: { preferences: viewer } },
);
export const AntigravityProvider = ProviderV2.evolve((e) => e.state("dashboard", Dashboard).args("savePolicy", Stored));
export type ProviderThing = IdOf<typeof AntigravityProvider>;
