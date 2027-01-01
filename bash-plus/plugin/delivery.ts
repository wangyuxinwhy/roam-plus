import type { Context } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, defineDoc, InboxDoc, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";
import { bashYield } from "./plugin.ts";

// requestId handles the same batch. This bounded receipt also covers overlapping
// batches; nothing about the command, output or process is copied into the document.
const Admitted = defineDoc<{ ids: string[] }>({
  kind: bashYield.id("admitted"), version: 1, scope: "conversation",
  history: "latest", fork: "initial", initial: () => ({ ids: [] }), checkpointWhen: () => true,
});

// 只发送固定摘要，不透传执行环境的错误文本。
function summary(status: string): string {
  if (status === "exitCode=0") return "completed · exitCode=0";
  if (/^exitCode=-?\d+$/.test(status)) return `failed · ${status}`;
  if (status === "timeout (timed out)" || status === "timeout") return "failed · timeout";
  if (status === "stopped") return "stopped";
  return "failed";
}

export async function deliver(
  open: OpenHarness,
  owner: ConversationId,
  stops: number,
  items: readonly { id: string; status: string }[],
  eligible: (id: string) => boolean,
  ctx: Context,
): Promise<void> {
  if (!items.length || open.closing) return;
  const conversation = await open.durable.conversation(owner, ctx);
  if (!conversation) return;

  await conversation.commit(async tx => {
    const record = await tx.conversation(owner);
    if (!record || record.owner || (await tx.doc(StopsDoc, owner)).count !== stops) return;
    const live = await tx.doc(LiveDoc, owner);
    const { items: queued } = await tx.doc(InboxDoc, owner);
    // 空闲时提交 input 会同时消费遗留队列；也不把旧任务的消息带过 reset。
    if (live.runFailure || (!live.run && queued.length)) return;
    if (queued.some(item => item.mode === "write" && item.entry.head === "self")) return;
    const admitted = await tx.doc(Admitted, owner);
    if (open.closing || ctx.abortSignal?.aborted) return;

    // 最后一次异步读取后再筛选；相同 ID 集合的重入由 Durable 在 admit 中去重。
    const visible = items.filter(item => !admitted.ids.includes(item.id) && eligible(item.id));
    const jobs = new Map<string, string>();
    for (const { id, status } of visible) {
      if (/^[A-Za-z0-9-]+$/.test(id)) jobs.set(id, `Bash job ${id} ${summary(status)}`);
    }
    if (!jobs.size) return;
    const text = [...jobs.values()].join("\n");
    await conversation.admit(tx, {
      ...inputDraft({ kind: "plugin", plugin: bashYield.name, name: "Bash+" }, text, []),
      requestId: `${bashYield.name}:terminal:${[...jobs.keys()].sort().join(",")}`,
      whenBusy: "steer",
      onAbort: "withdraw",
    });
    admitted.ids = [...admitted.ids, ...jobs.keys()].slice(-48);
  }, ctx);
}
