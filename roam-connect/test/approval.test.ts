import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	AllPeople,
	BACKGROUND_CONTEXT as ctx,
	Group,
	Request,
	RequestInbox,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Access, AccessRequest, Discovery, UpgradeRequest } from "../plugins/pi-roam-connect/contract.ts";

const root = process.env.CONNECT_TEST_SOURCE ?? fileURLToPath(new URL("../plugins/pi-roam-connect/", import.meta.url));
it("real agent request → owner decision → independent node with two native grants", async () => {
	const pi = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const me = await owner(pi, ctx),
			client = await pi.client(me, ctx);
		const h = await testHarness(pi, { plugins: [root, builtInPlugin("docs")] }, ctx);
		try {
			const workspace = h.workspace;
			const make = async (name: string) =>
				pi.host.root(
					async (c) =>
						(
							await makeThing(
								await c.get(Things, {}),
								DocumentKind,
								{
									workspace,
									name,
									by: { kind: "person", person: me.person },
									input: { markdown: name },
								},
								c,
							)
						).thing,
					ctx,
				);
			const source = await make("Source"),
				dest = await make("Report"),
				other = await make("Private");
			const ask = async (code: string) => {
				h.respond([
					fauxAssistantMessage([fauxToolCall("codemode", { code })], {
						stopReason: "toolUse",
					}),
					fauxAssistantMessage([fauxText("done")]),
				]);
				assert.equal((await h.ask("Run a test.", ctx)).status, "done");
				return h.results().at(-1)?.text ?? "";
			};
			const request = async (name: string) => {
				const args = {
					name,
					why: "Prepare test reports",
					permissions: [
						{ thing: source, role: "viewer" },
						{ thing: dest, role: "participant" },
					],
				};
				const receipt = await ask(
					`return await tools.edic__roam__connect__tools__request(${JSON.stringify(args)})`,
				);
				assert.match(receipt, /open/);
				assert.ok(receipt.includes(workspace) && receipt.includes("conversation"));
				assert.doesNotMatch(receipt, /token/i);
				const inbox = await client.get(RequestInbox, {}, ctx);
				const item = (await inbox.page({ closed: false, limit: 10 }, ctx)).rows.find(
					(r) => r.type === AccessRequest.name,
				);
				assert.ok(item);
				return { request: item.request };
			};
			const guide = await ask(
				`return (await tools.pi__docs__tools__read({doc:"edic.roam.connect:bootstrap"})).text.slice(0,60)`,
			);
			assert.match(guide, /Build a Pi Roam program/);
			assert.ok([...h.sections().values()].some((section) => section.includes("edic.roam.connect:bootstrap")));
			const access = await client.get(Access, {}, ctx);
			const key = await request("Reporter");
			const outsider = await person(pi, { name: "Not owner", in: [workspace], role: "admin" }, ctx);
			const guest = await pi.client(outsider, ctx);
			await assert.rejects((await guest.get(Access, {}, ctx)).approve(key, ctx));
			const [profile] = await Promise.all([access.approve(key, ctx), assert.rejects(access.approve(key, ctx))]);
			assert.match(profile, /^rc-[0-9a-f]{32}$/);
			await assert.rejects(access.approve(key, ctx));
			const target = join(pi.home, ".pi-roam-connect", `${profile}.json`);
			assert.equal((await stat(target)).mode & 0o777, 0o600);
			const { stdout } = await promisify(execFile)(
				process.execPath,
				["test/use-profile.ts", profile, workspace, source, dest, other],
				{ env: { HOME: pi.home }, timeout: 18000 },
			);
			assert.equal(stdout.trim(), "PASS");
			const doc = withTicks(await client.get(DocumentKind.contract, { thing: dest, workspace }, ctx), "read");
			assert.ok(doc);
			assert.equal((await doc.readText({}, ctx)).markdown, "Complete");
			const status = await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(key)})`);
			assert.ok(status.includes(profile));
			assert.doesNotMatch(status, /token/i);
			// Compare privately against this fixture's secret. Never put it into assertion diagnostics.
			const secret = JSON.parse(await readFile(target, "utf8")).token;
			assert.ok(typeof secret === "string" && secret.length > 0);
			assert.ok(!JSON.stringify(h.results()).includes(secret));
			const people = await client.get(AllPeople, {}, ctx);
			const roster = async () => {
				const list = await people.list.watch(ctx);
				await list.stop();
				return list.value.rows;
			};
			const matches = (await roster()).filter((r) => r.name === "Reporter");
			assert.equal(matches.length, 1);
			assert.equal(matches[0].roleCount, 2);
			const discover = () =>
				ask(
					`return await tools.edic__roam__connect__tools__profiles({things:${JSON.stringify([source, dest, other])}})`,
				);
			const listing = await discover();
			assert.ok(listing.includes(profile) && listing.includes(key.request), listing);
			for (const role of ["viewer", "participant", "none"]) assert.ok(listing.includes(role), listing);
			await assert.rejects((await client.get(Discovery, {}, ctx)).list({}, ctx));
			// A second session with Work on the same device cannot discover or claim this Person.
			const neighbor = await testHarness(pi, { plugins: [root] }, ctx);
			try {
				const remote = await neighbor.host.get(Discovery, {}, ctx);
				assert.deepEqual((await remote.list({}, ctx)).profiles, []);
				const local = await pi.host.root(
					async (c) =>
						(
							await makeThing(
								await c.get(Things, {}),
								DocumentKind,
								{
									workspace: neighbor.workspace,
									name: "Neighbor",
									by: { kind: "person", person: me.person },
									input: { markdown: "" },
								},
								c,
							)
						).thing,
					ctx,
				);
				await assert.rejects(remote.lookup({ origin: key.request, thing: local, role: "viewer" }, ctx));
				await assert.rejects((await neighbor.host.get(Access, {}, ctx)).status(key, ctx));
			} finally {
				await neighbor.close(ctx);
			}
			const dir = join(pi.home, ".pi-roam-connect");
			await chmod(dir, 0o755);
			assert.match(
				await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(key)})`),
				/unavailable/,
			);
			assert.ok(!(await discover()).includes(profile));
			await chmod(dir, 0o700);
			const extend = async (thing: string, role: string) => {
				const action = { origin: key.request, thing, role, why: "Share the extra document" };
				const result = await ask(
					`return await tools.edic__roam__connect__tools__extend(${JSON.stringify(action)})`,
				);
				assert.match(result, /open/);
				const inbox = await client.get(RequestInbox, {}, ctx);
				const row = (await inbox.page({ closed: false, limit: 10 }, ctx)).rows.find(
					(r) => r.type === UpgradeRequest.name && result.includes(r.request),
				);
				assert.ok(row);
				return { request: row.request };
			};
			// An inherited role can be absent from the Person rows. Do not create an unapprovable card.
			const share = withTicks(await client.get(Workspace, { workspace }, ctx), "share");
			assert.ok(share);
			const group = await share.makeGroup({ name: "Readers" }, ctx);
			const team = withTicks(await client.get(Group, { group }, ctx), "change");
			assert.ok(team);
			await team.addMember({ person: matches[0].person }, ctx);
			const groupGrant = { party: { kind: "group" as const, group }, thing: other };
			await share.setRole({ ...groupGrant, role: "viewer" }, ctx);
			const action = { origin: key.request, thing: other, role: "viewer", why: "Already inherited" };
			assert.match(
				await ask(`return await tools.edic__roam__connect__tools__extend(${JSON.stringify(action)})`),
				/inherited access in Share/,
			);
			const inbox = await client.get(RequestInbox, {}, ctx);
			assert.ok(
				!(await inbox.page({ closed: false, limit: 10 }, ctx)).rows.some((r) => r.type === UpgradeRequest.name),
			);
			// An upgrade above inherited Viewer is possible, but not if the group changes before approval.
			const pending = await extend(other, "participant");
			await share.setRole({ ...groupGrant, role: "editor" }, ctx);
			await assert.rejects(access.approve(pending, ctx), /inherited access in Share/);
			await share.unsetRole(groupGrant, ctx);
			const extra = await extend(other, "viewer");
			const stale = await extend(other, "viewer");
			await assert.rejects((await guest.get(Access, {}, ctx)).approve(extra, ctx));
			const attempts = await Promise.allSettled([access.approve(extra, ctx), access.approve(stale, ctx)]);
			assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
			const [granted, outdated] = attempts[0].status === "fulfilled" ? [extra, stale] : [stale, extra];
			await assert.rejects(access.approve(outdated, ctx));
			assert.ok(
				(await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(granted)})`)).includes(
					profile,
				),
			);
			const upgrade = await extend(other, "participant");
			assert.equal(await access.approve(upgrade, ctx), profile);
			assert.equal((await roster()).find((r) => r.name === "Reporter")?.roleCount, 3);
			assert.ok(JSON.parse(await readFile(target, "utf8")).token === secret);
			assert.ok(!JSON.stringify(h.results()).includes(secret));
			const genericExtra = await extend(source, "participant");
			const native = withTicks(await client.get(Request, genericExtra, ctx), "respond");
			assert.ok(native);
			await native.answer({ answer: {} }, ctx);
			assert.match(
				await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(genericExtra)})`),
				/unavailable/,
			);
			const declinedExtra = await extend(source, "participant");
			const declineExtra = withTicks(await client.get(Request, declinedExtra, ctx), "respond");
			assert.ok(declineExtra);
			await declineExtra.decline({}, ctx);
			await assert.rejects(access.approve(declinedExtra, ctx));
			assert.equal((await access.status(declinedExtra, ctx)).status, "declined");
			const revokedBeforeGrant = await extend(source, "participant");
			await people.removePerson({ person: matches[0].person }, ctx);
			assert.equal((await access.status(key, ctx)).status, "unavailable");
			assert.equal((await access.status(upgrade, ctx)).status, "unavailable");
			await assert.rejects(access.approve(revokedBeforeGrant, ctx));
			assert.ok(!(await discover()).includes(profile));
			const revoked = await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(key)})`);
			assert.match(revoked, /unavailable/);
			// A file already exists: publishing must not overwrite it or leave a live Person/SignIn.
			const fail = await request("Failed grant");
			const hash = createHash("sha256").update(fail.request).digest("hex").slice(0, 32);
			await writeFile(join(pi.home, ".pi-roam-connect", `rc-${hash}.json`), "occupied", { mode: 0o600, flag: "wx" });
			await assert.rejects(access.approve(fail, ctx), /Provisioning failed/);
			assert.ok(!(await roster()).some((r) => r.name === "Failed grant"));
			assert.match(
				await ask(`return await tools.edic__roam__connect__tools__status(${JSON.stringify(fail)})`),
				/unavailable/,
			);
			const bypass = await request("Generic answer");
			const generic = withTicks(await client.get(Request, bypass, ctx), "respond");
			assert.ok(generic);
			await generic.answer({ answer: {} }, ctx);
			await assert.rejects(access.approve(bypass, ctx));
			assert.ok(!(await roster()).some((r) => r.name === "Generic answer"));
			const decline = await request("Decline me");
			const ref = withTicks(await client.get(Request, decline, ctx), "respond");
			assert.ok(ref);
			await ref.decline({}, ctx);
			await assert.rejects(access.approve(decline, ctx));
		} finally {
			await h.close(ctx);
		}
	} finally {
		await pi.close(ctx);
	}
});
