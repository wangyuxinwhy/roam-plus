import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { messages, pluginTexts } from "../messages.ts";

it("localizes only the Antigravity listing in both Chinese scripts and leaves the English fallback in the manifest", () => {
	const manifest = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
	assert.equal(manifest.title, "Antigravity");
	assert.equal(manifest.description, "Use Antigravity models in Pi Roam.");
	assert.deepEqual(pluginTexts.map((entry) => entry.locale).sort(), ["zh-Hans", "zh-Hant"]);
	for (const { plugins } of pluginTexts) {
		assert.deepEqual(plugins, {
			[manifest.name]: { title: manifest.title, description: "在 Pi Roam 中使用 Antigravity 模型。" },
		});
	}
});

it("registers simplified settings only for zh-Hans without adding a global zh locale", () => {
	assert.deepEqual(
		messages.translations.map((entry) => entry.locale),
		["en", "zh-Hans"],
	);
});
