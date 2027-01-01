import { checkValue } from "@earendil-works/pi-roam/v1";
import { inherit, type Legacy, type Options, stack } from "./contract.ts";

// Frozen name resolution of the imported 0.1.0 snapshot, NOT presets for new users.
const text = {
	mdx: [
		"Montserrat Variable",
		"Montserrat",
		"LXGW WenKai GB Screen",
		"PingFang SC",
		"Hiragino Sans GB",
		"ui-sans-serif",
		"sans-serif",
		"system-ui",
	],
	wenkai: ["LXGW WenKai GB Screen", "Songti SC", "ui-serif", "serif"],
	system: ["system-ui", "PingFang SC", "sans-serif"],
	roam: [],
};
const mono = {
	mdx: [
		"Courier Prime Code",
		"Source Code Pro Variable",
		"Source Code Pro",
		"LXGW WenKai Mono GB Screen",
		"ui-monospace",
		"SFMono-Regular",
		"Menlo",
		"monospace",
	],
	system: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
	roam: [],
};
export function resolve(saved: Options | null, old: Legacy | null, owner: boolean, verifiedSource = false): Options {
	if (saved !== null) return saved;
	if (old === null) return inherit;
	return {
		enabled: old.mode === "on" || (old.mode === "auto" && owner),
		ui: text[old.ui],
		chat: text[old.chat],
		docs: text[old.docs],
		// A naked mdx code identifier alone cannot tell which 0.1.0 stack was active.
		code: old.code === "mdx" && !verifiedSource ? [] : mono[old.code],
		size: old.size,
		leading: old.leading,
		spacing: old.spacing,
		block: { size: old.size * 0.875, leading: 1.55 },
	};
}

export const roles = ["code", "ui", "chat", "docs"] as const;
export const roleOrder = ["code", "chat", "docs", "ui"] as const;
export type Role = (typeof roles)[number];

export function parse(input: string) {
	const names = input.trim() ? input.split(/[,，]/).map((s) => s.trim()) : [];
	return checkValue(stack, names) === undefined ? names : undefined;
}
// Keep fallback names separate: replacing the first font must never discard the rest.
export function choice(names: readonly string[]) {
	return { first: names[0] ?? "", rest: names.slice(1).join("\n") };
}
export function readChoice({ first, rest }: ReturnType<typeof choice>) {
	if (/[,，]/.test(first)) return undefined;
	const more = rest.trim().replace(/\r?\n/g, ",");
	return parse(more ? `${first},${more}` : first);
}

/** Replaces the primary font while preserving fallbacks in order (deduplicating if already present). */
export function setPrimary(names: readonly string[], next: string): string[] {
	if (!next) return [];
	return [next, ...names.slice(1).filter((item) => item !== next)];
}

/**
 * Parses one or more comma/newline-separated fallback font names and appends them to an existing stack.
 * Returns `undefined` when invalid, empty, missing a primary font, or exceeding the 12-name limit.
 */
export function addFallbacks(names: readonly string[], raw: string): string[] | undefined {
	if (!names.length) return undefined;
	const lines = raw
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
	if (!lines.length) return undefined;
	const added: string[] = [];
	for (const line of lines) {
		const parts = line.split(/[,，]/).map((part) => part.trim());
		if (parts.some((part) => !part)) return undefined;
		added.push(...parts);
	}
	if (checkValue(stack, added) !== undefined) return undefined;
	const next = [...names];
	for (const item of added) {
		if (!next.includes(item)) next.push(item);
	}
	return checkValue(stack, next) === undefined ? next : undefined;
}

/** Moves a fallback entry (1-based index in `names`) up (-1) or down (+1). */
export function moveFallback(names: readonly string[], index: number, delta: -1 | 1): string[] {
	const target = index + delta;
	if (index < 1 || index >= names.length || target < 1 || target >= names.length) return [...names];
	const next = [...names];
	[next[index], next[target]] = [next[target], next[index]];
	return next;
}

/** Removes a fallback entry (1-based index in `names`). */
export function removeFallback(names: readonly string[], index: number): string[] {
	if (index < 1 || index >= names.length) return [...names];
	return names.filter((_, at) => at !== index);
}

// Exactly the four @font-face families of the verified upgrade source. Never infer local installation.
export const bundled = [
	"Source Code Pro Variable",
	"LXGW WenKai Mono GB Screen",
	"Montserrat Variable",
	"LXGW WenKai GB Screen",
];
// Standard CSS families, not guesses about installed fonts.
export const systemFamilies = ["monospace", "system-ui", "sans-serif", "serif"] as const;
export function systemFamily(name: string) {
	return systemFamilies.find((item) => item === name);
}
export function suggestions(
	options: Options,
	role: Role,
	first: string,
	verified: boolean,
	query: string,
	label: (name: string) => string,
) {
	const fonts = verified ? bundled : [];
	const all = [
		...new Set([
			"",
			first,
			options[role][0] ?? "",
			...fonts,
			...systemFamilies,
			...options[role],
			...roles.flatMap((key) => options[key]),
		]),
	];
	const text = query.trim();
	const filter = text.toLowerCase();
	const found = all.filter(
		(name) => name.toLowerCase().includes(filter) || label(name).toLowerCase().includes(filter),
	);
	// A typed name is a choice too, not a test of whether a font is installed.
	const custom = text && !all.includes(text) && checkValue(stack, [text]) === undefined ? text : undefined;
	if (custom) {
		all.push(custom);
		found.push(custom);
	}
	return { all, found, custom };
}

/** Quick-add candidates for the fallback chain, excluding names already present in this role's stack. */
export function fallbackSuggestions(options: Options, role: Role, verified: boolean): string[] {
	const existing = new Set(options[role]);
	const fonts = verified ? bundled : [];
	const pool = [...new Set([...fonts, ...roleOrder.flatMap((key) => options[key]), ...systemFamilies])];
	return pool.filter((name) => name && !existing.has(name));
}

// Same last resort as the live styles, even when the first choice is missing here.
export const fallback = {
	code: "var(--primitive-font-family-mono, monospace)",
	ui: "var(--primitive-font-family-sans-serif, sans-serif)",
	chat: "var(--semantic-font-family-ui)",
	docs: "var(--primitive-font-family-serif, serif)",
};
const generic =
	/^(?:system-ui|(?:ui-)?(?:sans-serif|serif|monospace)|ui-rounded|cursive|fantasy|math|emoji|fangsong)$/i;
export function isGenericFamily(name: string): boolean {
	return generic.test(name);
}

/**
 * First distinct non-generic fallback font for overview display (skipping bare non-Variable aliases of the primary).
 */
export function secondaryPreviewName(names: readonly string[]): string | undefined {
	if (names.length < 2) return undefined;
	const primary = names[0].toLowerCase();
	for (const candidate of names.slice(1)) {
		if (generic.test(candidate)) continue;
		if (primary === `${candidate.toLowerCase()} variable`) continue;
		return candidate;
	}
	return undefined;
}

export function family(names: readonly string[], role: Role): string | undefined {
	if (!names.length || checkValue(stack, names) !== undefined) return undefined;
	const quoted = names.map((name) => (generic.test(name) ? name : `"${name}"`));
	if (!generic.test(names[names.length - 1])) quoted.push(fallback[role]);
	return quoted.join(", ");
}
export function variables(o: Options) {
	const entries: Record<string, string> = {};
	for (const role of roles) {
		const value = family(o[role], role);
		if (value) entries[role] = value;
	}
	if (o.size !== null) entries.size = `${o.size / 16}rem`;
	if (o.leading !== null) entries.leading = String(o.leading);
	if (o.spacing !== null) entries.spacing = `${o.spacing}em`;
	if (o.block) {
		entries.block = `${o.block.size / 16}rem`;
		entries["block-leading"] = String(o.block.leading);
	}
	return entries;
}

export function sameOptions(a: Options, b: Options): boolean {
	if (
		a.enabled !== b.enabled ||
		a.size !== b.size ||
		a.leading !== b.leading ||
		a.spacing !== b.spacing ||
		(a.block === null) !== (b.block === null)
	) {
		return false;
	}
	if (a.block && b.block && (a.block.size !== b.block.size || a.block.leading !== b.block.leading)) {
		return false;
	}
	for (const role of roles) {
		if (a[role].length !== b[role].length) return false;
		for (let i = 0; i < a[role].length; i++) {
			if (a[role][i] !== b[role][i]) return false;
		}
	}
	return true;
}
