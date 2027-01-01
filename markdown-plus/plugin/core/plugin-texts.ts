import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

// PluginTexts supplies labels only: it does not install or enable the optional glossary.
export const pluginTexts: readonly PluginTextsEntry[] = [
	{
		locale: "zh-Hans",
		plugins: {
			"edic.markdown": {
				title: "Markdown+",
				description: "在回答中预览文件、图片、音频、链接和 Things。",
			},
			"edic.glossary": {
				title: "Markdown+ · 术语库",
				description: "在回答中查看术语释义并编辑词条。",
			},
		},
	},
	{
		locale: "zh-Hant",
		plugins: {
			"edic.markdown": {
				title: "Markdown+",
				description: "在回答中預覽檔案、圖片、音訊、連結和 Things。",
			},
			"edic.glossary": {
				title: "Markdown+ · 術語庫",
				description: "在回答中查看術語解釋並編輯詞條。",
			},
		},
	},
];
