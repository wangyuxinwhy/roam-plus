// PI_ROAM_CONNECT_PROFILE=rc-… node examples/document-watch.ts DOCUMENT_ID
import { Me, ThingPlace, withTicks } from "@earendil-works/pi-roam/v1";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { withRoam } from "pi-roam-connect";

import { diff } from "./document-diff.ts";

const thing = process.argv[2] as DocumentId;
if (!thing) throw Error("Pass a document ID");
const stop = new AbortController();
process.once("SIGINT", () => stop.abort());
process.once("SIGTERM", () => stop.abort());
await withRoam({ signal: stop.signal }, async (ctx) => {
	const me = (await ctx.get(Me, {})).me.value;
	if (me.kind !== "person" || me.owner) throw Error("Expected a non-owner Person");
	const place = await ctx.get(ThingPlace, { thing });
	const ref = await ctx.get(DocumentKind.contract, {
		thing,
		workspace: place.workspace.value,
	});
	const doc = withTicks(ref, "read");
	if (!doc || withTicks(ref, "write")) throw Error("Expected read-only document access");
	// Acquire the log before reading the baseline. start does not deliver an initial frame.
	const watch = await doc.text.watch(ctx);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let failed = false;
	const fail = () => {
		if (stop.signal.aborted) return;
		failed = true;
		stop.abort(new Error("Document no longer readable"));
	};
	let generation = 0,
		count = 0;
	try {
		let previous = (await doc.readText({}, ctx)).markdown;
		async function compare(ticket: number) {
			const { markdown } = await doc!.readText({}, ctx);
			if (ticket !== generation || markdown === previous) return;
			console.log(`[${new Date().toISOString()}] Change #${++count} · document data\n${diff(previous, markdown)}`);
			previous = markdown;
		}
		watch.start(async (event) => {
			if (event.kind === "failed") {
				fail();
				return;
			}
			// Presence also changes the log. Compare the actual Markdown after the burst.
			clearTimeout(timer);
			const ticket = ++generation;
			timer = setTimeout(() => {
				void compare(ticket).catch(fail);
			}, 3000);
		});
		console.log(
			`Watching ${thing} · ${me.name} · read only · 3 s debounce · baseline ${Array.from(previous).length} chars`,
		);
		const end = await watch.closed;
		if (failed || !stop.signal.aborted) throw Error(`Watch ${end.kind} unexpectedly after ${count} changes`);
	} finally {
		generation++;
		clearTimeout(timer);
		await watch.stop();
	}
}).catch((error) => {
	if (!stop.signal.aborted || stop.signal.reason.name !== "AbortError") throw error;
});
