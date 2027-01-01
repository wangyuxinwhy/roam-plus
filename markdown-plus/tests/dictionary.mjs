import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { thingsHost } from "../../node_modules/@earendil-works/pi-roam/dist/src/api/v1/testing/things-host.js";
import { Book as Old, State } from "../plugin/glossary/v1.ts";
import { Book } from "../plugin/glossary/contract.ts";
import { glossary } from "../plugin/glossary/plugin.ts";
import server from "../plugin/glossary/server.ts";
import { urlOf, inline } from "../plugin/glossary/links.ts";
import { resolve } from "node:path";
for (const url of [
	"javascript:void(0)",
	"data:text/plain,o",
	"https://login@example.org",
	"//example.org",
	"https://e.co\\abc",
])
	assert.equal(urlOf(url), undefined);
assert.deepEqual(
	inline("[文档](https://example.org) 见 https://a.org。")
		.filter((x) => x.url)
		.map((x) => x.label),
	["文档", "https://a.org"],
);
// Write with the released v1 document and kind. Reopen the same on-disk store twice.
const v1 = glossary.thingValue(Old, "entries", { version: 1, schema: State, empty: { revision: 0, entries: [] } });
const stored = {
	revision: 23,
	entries: [{ rev: 20, term: "Example", aliases: ["示例"], definition: "原释义", feedback: ["错字"] }],
};
const original = defineFacet((host) =>
	thingServer(host, Old, {
		values: [v1],
		making: ({ thing }, c) => v1.start(thing, stored, c),
		implement: ({ self, thing }) => ({ book: () => v1.at(self, thing).value }),
	}),
);
const k = await kindServer({ name: glossary.name, root: resolve("plugin/glossary"), server: original }, Old, ctx);
try {
	const thing = await k.thingIn(k.pi);
	const principal = await k.person("Editor");
	await k.world.stop(ctx);
	for (let n = 0; n < 2; n++) {
		const world = await thingsHost(ctx, [{ name: glossary.name, facet: server }], { at: k.world.path });
		try {
			await world.host.root(
				async (c) => {
					const ref = await c.get(Book.contract, { thing, workspace: k.pi });
					const watched = await ref.book.watch(c);
					const state = watched.value;
					assert.deepEqual(state.entries.at(-1), stored.entries[0]);
					const rich = {
						term: "Facet",
						aliases: [],
						translation: "分面",
						ipa: "/ˈfæsɪt/",
						pronunciation: "facet",
						links: [{ label: "文档", url: "https://example.org" }],
						definition: "独立的部分",
					};
					if (!n) {
						assert.deepEqual(state, stored);
						await assert.rejects(ref.add({ ...rich, links: [{ label: "test", url: "javascript:void(0)" }] }, c));
						await ref.add(rich, c);
					} else {
						assert.deepEqual(state.entries[0], { ...rich, rev: 24, feedback: [] });
						assert.equal(state.revision, 24);
					}
					await watched.stop();
				},
				ctx,
				{ principal },
			);
		} finally {
			await world.close(ctx);
		}
	}
	console.log("PASS: SQLite v1 → v2 → reopen: aliases, feedback, revisions, rich entries, URL guards");
} finally {
	await k.close();
}
const hot = await kindServer(
	{ name: glossary.name, root: resolve("plugin/glossary"), server: original },
	Old,
	ctx,
);
try {
	const thing = await hot.thingIn(hot.pi);
	const principal = await hot.person("Editor");
	await hot.world.reload(glossary.name, ctx, server);
	await hot.host.root(
		async (c) => {
			const ref = await c.get(Book.contract, { workspace: hot.pi, thing });
			const watched = await ref.book.watch(c);
			assert.deepEqual(watched.value, stored);
			await watched.stop();
		},
		ctx,
		{ principal },
	);
	console.log("PASS: live server facet upgrade with a populated v1 book");
} finally {
	await hot.close();
}
