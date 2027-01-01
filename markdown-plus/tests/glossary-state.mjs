import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx, until } from "@earendil-works/pi-roam/v1";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Book } from "../plugin/glossary/contract.ts";
import server from "../plugin/glossary/server.ts";
import { glossary } from "../plugin/glossary/plugin.ts";
import { compile } from "../plugin/glossary/match.ts";
import { initial, change } from "../plugin/glossary/book.ts";
import { resolve } from "node:path";
const fail = (why) => {
	throw Error(why);
};
const added = change(
	initial,
	{ term: "Pi", definition: "Pi", aliases: ["C++", ".NET", "苹果", "苹果树", "MD+"] },
	fail,
);
const found = compile(added);
assert.deepEqual(
	[...found.match("用Pi，apple PIE 苹果树 MD+ .NET C++，Pi")].map((x) => x.attributes.ref),
	["pi", "苹果树", "md+", ".net", "c++", "pi"],
);
assert.throws(() => change(added, { term: "pi", definition: "duplicate", aliases: [] }, fail), /已存在/);
assert.throws(() => change(added, { term: "苹果", definition: "duplicate", aliases: [] }, fail), /已存在/);
assert.throws(() => change(added, { rev: 4096, note: "old" }, fail), /已更新/);
const k = await kindServer({ name: glossary.name, root: resolve("plugin/glossary"), server }, Book, ctx);
try {
	const id = await k.thingIn(k.pi);
	const reader = await k.person("Reader");
	const party = { kind: "person", person: reader.person };
	await k.role(k.pi, id, party, "viewer");
	await k.holding(reader, k.pi, id, async (ref) => {
		assert.ok(ref.book);
		for (const method of ["add", "edit", "remove", "suggest"]) assert.equal(ref[method], undefined);
	});
	await k.role(k.pi, id, party, "participant");
	await k.holding(reader, k.pi, id, async (ref, c) => {
		assert.equal(ref.edit, undefined);
		assert.equal(ref.remove, undefined);
		await Promise.all(["赤松", "白松"].map((term) => ref.add({ term, definition: "树", aliases: [] }, c)));
		const updated = await until(
			ref.book,
			(b) => b.entries.length === initial.entries.length + 2,
			within("updated", c),
		);
		const rev = updated.entries[0].rev;
		await ref.suggest({ rev, note: "请补充" }, c);
		await assert.rejects(ref.suggest({ rev, note: "旧版" }, c));
	});
	console.log("PASS: glossary boundaries, aliases, role checks, concurrent additions and stale updates");
} finally {
	await k.close();
}
