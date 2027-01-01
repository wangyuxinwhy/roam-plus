// Released contract; retain its exact shape for Book.evolve and migration tests.
import {
	arr,
	editor,
	participant,
	viewer,
	str,
	int,
	method,
	obj,
	opt,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { glossary } from "./plugin.ts";
import { messages } from "./messages.ts";
export const word = str({ min: 1, max: 64 });
export const note = str({ min: 1, max: 360 });
export const fields = { term: word, definition: str({ min: 1, max: 1200 }), aliases: arr(word, { max: 8 }) };
export const Draft = obj(fields);
export type Draft = Static<typeof Draft>;
const version = { rev: int({ min: 1 }) };
export const Entry = obj({ ...fields, ...version, feedback: arr(note) });
export type Entry = Static<typeof Entry>;
export const State = obj({ revision: int({ min: 0 }), entries: arr(Entry) });
export type State = Static<typeof State>;
export const View = glossary.view("book");
export const Book = glossary.thing("book", {
	version: 1,
	override: true,
	make: { atLeast: editor },
	state: { book: State },
	input: obj({
		first: opt(Draft),
		replace: opt(int({ min: 1 })),
		omit: opt(int({ min: 1 })),
		feedback: opt(obj({ ...version, note })),
	}),
	methods: {
		add: method(Draft),
		edit: method(obj({ ...fields, ...version })),
		remove: method(obj(version)),
		suggest: method(obj({ ...version, note })),
	},
	ticks: {
		read: { label: messages.message("read"), atLeast: viewer, gives: ["book"] },
		addTerms: { label: messages.message("add"), atLeast: participant, gives: ["read", "add"] },
		feedback: {
			label: messages.message("feedback"),
			atLeast: participant,
			for: "people",
			gives: ["read", "suggest"],
		},
		manage: { label: messages.message("edit"), atLeast: editor, for: "people", gives: ["read", "edit", "remove"] },
	},
});
