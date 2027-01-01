// Pi Roam 1.12 server contracts, not a plugin upgrade or inference test. Move a faux provider
// out of scope and back so the old Thing can return unchanged. No Antigravity instance runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	AgentKind,
	FIRST_DEFAULTS,
	ROOT_MAIN,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	Place,
	refused,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";

type ServerContext = Ctx<PiRoamPrincipal>;

async function agentId(ctx: ServerContext, workspace: WorkspaceId) {
	const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
	const { rows } = (await things.list.watch(ctx)).value;
	assert.equal(rows.length, 1);
	return rows[0]!.thing;
}

it("session defaults, main and archived subagents retain the provider ID, not just the model name", async () => {
	const server = await testServer({ plugins: [TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
	try {
		const { host } = server;
		const principal = await owner(server, context);
		const by = { kind: "person", person: principal.person } as const;
		const asOwner = <T>(run: (ctx: ServerContext) => Promise<T>) => host.root(run, context, { principal });
		const pi = await host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const place = (name: string) =>
			host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				return (await makeWorkspace(things, Place, { workspace: pi, name, input: {}, by }, ctx)).workspace;
			}, context);
		const project = await place("Project");
		const parked = await place("Outside session scope");
		const provider = () => testModelProvider(server, { workspace: project, by: principal }, context);
		const old: ModelChoice = { provider: await provider(), model: ids.model("faux-1"), thinking: "off" };
		const defaults = await host.root(async (ctx) => {
			const input = { defaults: { ...FIRST_DEFAULTS, model: old } };
			return makeThing(
				await ctx.get(Things, {}),
				SessionDefaultsKind,
				{ workspace: project, name: "Defaults", input, by },
				ctx,
			);
		}, context);
		const setDefault = (model: ModelChoice) =>
			asOwner(async (ctx) => {
				const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: project, thing: defaults.thing });
				await ref.setFields!({ model }, ctx);
			});
		const start = () =>
			host.root(async (ctx) => {
				const options = { workspace: project, name: "From defaults", input: {}, by };
				return makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, options, ctx);
			}, context);
		const { workspace } = await start();
		const thing = await asOwner((ctx) => agentId(ctx, workspace));
		const child = ids.conversation("2");
		// Register choices through the session's worker principal; no Durable turn or worker process.
		await host.root(
			async (ctx) => {
				const agent = await ctx.get(AgentKind.contract, { workspace, thing });
				assert.deepEqual(agent.model.value, old);
				await agent.setModel!({ conversation: ROOT_MAIN, model: old }, ctx);
				await agent.addAgent!({ conversation: child, name: "Reviewer" }, ctx);
				await agent.archiveAgent!({ conversation: child, archived: true }, ctx);
			},
			context,
			{ principal: { kind: "worker", session: sessionOf(workspace) } },
		);
		const archive = (archived: boolean) =>
			asOwner(async (ctx) => {
				const parent = await ctx.get(Workspace, { workspace: project });
				assert.deepEqual(await parent.archiveWorkspace!({ workspace, archived }, ctx), { archived });
			});
		const move = (model: ModelChoice, from: WorkspaceId, to: WorkspaceId) =>
			asOwner(async (ctx) => {
				const target = await ctx.get(Workspace, { workspace: to });
				await target.moveThing!({ thing: model.provider, from }, ctx);
			});
		await archive(true);
		// Even the owner's normal hold cannot inspect archived choices in place.
		await refused(asOwner((ctx) => ctx.get(AgentKind.contract, { workspace, thing })));
		await move(old, project, parked);
		const next = { ...old, provider: await provider() };
		assert.notEqual(old.provider, next.provider);
		assert.deepEqual(await host.root(async (ctx) => (await nearestDefaults(project, ctx)).model, context), old);
		await refused(start(), "forbidden", "modelNotOfferedHere");
		await setDefault(next);
		await start();
		await archive(false);
		await asOwner(async (ctx) => {
			const agent = await ctx.get(AgentKind.contract, { workspace, thing });
			assert.deepEqual(agent.model.value, old);
			const archived = (await agent.archivedSubagents.watch(ctx)).value;
			assert.deepEqual(
				archived.rows.map((row) => row.conversation),
				[child],
			);
			const settings = (await agent.settings.watch(ctx)).value;
			assert.deepEqual(
				settings.rows.map(({ conversation, model }) => ({ conversation, model })),
				[
					{ conversation: ROOT_MAIN, model: old },
					{ conversation: child, model: old },
				],
			);
			await refused(agent.setModel!({ conversation: ROOT_MAIN, model: old }, ctx), "forbidden", "modelNotOffered");
			await agent.setModel!({ conversation: ROOT_MAIN, model: next }, ctx);
			await agent.archiveAgent!({ conversation: child, archived: false }, ctx);
			await refused(agent.setModel!({ conversation: child, model: old }, ctx), "forbidden", "modelNotOffered");
		});
		// Returning the old provider restores eligibility, not a prior choice overwritten by hand.
		await move(next, project, parked);
		await move(old, parked, project);
		await setDefault(old);
		await start();
		await asOwner(async (ctx) => {
			const agent = await ctx.get(AgentKind.contract, { workspace, thing });
			const settings = (await agent.settings.watch(ctx)).value;
			assert.deepEqual(
				settings.rows.map(({ conversation, model }) => ({ conversation, model })),
				[
					{ conversation: ROOT_MAIN, model: next },
					{ conversation: child, model: old },
				],
			);
			await agent.setModel!({ conversation: ROOT_MAIN, model: old }, ctx);
			await agent.setModel!({ conversation: child, model: old }, ctx);
		});
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
