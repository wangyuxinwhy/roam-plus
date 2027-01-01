import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PluginTexts, TerminalIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { AntigravityProvider } from "./contract.ts";
import { messages, pluginTexts } from "./messages.ts";
import { ProviderSettings, READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, AntigravityProvider, {
		title: messages.message("title"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
		settings: { component: ProviderSettings, read: READ },
	});
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, pluginTexts);
});
