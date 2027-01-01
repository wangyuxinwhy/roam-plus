import type { ElementSpec } from "../contract.ts";

// This custom attribute does not go through Elanor's anchor sanitizer.
export function https(value: string) {
	if (!/^https:\/\/[^/]/i.test(value) || /[\s\\<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) return;
	try {
		const url = new URL(value);
		if (!url.username && !url.password && !url.port && !value.split("/")[2]?.includes("@")) return url;
	} catch {
		return;
	}
}
export const card: ElementSpec = {
	name: "LinkCard",
	kind: "block",
	schema: { url: { max: 512 }, label: { optional: true, max: 160 } },
	validate: ({ url }) => !!https(url),
};
