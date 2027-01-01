import { arr, obj, int, str, opt, type Static } from "@earendil-works/pi-roam/v1";
import { Book as V1, fields as previous, note } from "./v1.ts";
export { word, note, View } from "./v1.ts";
const short = str({ min: 1, max: 80 });
const reference = obj({ label: str({ min: 1, max: 32 }), url: str({ min: 1, max: 1024 }) });
export const fields = {
	...previous,
	translation: opt(short),
	ipa: opt(short),
	pronunciation: opt(short),
	links: opt(arr(reference, { max: 4 })),
};
export const Draft = obj(fields);
export type Draft = Static<typeof Draft>;
const version = { rev: int({ min: 1 }) };
export const Entry = obj({ ...fields, ...version, feedback: arr(note) });
export type Entry = Static<typeof Entry>;
export const State = obj({ revision: int({ min: 0 }), entries: arr(Entry) });
export type State = Static<typeof State>;
export const Book = V1.evolve(
	(e) =>
		e
			.state("book", State)
			.args("add", Draft)
			.args("edit", obj({ ...fields, ...version })),
	{
		input: obj({
			first: opt(Draft),
			replace: opt(int({ min: 1 })),
			omit: opt(int({ min: 1 })),
			feedback: opt(obj({ ...version, note })),
		}),
	},
);
