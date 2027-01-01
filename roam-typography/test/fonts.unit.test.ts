import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { Fonts, inherit, type Legacy, Previous } from "../contract.ts";
import {
	addFallbacks,
	bundled,
	choice,
	fallbackSuggestions,
	family,
	moveFallback,
	parse,
	readChoice,
	removeFallback,
	resolve,
	sameOptions,
	secondaryPreviewName,
	setPrimary,
	suggestions,
	variables,
} from "../fonts.ts";

it("inherits all fields independently, including zero letter spacing vs absent", () => {
	for (const owner of [true, false]) assert.deepEqual(variables(resolve(null, null, owner)), {});
	assert.deepEqual(variables({ ...inherit, code: ["A Font", "等宽", "monospace"] }), {
		code: '"A Font", "等宽", monospace',
	});
	assert.deepEqual(variables({ ...inherit, spacing: 0 }), { spacing: "0em" });
	assert.deepEqual(variables({ ...inherit, leading: 1.4 }), { leading: "1.4" });
});
it("accepts family names, never interpolates CSS or URLs", () => {
	assert.deepEqual(parse("   "), []);
	assert.deepEqual(parse(" A B， 中文 , C++ "), ["A B", "中文", "C++"]);
	assert.equal(
		family(["inherit", "var(--foo)", "url(https://example.invalid)", "system-ui"], "ui"),
		'"inherit", "var(--foo)", "url(https://example.invalid)", system-ui',
	);
	for (const name of ['A";color:red', "A\\", "A{", "A\nB", "x".repeat(97)]) {
		assert.equal(parse(name), undefined);
		assert.equal(family([name], "code"), undefined);
		assert.ok(checkValue(Fonts.schema, { ...inherit, code: [name] }));
	}
	assert.equal(parse("A,,B"), undefined);
	assert.equal(parse(Array(13).fill("A").join(",")), undefined);
});
it("edits the first choice independently, preserving ordered fallback names and limits", () => {
	const names = ["First", "中文 等宽", "Another", "monospace"];
	const initial = choice(names);
	assert.deepEqual(initial, { first: "First", rest: "中文 等宽\nAnother\nmonospace" });
	assert.deepEqual(readChoice(initial), names);
	assert.deepEqual(readChoice({ ...initial, first: "New" }), ["New", ...names.slice(1)]);
	assert.deepEqual(readChoice({ first: "New", rest: " A，B\r\nC\n" }), ["New", "A", "B", "C"]);
	assert.deepEqual(readChoice(choice([])), []);
	assert.equal(readChoice({ ...initial, first: "" }), undefined);
	assert.equal(readChoice({ ...initial, first: "Two, names" }), undefined);
	assert.equal(readChoice({ ...initial, rest: "A; color:red" }), undefined);
	assert.equal(readChoice({ ...initial, rest: Array(12).fill("A").join("\n") }), undefined);
});

it("offers generic choices on first use and distinguishes verified families from user input", () => {
	const menu = (verified: boolean, query = "", options = inherit) =>
		suggestions(options, "code", options.code[0] ?? "", verified, query, (name) =>
			name === "monospace" ? "等宽" : name || "Pi Roam default",
		);
	const system = ["monospace", "system-ui", "sans-serif", "serif"];
	assert.deepEqual(menu(false).found, ["", ...system]);
	assert.deepEqual(menu(false, "等").found, ["monospace", "等"]);
	assert.deepEqual(menu(true).found, ["", ...bundled, ...system]);
	assert.deepEqual(menu(true, "SOURCE").found, ["Source Code Pro Variable", "SOURCE"]);
	const mine = { ...inherit, code: ["Preferred", "Fallback"], ui: ["Fallback", "A font"] };
	assert.deepEqual(menu(false, "", mine).found, ["", "Preferred", ...system, "Fallback", "A font"]);
	assert.deepEqual(menu(false, "Preferred", mine).found, ["Preferred"]);
	assert.equal(menu(false, "Preferred", mine).custom, undefined);
	assert.equal(menu(false, "其他字体").custom, "其他字体");
	assert.deepEqual(menu(true, '"; color:red').found, []);
	assert.deepEqual(menu(false, "x".repeat(97)).found, []);
	assert.ok(!menu(true).all.includes("Courier Prime Code"));
});

it("recognizes only valid saved v1 rows; saved Auto retains its condition, never a new default", () => {
	const old: Legacy = {
		mode: "auto",
		ui: "system",
		chat: "wenkai",
		docs: "roam",
		code: "mdx",
		size: 15.5,
		leading: 1.75,
		spacing: 0,
	};
	assert.equal(Previous.migrate?.({ ...old, code: "new" }, 1), null);
	assert.equal(Previous.migrate?.(old, 0), null);
	assert.deepEqual(Previous.migrate?.(old, 1), old);
	for (const owner of [true, false]) {
		assert.equal(resolve(null, old, owner).enabled, owner);
		assert.equal(resolve(null, { ...old, mode: "off" }, owner).enabled, false);
		assert.equal(resolve(null, { ...old, mode: "on" }, owner).enabled, true);
		assert.deepEqual(resolve(inherit, old, owner), inherit);
	}
	assert.deepEqual(resolve(null, old, true).code, []);
	const migrated = resolve(null, old, true, true);
	assert.deepEqual(migrated.docs, []);
	assert.equal(migrated.chat[0], "LXGW WenKai GB Screen");
	assert.equal(migrated.ui[0], "system-ui");
	assert.equal(migrated.code[0], "Courier Prime Code");
	assert.equal(variables(migrated).size, "0.96875rem");
	assert.equal(checkValue(Fonts.schema, migrated), undefined);
});

it("a verified import keeps the complete fallback order and actual code metrics independently", () => {
	const former: Legacy = {
		mode: "on",
		code: "mdx",
		ui: "mdx",
		chat: "mdx",
		docs: "mdx",
		size: 15.5,
		leading: 1.75,
		spacing: 0,
	};
	assert.deepEqual(resolve(null, null, true, true), inherit);
	const pinned = resolve(null, former, false, true);
	assert.deepEqual(pinned.code, [
		"Courier Prime Code",
		"Source Code Pro Variable",
		"Source Code Pro",
		"LXGW WenKai Mono GB Screen",
		"ui-monospace",
		"SFMono-Regular",
		"Menlo",
		"monospace",
	]);
	assert.deepEqual(pinned.block, { size: 13.5625, leading: 1.55 });
	assert.equal(variables({ ...pinned, size: 22, code: ["Different"] }).block, "0.84765625rem");
	assert.equal(variables({ ...pinned, block: null }).block, undefined);
	assert.deepEqual(resolve(inherit, former, true, true), inherit);
	const { block: _block, ...previous } = pinned;
	assert.deepEqual(Fonts.migrate?.(previous, 1), { ...pinned, block: null });
});

it("updates primary, fallback chain order, multi-paste, and overview preview helpers safely", () => {
	const stack = ["Courier Prime Code", "Source Code Pro Variable", "LXGW WenKai Mono GB Screen", "monospace"];
	assert.deepEqual(setPrimary(stack, "Menlo"), [
		"Menlo",
		"Source Code Pro Variable",
		"LXGW WenKai Mono GB Screen",
		"monospace",
	]);
	// Choosing an existing fallback as primary promotes it without duplication.
	assert.deepEqual(setPrimary(stack, "Source Code Pro Variable"), [
		"Source Code Pro Variable",
		"LXGW WenKai Mono GB Screen",
		"monospace",
	]);
	assert.deepEqual(setPrimary(stack, ""), []);

	assert.deepEqual(addFallbacks(["Menlo"], "PingFang SC\nNoto Sans Mono, monospace"), [
		"Menlo",
		"PingFang SC",
		"Noto Sans Mono",
		"monospace",
	]);
	// Duplicates are ignored; invalid or empty inputs or overflow beyond 12 return undefined.
	assert.deepEqual(addFallbacks(["Menlo", "PingFang SC"], "PingFang SC，Courier"), [
		"Menlo",
		"PingFang SC",
		"Courier",
	]);
	assert.equal(addFallbacks([], "Menlo"), undefined);
	assert.equal(addFallbacks(["Menlo"], "   "), undefined);
	assert.equal(addFallbacks(["Menlo"], "A,,B"), undefined);
	assert.equal(addFallbacks(["Menlo"], 'Bad";color:red'), undefined);
	assert.equal(
		addFallbacks(["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"], "F13"),
		undefined,
	);

	assert.deepEqual(moveFallback(stack, 2, -1), [
		"Courier Prime Code",
		"LXGW WenKai Mono GB Screen",
		"Source Code Pro Variable",
		"monospace",
	]);
	assert.deepEqual(moveFallback(stack, 1, 1), [
		"Courier Prime Code",
		"LXGW WenKai Mono GB Screen",
		"Source Code Pro Variable",
		"monospace",
	]);
	// Index 0 (primary) and out-of-range moves are no-ops.
	assert.deepEqual(moveFallback(stack, 1, -1), stack);
	assert.deepEqual(removeFallback(stack, 2), ["Courier Prime Code", "Source Code Pro Variable", "monospace"]);
	assert.deepEqual(removeFallback(stack, 0), stack);

	// Skips bare non-Variable alias of primary and generic CSS families.
	assert.equal(
		secondaryPreviewName(["Montserrat Variable", "Montserrat", "LXGW WenKai GB Screen", "sans-serif"]),
		"LXGW WenKai GB Screen",
	);
	assert.equal(secondaryPreviewName(["Menlo", "ui-monospace", "monospace"]), undefined);
	assert.equal(secondaryPreviewName(["Courier Prime Code", "Source Code Pro Variable"]), "Source Code Pro Variable");

	const quick = fallbackSuggestions({ ...inherit, code: ["Source Code Pro Variable", "monospace"] }, "code", true);
	assert(!quick.includes("Source Code Pro Variable"));
	assert(!quick.includes("monospace"));
	assert(quick.includes("LXGW WenKai Mono GB Screen"));
	assert(quick.includes("sans-serif"));

	assert.equal(sameOptions(inherit, { ...inherit }), true);
	assert.equal(sameOptions(inherit, { ...inherit, enabled: false }), false);
	assert.equal(sameOptions(inherit, { ...inherit, code: ["Menlo"] }), false);
	assert.equal(sameOptions(inherit, { ...inherit, block: { size: 13.5, leading: 1.55 } }), false);
});
