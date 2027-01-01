import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { glossary } from "./plugin.ts";
import { Book, State } from "./contract.ts";
import { change, initial } from "./book.ts";
const content = glossary.thingValue(Book, "entries", {
	version: 2,
	schema: State,
	empty: initial,
	// V2 only adds optional fields. Keep all V1 data, including aliases, rev and pending feedback.
	migrate(old, from) {
		if (from !== 1) throw Error("Unknown glossary version: " + from);
		return old as State;
	},
});
function fail(reason: string): never {
	throw invalid("args", reason);
}
export default defineFacet((host) => {
	thingServer(host, Book, {
		values: [content],
		// An old editor cannot round-trip rich fields. Refuse stale clients rather than erase data.
		accepts: {
			1: {
				state: {
					book: ({ revision, entries }) => ({
						revision,
						entries: entries.map(({ term, definition, aliases, feedback, rev }) => ({
							term,
							definition,
							aliases,
							feedback,
							rev,
						})),
					}),
				},
				methods: { add: { args: (old) => old }, edit: "refuse" },
			},
		},
		making: async ({ thing, input }, ctx) => {
			if (input.first)
				await content.start(
					thing,
					change(initial, input.replace ? { ...input.first, rev: input.replace } : input.first, fail),
					ctx,
				);
			else if (input.omit) await content.start(thing, change(initial, { rev: input.omit }, fail), ctx);
			else if (input.feedback) await content.start(thing, change(initial, input.feedback, fail), ctx);
		},
		implement: ({ self, thing }) => {
			const data = content.at(self, thing);
			return {
				book: () => data.value,
				add: (args, ctx) => data.update((s) => change(s, args, fail), ctx),
				edit: (args, ctx) => data.update((s) => change(s, args, fail), ctx),
				remove: (args, ctx) => data.update((s) => change(s, args, fail), ctx),
				suggest: (args, ctx) => data.update((s) => change(s, args, fail), ctx),
			};
		},
	});
});
