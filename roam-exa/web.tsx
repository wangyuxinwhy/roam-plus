// Web facet for `edic.exa`:
// - Registers `ExaConnectionKind` in Settings (API key vault form, manual Test connection, request defaults).
// - Registers `ExaToolsKind` in Settings → Agent tools via `switchesPage`.
// - Contributes settings translations and Chinese plugin descriptions.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, PluginTexts, SearchIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import {
	ExaConnectionMake,
	ExaConnectionSettings,
	ExaConnectionStatus,
	SETTINGS_READ,
	STATUS_READ,
} from "./connection-settings.tsx";
import { EXA_SWITCHES, ExaConnectionKind, ExaToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { exaPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{
			locale: "zh-Hans",
			plugins: { [exaPlugin.name]: { description: "用 Exa 搜索网页、读取内容并查找相似页面。" } },
		},
		{
			locale: "zh-Hant",
			plugins: { [exaPlugin.name]: { description: "用 Exa 搜尋網頁、讀取內容並尋找相似頁面。" } },
		},
	]);

	thingPage(self, ExaConnectionKind, {
		title: messages.message("connectionTitle"),
		icon: SearchIcon,
		views: [],
		configuration: true,
		status: { component: ExaConnectionStatus, read: STATUS_READ },
		settings: { component: ExaConnectionSettings, read: SETTINGS_READ },
		make: { component: ExaConnectionMake },
		hiddenLine: messages.message("connectionHidden"),
	});

	switchesPage(self, ExaToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: SearchIcon,
		switches: EXA_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			search: {
				label: messages.message("toolSearch"),
				line: messages.message("toolSearchDescription"),
			},
			contents: {
				label: messages.message("toolContents"),
				line: messages.message("toolContentsDescription"),
			},
			find_similar: {
				label: messages.message("toolFindSimilar"),
				line: messages.message("toolFindSimilarDescription"),
			},
		},
	});
});
