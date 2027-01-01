import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as base,
	type Ctx,
	type FacetHost,
	forbidden,
	method,
	nullable,
	obj,
	PartyInherited,
	PersonId,
	type PiRoamPrincipal,
	partyKey,
	type RequestId,
	type SessionId,
	SessionRequests,
	ShareList,
	str,
	type ThingId,
	ThingPlace,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AccessRequest, Discovery, Key, Origin, type Profile, p, type Upgrade } from "./contract.ts";
import { privateEntry } from "./privacy.ts";

type Context = Ctx<PiRoamPrincipal>;
export const denied = () => forbidden("Roam Connect: not eligible for this request");
export function profileOf(request: RequestId) {
	return `rc-${createHash("sha256").update(request).digest("hex").slice(0, 32)}`;
}
// Resolve the trusted provider subject to the actual Person. No filesystem enumeration or token read.
const Active = p.local("active-person", {
	version: 1,
	params: { profile: str() },
	members: { person: nullable(PersonId) },
});
export async function activePerson(ctx: Context, home: string, origin: RequestId) {
	const profile = profileOf(origin);
	const ref = await ctx.get(Active, { profile });
	const person = ref.person.value;
	if (!person) return null;
	const dir = join(home, ".pi-roam-connect");
	try {
		if (
			!privateEntry(await lstat(dir), "directory") ||
			!privateEntry(await lstat(join(dir, `${profile}.json`)), "profile")
		)
			return null;
	} catch {
		return null;
	}
	// Sign-in cleanup runs after Person removal. A surviving login row alone is not delivery.
	const people = await ctx.get(People, {});
	if (person === (await people.owner({}, ctx)).person) return null;
	const info = await people.named({ person }, ctx);
	return info && ref.person.value === person ? { person, name: info.name } : null;
}
async function rolesAt(ctx: Context, session: SessionId, things: readonly ThingId[]) {
	return Promise.all(
		things.map(async (thing) => {
			if (!thing || (await ctx.get(ThingPlace, { thing })).workspace.value !== session) throw denied();
			const ref = await ctx.get(ShareList, { workspace: session, thing });
			const watch = await ref.list.watch(ctx);
			try {
				const rows = watch.value.rows;
				return (person: PersonId) => ({
					thing,
					role:
						rows.find((row) => row.party.kind === "person" && row.party.person === person)?.role ??
						("none" as const),
				});
			} finally {
				await watch.stop();
			}
		}),
	);
}
// Both request creation and approval must agree on which changes Share can safely express.
export async function upgradeFrom(
	ctx: Context,
	runtime: ServerRuntime,
	session: SessionId,
	person: PersonId,
	thing: ThingId,
	role: Upgrade["role"],
) {
	const [at] = await rolesAt(ctx, session, [thing]);
	const current = at(person).role;
	if (current !== "none" && !(current === "viewer" && role === "participant"))
		throw forbidden("Only additional access can be requested");
	// Inherited roles require Share. Check just this eligible target on the server; never return the group data.
	const inherited = await runtime.host.root(async (c) => {
		const ref = await c.get(PartyInherited, {
			workspace: session,
			thing,
			party: partyKey({ kind: "person", person }),
		});
		return ref.inherited.value;
	}, ctx);
	if (inherited && (inherited.role !== "viewer" || role === "viewer"))
		throw forbidden("Check inherited access in Share before changing this role");
	return current;
}
// A native decision alone is not proof of delivery. Only completed additional grants have a receipt.
const Receipts = p.table("extensions", {
	version: 1,
	columns: { request: str<RequestId>(), origin: str<RequestId>() },
	key: ["request"],
});
export const Extensions = p.local("extensions-store", {
	version: 1,
	params: {},
	members: {
		record: method(obj({ request: Origin, origin: Origin })),
		origin: method(Key, nullable(Origin)),
	},
});
export function serveDiscovery(host: FacetHost<PiRoamPrincipal>) {
	host.serve(Extensions, (_, self) => {
		const receipts = self.table(Receipts);
		return {
			record: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(receipts, row);
					return null;
				}, ctx),
			origin: (key, ctx) => self.tx(async (tx) => (await tx.get(receipts, key))?.origin ?? null, ctx),
		};
	});
	host.serve(Active, ({ profile }, self) => {
		const rows = self.liveQuery(
			self.get(SignIns, {}).rows.ofIdentity,
			{ provider: "edic.roam.connect", subject: profile },
			{ first: 2 },
		);
		return {
			person: self.derive([rows], ([{ rows }]) => {
				const principal = rows[0]?.principal;
				return rows.length === 1 && principal?.kind === "person" ? principal.person : null;
			}),
		};
	});
	host.serve(Discovery, (_, principal, self) => {
		const runtime = self.registry(ServerRuntime);
		async function prepare(ctx: Context, things: readonly ThingId[]) {
			if (
				principal.kind !== "worker" ||
				!(await runtime.value.host.root((c) => agentsHoldWork(principal.session, c), base))
			)
				throw denied();
			const requests = await ctx.get(SessionRequests, { session: principal.session });
			const targets = await rolesAt(ctx, principal.session, things);
			async function resolve(row: {
				request: RequestId;
				type: string;
				status: string;
			}): Promise<Profile | undefined> {
				if (row.type !== AccessRequest.name || row.status !== "resolved") return;
				const origin = row.request;
				const identity = await activePerson(ctx, runtime.value.home, origin);
				if (!identity) return;
				return {
					origin,
					...identity,
					profile: profileOf(origin),
					roles: targets.map((at) => at(identity.person)),
				};
			}
			return { session: principal.session, requests, resolve };
		}
		return {
			list: async ({ after, things }, ctx) => {
				const { requests, resolve } = await prepare(ctx, things ?? []);
				const page = await requests.page({ closed: true, limit: 20, ...(after ? { after } : {}) }, ctx);
				const profiles: Profile[] = [];
				for (const row of page.rows) {
					const current = await resolve(row);
					if (current) profiles.push(current);
				}
				return { profiles, ...(page.next ? { next: page.next } : {}) };
			},
			lookup: async ({ origin, thing, role }, ctx) => {
				const { session, requests, resolve } = await prepare(ctx, []);
				const profile = await resolve(await requests.read({ request: origin }, ctx));
				if (!profile) throw denied();
				const { person, name } = profile;
				const previous = await upgradeFrom(ctx, runtime.value, session, person, thing, role);
				return { origin, thing, role, person, name, previous };
			},
		};
	});
}
