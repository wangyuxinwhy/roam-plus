// Shared by the two facets. Only static, reviewed plugin metadata belongs in guide.
// Never interpolate conversation content or values provided in a rendered tag.
export type Attributes = Readonly<Record<string, string>>;
export type Schema = Readonly<Record<string, { optional?: boolean; max?: number; values?: readonly string[] }>>;
export type InlineMatch = { start: number; end: number; attributes: Attributes };

export type Rule = {
	name: string;
	schema: Schema;
	validate?: (attrs: Attributes) => boolean;
};
export type ElementSpec = Rule & {
	kind: "inline" | "block" | "container";
	guide?: { when: string; example: Attributes };
};
export function valid(def: Rule, attrs: Attributes) {
	if (Object.keys(attrs).some((key) => !Object.hasOwn(def.schema, key))) return false;
	for (const [key, field] of Object.entries(def.schema)) {
		if (!Object.hasOwn(attrs, key)) {
			if (field.optional) continue;
			return false;
		}
		const value = attrs[key];
		if (
			typeof value !== "string" ||
			!value.trim() ||
			value.length > Math.min(512, field.max ?? 128) ||
			/[{}<>\x00-\x1f]/.test(value)
		)
			return false;
		if (field.values && !field.values.includes(value)) return false;
	}
	try {
		return def.validate?.(attrs) ?? true;
	} catch {
		return false;
	}
}
