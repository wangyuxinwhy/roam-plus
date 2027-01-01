import { Buffer } from "node:buffer";
import {
  type Context, contribute, defineFacet, described, num, obj, oneOf, opt, str, untilAborted,
} from "@earendil-works/pi-roam/v1";
import {
  type ExecutionEnv, type Harness, WorkerBusy, WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineTool, HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";
import { type Access, gate, sameAccess } from "./access.ts";
import { type Job, Jobs, untilDone } from "./jobs.ts";
import { Notices } from "./notices.ts";
import { bashYield } from "./plugin.ts";

const LAB_LIMIT = 3600;
const wait = opt(described(num({ min: 0, max: LAB_LIMIT }),
  "Seconds to wait (default 10); returning does not stop the command."));
const parameters = obj({
  command: str(),
  timeout: opt(described(num(), "Kill after this many seconds (lab default and maximum 3600).")),
  wait,
}, { open: true });

function text(value: string) {
  return { output: [{ type: "text" as const, text: value }] };
}

function summary(job: Job) {
  return `${job.status ?? "running"} job=${job.id}`;
}

function show(job: Job, access: Access) {
  // Limits may have tightened since launch. Keep the status visible even with a full tail.
  const status = summary(job);
  const lines = job.tail.split("\n").slice(1 - access.maxLines).join("\n");
  const bytes = Buffer.from(lines);
  let start = Math.max(0, bytes.length + Buffer.byteLength(status) + 1 - access.maxBytes);
  while ((bytes[start] & 0xc0) === 0x80) start++;
  const tail = bytes.toString("utf8", start);
  return {
    ...text(tail ? `${tail}\n${status}` : status),
    ...(job.truncated || tail !== job.tail ? {
      diagnostics: [{ severity: "info" as const, code: "bash_tail", message: "Earlier output omitted." }],
    } : {}),
  };
}

// Roam counts a person's Stop before aborting the conversation. The observer belongs to
// the open harness, NOT to the tool invocation (which ends as we return the job ID).
async function followStops(durable: Harness, job: Job, before: number, ctx: Context) {
  const stop = () => queueMicrotask(job.stop);
  const observe = () => durable.observeDoc(StopsDoc, job.owner, { advance: stop, end: stop }, ctx);
  let subscription = await observe();
  if (!subscription) {
    await durable.commit(async tx => { await tx.doc(StopsDoc, job.owner); }, ctx);
    subscription = await observe();
  }
  if (!subscription) throw new Error("Cannot monitor conversation stops");
  const watch = subscription;
  void job.done.then(() => watch.detach());
  if (watch.value.count !== before) job.stop();
}

export default defineFacet(host => {
  contribute(host, bashYield.id("jobs"), self => {
    const busy = self.writable(0);
    const reporting = self.writable(0);
    self.contribute(WorkerBusy, self.derive([busy, reporting], ([n, sending]) => n + sending));
    const runtime = self.registry(WorkerRuntime);
    const harness = self.registry(SessionHarness);
    const settings = self.registry(SessionSettings);
    const check = gate(self);
    const notices = new Notices(check, n => reporting.set(n));
    const jobs = new Jobs(n => busy.set(n), job => notices.finished(job));
    const close = () => {
      notices.close();
      return jobs.close();
    };
    self.onLive(async ctx => {
      if (runtime.value.ending) return close();
      const release = runtime.value.atEnd(close);
      try { await untilAborted(ctx); }
      finally {
        try { await close(); }
        finally { release(); }
      }
    });

    const manage = defineTool({
      name: "bash_job", direct: true, callers: ["model"], replay: "unsafe",
      description: "List bash jobs in this conversation, or read, wait for, or stop one by id. Returns recent output and status. Do not rerun the command.",
      parameters: obj({ action: oneOf("list", "read", "wait", "stop"), id: opt(str()), wait }),
      async execute({ action, id, wait }, api, ctx) {
        const owner = api.conversationId;
        if (action === "list") {
          const access = await check(owner, api.env, ctx);
          if (!access) throw new Error("Bash jobs unavailable");
          const visible = jobs.list(owner).filter(job => sameAccess(job.access, access));
          for (const job of visible) if (job.status) notices.seen(job);
          return text(visible.map(summary).join("\n") || "No bash jobs");
        }
        if (!id) throw new Error("A bash job id is required");
        const job = jobs.get(owner, id);
        if (!job) throw new Error("Unknown bash job");
        const verify = () => check(owner, api.env, ctx, job.access);
        let access = await verify();
        if (!access) throw new Error("Unknown bash job");
        const release = action === "wait" ? notices.hold(job) : undefined;
        try {
          if (action === "stop") notices.seen(job);
          if (!job.status && action !== "read") {
            if (action === "stop") job.stop();
            await untilDone(job.done, wait ?? 10, ctx);
            access = await verify();
            if (!access) throw new Error("Unknown bash job");
          }
          if (job.status) notices.seen(job);
          return show(job, access);
        } finally {
          release?.();
        }
      },
    });

    self.contribute(HarnessPlugins, [{
      name: bashYield.id("yield"), tools: [manage],
      wraps: [{ kind: "tool", tool: "bash", wrap: base => ({
        ...base, parameters, replay: "unsafe",
        description: base.description + " Direct calls with bash_job available return running job=<id> after wait (default 10s). Do not rerun. The main conversation is notified of unobserved completions; use bash_job for output. Lab limit: 3600s. Code Mode stays synchronous.",
        structuredOutputSchema: { anyOf: [base.structuredOutputSchema, obj({ running: str() })] },
        async execute(args, api, ctx) {
          const env = api.env;
          if (api.caller !== "model" || !env) return base.execute(args, api, ctx);
          const { wait: seconds = 10, command, timeout = LAB_LIMIT } = args as {
            wait?: number; command: string; timeout?: number;
          };
          if (timeout > LAB_LIMIT) throw new Error("Lab timeout maximum is 3600 seconds");
          const owner = api.conversationId;
          const open = harness.value;
          const access = await check(owner, env, ctx);
          // A restricted agent with bash alone must never be handed an unmanageable job.
          if (!access || !open) return base.execute({ command, timeout }, api, ctx);
          const stops = (await api.snapshot(StopsDoc, owner, ctx))?.count ?? 0;
          const yielded = Symbol();
          let pending: { job: Job; access: Access } | undefined;
          // Enter the original tool first. Only its single, authorized exec is intercepted.
          const exec: ExecutionEnv["exec"] = async (cmd, options) => {
            if (runtime.value.ending || open.closing) throw new Error("Worker is closing");
            const { job, result, detach } = jobs.start(owner, access, env, cmd, options, ctx);
            try {
              const early = await untilDone(result, seconds, ctx);
              if (early !== undefined) return early;
              await followStops(open.durable, job, stops, ctx);
              const current = await check(owner, env, ctx, access);
              ctx.abortSignal?.throwIfAborted();
              if (!current) throw new Error("Bash job access changed");
              if (job.status) return result;
              const evicted = jobs.publish(job);
              if (evicted) notices.seen(evicted);
              const session = settings.value;
              if (session?.known && session.main === conversationKey(owner)) notices.watch(job, open, stops);
              pending = { job, access: current };
              throw yielded;
            } finally {
              detach();
              if (!pending && !job.status) job.stop();
            }
          };
          const proxy = new Proxy(env, { get: (target, key) => key === "exec" ? exec : Reflect.get(target, key) });
          try {
            return await base.execute({ command, timeout }, { ...api, env: proxy }, ctx);
          } catch (err) {
            if (err !== yielded || !pending) throw err;
            if (pending.job.status) notices.seen(pending.job);
            return { ...show(pending.job, pending.access), structuredOutput: { running: pending.job.id } };
          }
        },
      }) }],
    }]);
  });
});
