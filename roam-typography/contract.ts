import { arr, bool, checkValue, nullable, num, obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { typography } from "./plugin.ts";

export const sizes = [14, 15, 15.5, 16, 17, 18, 20, 22] as const;
export const heights = [1.4, 1.5, 1.6, 1.75, 1.85, 2] as const;
export const spacings = [0, 0.01, 0.02, 0.04, 0.06] as const;
const size = oneOf(...sizes);
const leading = oneOf(...heights);
const spacing = oneOf(...spacings);

// Ordered family names, never CSS. [] and null mean no declaration for that field.
export const stack = arr(str({ min: 1, max: 96, pattern: '^[^\\x00-\\x1f\\x7f,，;{}\\\\"]+$' }), { max: 12 });
const fields = {
	enabled: bool(),
	ui: stack,
	chat: stack,
	docs: stack,
	code: stack,
	size: nullable(size),
	leading: nullable(leading),
	spacing: nullable(spacing),
};
const first = obj(fields);
// Only imports carry explicit metrics for code, independent of a family choice or later body edits.
const schema = obj({
	...fields,
	block: nullable(obj({ size: num({ min: 8, max: 30 }), leading: num({ min: 1, max: 3 }) })),
});
export type Options = Static<typeof schema>;
export const inherit: Options = {
	enabled: true,
	ui: [],
	chat: [],
	docs: [],
	code: [],
	size: null,
	leading: null,
	spacing: null,
	block: null,
};
export const Fonts = typography.preference<Options | null>("fonts", {
	version: 2,
	schema: nullable(schema),
	default: null,
	migrate: (value, from) =>
		from === 1 && checkValue(first, value) === undefined ? { ...(value as Static<typeof first>), block: null } : null,
});

// Read through the old key. A versioned default distinguishes NO row from a saved auto row.
// Never write version 2 there: Pi rejects older clients' writes over newer rows on downgrade.
const family = oneOf("mdx", "system", "wenkai", "roam");
export const legacySchema = obj({
	mode: oneOf("auto", "on", "off"),
	ui: family,
	chat: family,
	docs: family,
	code: oneOf("mdx", "system", "roam"),
	size,
	leading,
	spacing,
});
export type Legacy = Static<typeof legacySchema>;
export const Previous = typography.preference<Legacy | null>("settings", {
	version: 2,
	schema: nullable(legacySchema),
	default: null,
	migrate: (value, from) => (from === 1 && checkValue(legacySchema, value) === undefined ? (value as Legacy) : null),
});
