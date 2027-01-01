import type { BlockEnhancement } from "../contract.web.ts";
import { relative, resource } from "../embed/path.ts";
export const picture = {
	name: "WorkspacePicture",
	kind: "block",
	schema: {
		path: { max: 512 },
		label: { max: 160 },
		caption: { optional: true, max: 240 },
		mode: { values: ["link", "embed"] },
	},
	validate: ({ path }) => relative(path) && /\.(?:png|jpg|jpeg|gif|webp|avif|bmp|ico)$/i.test(path),
	recognize: (source: string) => resource(source, true),
} satisfies Omit<BlockEnhancement, "component">;
