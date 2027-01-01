import {
	defineFacet,
	described,
	obj,
	oneOf,
	type RequestId,
	SessionId,
	str,
	ThingPlace,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Access,
	AccessRequest,
	CONNECT_SWITCHES,
	CONNECT_TITLE,
	ConnectToolsKind,
	connectTool,
	Discovery,
	Extra,
	Key,
	Name,
	Permissions,
	Profiles,
	Status,
	Targets,
	UpgradeRequest,
	validate,
} from "./contract.ts";

const Receipt = obj({
	request: str<RequestId>(),
	status: oneOf("open", "resolved", "declined", "expired", "closed"),
	session: described(SessionId, "Session that raised this request."),
	conversation: described(str(), "Originating conversation key. An address, not a grant."),
});
export default defineFacet((_, self) => {
	switchedTools(self, ConnectToolsKind, [
		defineTool({
			name: connectTool("profiles"),
			description:
				"Discover active local identities created by this session. Pass up to 8 target thing IDs to check their roles. Follow next with after, even on empty pages. For reuse confirm purpose and verify actual ticks. Returns this call’s session and conversation.",
			parameters: Targets,
			structuredOutputSchema: obj({ ...Profiles, session: SessionId, conversation: str() }),
			execute: async (args, api, context) =>
				answered(
					await chord(async (c) => {
						if (c.principal?.kind !== "worker") throw Error("Only session agents can inspect profiles");
						return {
							...(await (await c.get(Discovery, {})).list(args, c)),
							session: c.principal.session,
							conversation: String(api.conversationId),
						};
					}, context),
				),
		}),
		defineTool({
			name: connectTool("extend"),
			description:
				"Request one additional Thing role for an existing local identity. Use origin from profiles. This affects every process using that Person. Owner approval required; check status afterwards.",
			parameters: obj({ ...Extra, why: str({ min: 1, max: 500 }) }),
			structuredOutputSchema: Receipt,
			execute: async ({ origin, thing, role, why }, api, context) => {
				const { input, owner, session } = await chord(async (c) => {
					if (c.principal?.kind !== "worker") throw Error("Only session agents can request access");
					return {
						input: await (await c.get(Discovery, {})).lookup({ origin, thing, role }, c),
						owner: await (await c.get(Access, {})).recipient({}, c),
						session: c.principal.session,
					};
				}, context);
				const receipt = await raiseAsAgents(UpgradeRequest, { input, why, to: [owner] }, context);
				return answered({ ...receipt, session, conversation: String(api.conversationId) });
			},
		}),
		defineTool({
			name: connectTool("request"),
			description:
				"Ask the Pi owner to create an independent Person on This device. Give 1–8 things in this session and the least required role. No session grant. Never include secrets. Returns a receipt; check status after consent.",
			parameters: obj({
				name: described(Name, "A short, distinct display name for the new Person."),
				permissions: described(
					Permissions,
					"Use exact Thing IDs from pi__things__workspace__things({}); filter results for from === 'here'. Agent Participant includes transcript access, stop and subagent archive.",
				),
				why: described(
					str({ min: 1, max: 500 }),
					"Explain what the program will read or send, to whom and how often.",
				),
			}),
			structuredOutputSchema: Receipt,
			execute: async ({ name, permissions, why }, api, context) => {
				const input = { name, permissions };
				validate(input);
				const { owner, session } = await chord(async (c) => {
					if (c.principal?.kind !== "worker") throw Error("Only session agents can request access");
					for (const { thing } of permissions) {
						const place = await c.get(ThingPlace, { thing });
						if (place.workspace.value !== c.principal.session)
							throw Error("Only things in this session are supported");
					}
					return { owner: await (await c.get(Access, {})).recipient({}, c), session: c.principal.session };
				}, context);
				const receipt = await raiseAsAgents(AccessRequest, { input, why, to: [owner] }, context);
				return answered({ ...receipt, session, conversation: String(api.conversationId) });
			},
		}),
		defineTool({
			name: connectTool("status"),
			description:
				"Check this session’s request. Retry provisioning later. Ready checks the Person, sign-in and profile metadata, not current roles. Use withRoam({profile}, fn) on This device. No credentials are returned.",
			parameters: Key,
			structuredOutputSchema: Status,
			execute: async (args, _, context) =>
				answered(await chord(async (c) => (await c.get(Access, {})).status(args, c), context)),
		}),
	]);
	switchesTools(self, ConnectToolsKind, {
		names: CONNECT_SWITCHES,
		seed: CONNECT_TITLE,
		description: "Watch objects and message agents from Node/TypeScript — read edic.roam.connect:bootstrap.",
		instructions:
			"Use the least access needed. A profile is a reusable identity, not a sandbox. A recorded decision does not guarantee delivery or current access.",
	});
});
