// Pi owns conversations and subagents. No second chat surface or agent tools.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { antigravityProvider, endProvider } from "./agy/provider.ts";
import { AntigravityProvider } from "./contract.ts";
import { antigravityPlugin } from "./plugin.ts";
export default defineFacet((host, self) => {
	contribute(host, antigravityPlugin.id("end-provider"), (object) => {
		object.open(async () => null, endProvider);
	});
	thingHarness(self, AntigravityProvider);
	self.contribute(ModelProviderCode, [{ kind: AntigravityProvider.name, load: async () => antigravityProvider() }]);
});
