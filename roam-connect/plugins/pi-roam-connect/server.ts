import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	AllPeople,
	BACKGROUND_CONTEXT as base,
	checkValue,
	defineFacet,
	type PersonId,
	Request,
	type RequestId,
	type SessionId,
	SessionRequests,
	type SignInId,
	ThingPlace,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { People, ServerRuntime, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	Access,
	AccessRequest,
	CONNECT_SWITCHES,
	ConnectToolsKind,
	Input,
	p,
	Upgrade,
	UpgradeRequest,
	validate,
} from "./contract.ts";

import { activePerson, denied, Extensions, profileOf, serveDiscovery, upgradeFrom } from "./discovery.ts";
import { privateEntry } from "./privacy.ts";

const ConnectSwitches = p.thingValue(ConnectToolsKind, "switches", switchesValue(CONNECT_SWITCHES));

async function directory(home: string) {
	const dir = join(home, ".pi-roam-connect");
	try {
		await mkdir(dir, { mode: 0o700 });
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
	}
	const st = await lstat(dir);
	if (!privateEntry(st, "directory")) throw Error("A private ~/.pi-roam-connect directory is required");
	return dir;
}
export default defineFacet((host, self) => {
	serveToolSwitches(host, ConnectToolsKind, CONNECT_SWITCHES, ConnectSwitches);
	serveDiscovery(host);
	serveRequestTypes(self, [AccessRequest, UpgradeRequest]);
	const extending = new Set<RequestId>();
	const running = new Set<RequestId>();
	host.serve(Access, (_, principal, self) => {
		const people = self.get(People, {}),
			signIns = self.get(SignIns, {}),
			runtime = self.registry(ServerRuntime);
		const work = (session: SessionId) => runtime.value.host.root((c) => agentsHoldWork(session, c), base);
		const extensions = self.get(Extensions, {});
		return {
			recipient: async (_, ctx) => {
				if (principal.kind !== "worker" || !(await work(principal.session))) throw denied();
				return (await people.owner({}, ctx)).person;
			},
			status: async ({ request }, ctx) => {
				// History remains inspectable by the machine owner even after the Inbox form closes.
				const read = async () => {
					if (principal.kind === "worker" && (await work(principal.session)))
						return (await ctx.get(SessionRequests, { session: principal.session })).read({ request }, ctx);
					if (principal.kind !== "person" || principal.person !== (await people.owner({}, ctx)).person)
						throw denied();
					const item = withTicks(await ctx.get(Request, { request }), "view");
					if (!item) throw denied();
					const view = await item.read({}, ctx);
					return { type: view.type, status: view.outcome?.kind ?? ("open" as const) };
				};
				const row = await read();
				if (row.type !== AccessRequest.name && row.type !== UpgradeRequest.name) throw denied();
				if (row.status !== "resolved") return { status: row.status, profile: "" };
				if (running.has(request)) return { status: "provisioning" as const, profile: "" };
				const origin = row.type === AccessRequest.name ? request : await extensions.origin({ request }, ctx);
				return origin && (await activePerson(ctx, runtime.value.home, origin))
					? { status: "ready" as const, profile: profileOf(origin) }
					: { status: "unavailable" as const, profile: "" };
			},
			approve: async ({ request }, ctx) => {
				if (
					principal.kind !== "person" ||
					principal.person !== (await people.owner({}, ctx)).person ||
					running.has(request)
				)
					throw denied();
				running.add(request);
				try {
					const item = withTicks(await ctx.get(Request, { request }), "view", "respond");
					if (!item) throw denied();
					const view = await item.read({}, ctx);
					if (
						(view.type !== AccessRequest.name && view.type !== UpgradeRequest.name) ||
						view.outcome ||
						!view.canAnswer ||
						!view.conversation ||
						view.conversation.session !== view.workspace
					)
						throw denied();
					const { session } = view.conversation;
					if (!(await work(session))) throw denied();
					const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share");
					if (!share) throw denied();
					const settle = async () => {
						const result = await item.answer({ answer: {} }, ctx);
						if (result?.kind !== "resolved" || !result.answers.some((a) => a.person === principal.person))
							throw denied();
					};
					if (view.type === UpgradeRequest.name) {
						if (checkValue(Upgrade, view.input)) throw denied();
						const { origin, person, name, thing, previous, role } = view.input as Upgrade;
						if (extending.has(origin) || person === principal.person) throw denied();
						extending.add(origin);
						try {
							// Verify session lineage again as the owner. A profile name or a Person supplied by a worker is never authority.
							const source = withTicks(await ctx.get(Request, { request: origin }), "view");
							const original = await source?.read({}, ctx);
							if (
								original?.type !== AccessRequest.name ||
								original.outcome?.kind !== "resolved" ||
								original.workspace !== session ||
								original.conversation?.session !== session
							)
								throw denied();
							const verify = async () => {
								const identity = await activePerson(ctx, runtime.value.home, origin);
								if (identity?.person !== person || identity.name !== name || !(await work(session)))
									throw denied();
								if ((await upgradeFrom(ctx, runtime.value, session, person, thing, role)) !== previous)
									throw denied();
							};
							await verify();
							await settle();
							// Exactly one native role write: never roll back or remove an existing Person on failure.
							await verify();
							await share.setRole({ party: { kind: "person", person }, thing, role }, base);
							await extensions.record({ request, origin }, base);
							return profileOf(origin);
						} finally {
							extending.delete(origin);
						}
					}
					if (checkValue(Input, view.input)) throw denied();
					const input = view.input as Input;
					validate(input);
					const targets = await Promise.all(
						input.permissions.map(async (grant) => ({
							...grant,
							place: await ctx.get(ThingPlace, { thing: grant.thing }),
						})),
					);
					if (targets.some(({ place }) => place.workspace.value !== session)) throw denied();
					const all = await ctx.get(AllPeople, {});
					// Only the profile name is returned to the worker.
					const port = runtime.value.listening()?.port;
					if (!port) throw denied();
					const dir = await directory(runtime.value.home),
						profile = profileOf(request);
					const target = join(dir, `${profile}.json`),
						temp = join(dir, `.${randomUUID()}`);
					// Native settlement arbitrates concurrent approve/decline. A generic answer never invokes provisioning.
					await settle();
					if (!(await work(session))) throw denied();
					let person: PersonId | undefined, signIn: SignInId | undefined;
					try {
						person = await people.createPerson(
							{
								name: input.name,
								madeBy: { kind: "person", person: principal.person },
							},
							base,
						);
						for (const { thing, role, place } of targets) {
							// Recheck the live place after settlement, immediately before each write.
							if (place.workspace.value !== session) throw denied();
							await share.setRole({ party: { kind: "person", person }, thing, role }, base);
						}
						const issued = await signIns.issue(
							{
								person,
								name: input.name,
								provider: "edic.roam.connect",
								subject: profile,
								label: profile,
								kind: "device",
							},
							base,
						);
						signIn = issued.signIn;
						await writeFile(temp, JSON.stringify({ version: 1, port, person, token: issued.token }), {
							flag: "wx",
							mode: 0o600,
							flush: true,
						});
						// Publish only after flushing. A hard link never replaces an existing profile.
						await link(temp, target);
						return profile;
					} catch {
						if (person && signIn)
							await signIns
								.revoke({ person, signIn }, base)
								.catch(() => console.error("Roam Connect: sign-out cleanup failed"));
						if (person)
							await all
								.removePerson({ person }, base)
								.catch(() => console.error("Roam Connect: remove incomplete Person in All people"));
						throw Error("Provisioning failed; check All people and make a new request");
					} finally {
						await unlink(temp).catch(() => {});
					}
				} finally {
					running.delete(request);
				}
			},
		};
	});
});
