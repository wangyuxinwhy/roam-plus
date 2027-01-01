import { ThingPlace, withTicks } from "@earendil-works/pi-roam/v1";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { withRoam } from "pi-roam-connect";

const thing = process.argv[2] as DocumentId;
if (!thing) throw Error("Pass a document ID");
await withRoam(async (ctx) => {
	const place = await ctx.get(ThingPlace, { thing });
	const ref = await ctx.get(DocumentKind.contract, {
		thing,
		workspace: place.workspace.value,
	});
	const doc = withTicks(ref, "read");
	if (!doc) throw Error("Read access required");
	console.log((await doc.readText({}, ctx)).markdown);
});
