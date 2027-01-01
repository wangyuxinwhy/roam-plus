import {
	admin,
	agentTool,
	arr,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	Role,
	Server,
	type Static,
	str,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { piRoamConnectPlugin as p } from "./plugin.ts";
export { p };
export const CONNECT_SWITCHES = ["profiles", "request", "extend", "status"] as const;
export const CONNECT_TITLE = "Roam Connect tools";
export const ConnectToolsKind = p.thing("tools", toolSwitches(CONNECT_SWITCHES, CONNECT_TITLE));
export const connectTool = (name: (typeof CONNECT_SWITCHES)[number]) => agentTool(ConnectToolsKind.name, name);

export const Name = str({ min: 1, max: 64 });
export const Permissions = arr(obj({ thing: ThingId, role: oneOf("viewer", "participant") }), { min: 1, max: 8 });
export const Input = obj({ name: Name, permissions: Permissions });
export type Input = Static<typeof Input>;
export function validate(input: Input) {
	if (!/^[\p{L}\p{N}][\p{L}\p{N} ._()-]*$/u.test(input.name) || input.name !== input.name.trim())
		throw Error("Use a short, plain identity name");
	if (
		input.permissions.some((x) => !x.thing || x.thing.length > 36 || x.thing.includes(",")) ||
		input.permissions.length < 1 ||
		input.permissions.length > 8 ||
		new Set(input.permissions.map((x) => x.thing)).size !== input.permissions.length
	)
		throw Error("Choose 1–8 distinct things");
}
export const AccessRequest = p.request("access", {
	version: 1,
	input: Input,
	answer: obj({}),
	title: "Roam Connect",
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	describe: (i) => `New Person · ${i.name}`,
	waiting: "Waiting for the Pi owner",
	toAgent: (outcome) =>
		outcome.kind === "resolved"
			? `Request resolved. Use ${connectTool("status")} with the same request ID. Only ready confirms delivery; do not resubmit.`
			: undefined,
});
export const Key = obj({ request: str<RequestId>({ min: 1, max: 128 }) });
export const Status = obj({
	status: oneOf("open", "declined", "expired", "closed", "unavailable", "provisioning", "ready"),
	profile: str(),
});
export const Access = p.remote("provision", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: {
		recipient: method(obj({}), PersonId),
		approve: method(Key, str()),
		status: method(Key, Status),
	},
});

// Origin is the original *creation* request, never an arbitrary Person ID or a pathname.
export const Origin = str<RequestId>({ min: 1, max: 128 });
export const Targets = obj({ things: opt(arr(ThingId, { max: 8 })), after: opt(str({ max: 1024 })) });
export const Profile = obj({
	origin: Origin,
	profile: str(),
	person: PersonId,
	name: str(),
	roles: arr(obj({ thing: ThingId, role: Role })),
});
export type Profile = Static<typeof Profile>;
export const Profiles = { profiles: arr(Profile), next: opt(str()) };
export const Extra = { origin: Origin, thing: ThingId, role: oneOf("viewer", "participant") };
export const Upgrade = obj({
	...Extra,
	person: PersonId,
	name: str({ min: 1, max: 200 }),
	previous: oneOf("none", "viewer"),
});
export type Upgrade = Static<typeof Upgrade>;
export const Discovery = p.remote("discovery", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: {
		list: method(Targets, obj(Profiles)),
		lookup: method(obj(Extra), Upgrade),
	},
});
export const UpgradeRequest = p.request("extend", {
	version: 1,
	input: Upgrade,
	answer: obj({}),
	title: "Roam Connect",
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	describe: (i) => `Additional access · ${i.name}`,
	waiting: "Waiting for the Pi owner",
	toAgent: (outcome) =>
		outcome.kind === "resolved"
			? `Decision recorded. Use ${connectTool("status")} with this extension request ID, not the original one. Do not resubmit.`
			: undefined,
});
