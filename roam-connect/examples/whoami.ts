import { Me } from "@earendil-works/pi-roam/v1";
import { withRoam } from "pi-roam-connect";

await withRoam(async (ctx) => {
	const me = await ctx.get(Me, {});
	console.log(me.me.value);
});
