import type { BlockEnhancement } from "../contract.web.ts";
import type { ElementSpec } from "../contract.ts";
import { relative, resource } from "../embed/path.ts";

export const player = {
	name: "AudioPlayer",
	kind: "block",
	schema: { path: { max: 512 }, label: { optional: true, max: 160 } },
	validate: ({ path }) => relative(path) && /\.(?:wav|mp3|m4a|ogg|oga|opus|flac|aac)$/i.test(path),
} satisfies ElementSpec;

// Plain links open Files. The old image spelling remains readable in history.
export const audioReference = {
	name: "AudioFile",
	kind: "block",
	schema: { ...player.schema, mode: { values: ["embed", "link"] } },
	validate: player.validate,
	recognize: (source: string) => resource(source),
} satisfies Omit<BlockEnhancement, "component">;
