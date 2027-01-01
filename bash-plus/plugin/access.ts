import {
  awaitWithContext, type Context, type PiRoamPrincipal, type StoreSelf, ThingKindsView, withAbortSignal, withTicks,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { type CodingToolsId, CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import type { Agent, ConversationId, ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import {
  type HeldThing, HeldThings, interfaceSlot, SessionHarness, SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { bashYield } from "./plugin.ts";

type Origin = Readonly<Location & { owner: ConversationId; coding: CodingToolsId }>;
export type Access = Origin & { readonly maxBytes: number; readonly maxLines: number };

// Live references only during notification; never store them with a job.
type Checked = Access & { readonly stillAllowed?: () => boolean };

// 输出限额可以变化；同一 job 每次读取都用最新的限额。
export function sameAccess(a: Origin, b: Origin): boolean {
  return a.owner === b.owner && a.machine === b.machine && a.folder === b.folder && a.coding === b.coding;
}

// 既要能直接调用，也必须由预期的扩展提供；同名替代工具不算授权。
function offeredBy(agent: Agent, name: string, source: string): boolean {
  return agent.tools.some(t => t.name === name) &&
    agent.extensions.findLast(e => e.tools?.some(t => t.name === name))?.name === source;
}

export function gate(self: StoreSelf<PiRoamPrincipal>) {
  const harness = self.registry(SessionHarness);
  const settings = self.registry(SessionSettings);
  const held = self.registry(HeldThings);
  const kinds = self.get(ThingKindsView, {});

  async function verify(
    owner: ConversationId,
    env: ExecutionEnv | undefined,
    ctx: Context,
    previous: Access | undefined,
    notify: boolean,
  ): Promise<Checked | undefined> {
    const open = harness.value;
    const session = settings.value;
    const holding = held.value;
    if (!open || open.closing || !session?.known || session.ended || !holding) return;

    const key = conversationKey(owner);
    if (!notify && !env) return;
    if (notify && (!previous || session.main !== key)) return;
    const own = session.conversations.get(key);
    if (own?.archived || (own?.tools && (!own.tools.includes("bash") || !own.tools.includes("bash_job")))) return;

    // 位置由 harness 解析（包括继承）。同一路径不代表同一机器，先比对原 job 再打开环境。
    const at = await open.location(key, ctx);
    if (!at || (env && at.folder !== env.cwd)) return;
    const nearest = holding.things.get(CodingToolsKind.name)?.at(-1) as HeldThing<typeof CodingToolsKind> | undefined;
    if (!nearest) return;
    const origin = { ...at, owner, coding: nearest.thing };
    if (previous && !sameAccess(previous, origin)) return;
    if ((await open.env(at, ctx))?.cwd !== at.folder) return;
    ctx.abortSignal?.throwIfAborted();
    if ((await open.objects?.given(CodingToolsKind, nearest.thing, ctx)) !== "last") return;

    // 环境解析可能等待重连；随后重新解析 Conversation 的工具，而非沿用调用开始时的快照。
    const conversation = await open.durable.conversation(owner, ctx);
    if (!conversation) return;
    const agent = await conversation.agent(ctx);
    if (!offeredBy(agent, "bash", CodingToolsKind.name) || !offeredBy(agent, "bash_job", bashYield.id("yield"))) return;

    // 通知在事务内准入前再读一次本地授权，不在提交过程中发起异步会话查询。
    const current = () => {
      // 只接受同一轮读取；通知还要确认在线的 Agent 与 SessionSettings 对主会话的判断一致。
      if (harness.value !== open || open.closing || settings.value !== session || held.value !== holding) return;
      if (notify && (holding.here.state.value.kind !== "live" || holding.agent.state.value.kind !== "live" ||
        holding.agent.main.value !== key)) return;

      // 接口槽使用注册者的插件路径（如 environments），而不是清单名 pi.environments。
      if (kinds.state.value.kind !== "live") return;
      const plugin = kinds.interfaces.value[Machine.name]?.plugin;
      if (!plugin) return;
      const machines = interfaceSlot(Machine.name, plugin);
      const machine = holding.things.get(machines)?.find(m => m.thing === at.machine);
      if (!machine || machine.ref.state.value.kind !== "live") return;
      if (!(machine.ref.granted as ReadonlySet<string>).has("work")) return;
      if (nearest.ref.state.value.kind !== "live") return;
      const use = withTicks(nearest.ref, "use");
      return use && !use.disabled.value.includes("bash") ? use : undefined;
    };
    const use = current();
    if (!use) return;
    const access = { ...origin, maxBytes: use.maxBytes.value, maxLines: use.maxLines.value };
    return notify ? { ...access, stillAllowed: () => !!current() } : access;
  }

  return async (
    owner: ConversationId,
    env: ExecutionEnv | undefined,
    ctx: Context,
    previous?: Access,
    notify = false,
  ): Promise<Checked | undefined> => {
    ctx.abortSignal?.throwIfAborted();
    // 通知是尽力而为；即使环境提供方没有响应取消，也不无限阻塞投递。
    const bound = notify ? withAbortSignal(AbortSignal.timeout(3000), ctx) : ctx;
    try {
      return await awaitWithContext(verify(owner, env, bound, previous, notify), bound);
    } catch {
      return undefined;
    } finally {
      ctx.abortSignal?.throwIfAborted();
    }
  };
}
