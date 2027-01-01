import assert from "node:assert/strict";
import { Me, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { withRoam } from "pi-roam-connect";

const [profile, id, source, dest, other] = process.argv.slice(2);
await withRoam({ profile }, async (ctx) => {
	const me = (await ctx.get(Me, {})).me.value;
	assert.equal(me.kind, "person");
	assert.equal(me.name, "Reporter");
	assert.equal(me.owner, false);
	const doc = (thing: string) =>
		ctx.get(
			DocumentKind.contract,
			{ workspace: id as WorkspaceId, thing: thing as DocumentId },
			{ readyTimeout: 2000 },
		);
	const reader = await doc(source);
	assert.ok(withTicks(reader, "read"));
	assert.equal(withTicks(reader, "write"), undefined);
	const writer = withTicks(await doc(dest), "write");
	assert.ok(writer);
	await writer.writeText({ markdown: "Complete" }, ctx);
	await assert.rejects(doc(other));
});
console.log("PASS");
