import { BACKGROUND_CONTEXT, type Context, withCancel } from "@earendil-works/pi-roam/v1";
import { type ConversationId, type ExecutionEnv, uuidv7 } from "@earendil-works/pi-roam/v1/worker";
import { Buffer } from "node:buffer";
import type { Access } from "./access.ts";

type Exec = ExecutionEnv["exec"];
export type Job = {
  id: string;
  owner: ConversationId;
  access: Access;
  tail: string;
  truncated: boolean;
  status?: string;
  done: Promise<void>;
  stop: () => void;
};

// 只取消本次等待，不改变被等待的命令。
export async function untilDone<T>(done: Promise<T>, seconds: number, ctx: Context): Promise<T | undefined> {
  const signal = ctx.abortSignal;
  signal?.throwIfAborted();
  const timer = Promise.withResolvers<undefined>();
  const timeout = setTimeout(() => timer.resolve(undefined), seconds * 1000);
  const abort = () => timer.reject(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const result = await Promise.race([done, timer.promise]);
    signal?.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

function append(job: Job, text: string, skipped: boolean) {
  const limit = Math.min(8192, job.access.maxBytes);
  const lines = job.access.maxLines;
  if (skipped || text.length > limit) {
    job.tail = "";
    job.truncated = true;
  }
  if (limit <= 0 || lines <= 0) {
    job.truncated ||= text.length > 0;
    job.tail = "";
    return;
  }
  // 先限制单块分配，再按字节裁剪，跳过左边不完整的 UTF-8 字符。
  const bytes = Buffer.from(job.tail + text.slice(-limit));
  let start = Math.max(0, bytes.length - limit);
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  // 末尾的换行符属于最后一行，不另算一行。
  let end = bytes.length - (bytes.at(-1) === 10 ? 1 : 0);
  for (let n = 1; n <= lines && end > start; n++) {
    end = bytes.lastIndexOf(10, end - 1);
    if (end < start) break;
    if (n === lines) start = end + 1;
  }
  job.truncated ||= start > 0;
  job.tail = bytes.toString("utf8", start);
}

function status(result: Awaited<ReturnType<Exec>>): string {
  if (result.ok) return `exitCode=${result.value.exitCode}`;
  switch (result.error.code) {
    case "timeout": return "timeout (timed out)";
    case "aborted": return "stopped";
    default: return result.error.code;
  }
}

export class Jobs {
  readonly #busy: (n: number) => void;
  readonly #finished: (job: Job) => void;
  readonly #live = new Map<Job, () => void>();
  readonly #history = new Map<string, { job: Job; expiry?: ReturnType<typeof setTimeout> }>();
  #closed = false;

  constructor(busy: (n: number) => void, finished: (job: Job) => void) {
    this.#busy = busy;
    this.#finished = finished;
  }

  start(
    owner: ConversationId,
    access: Access,
    env: ExecutionEnv,
    command: Parameters<Exec>[0],
    options: Parameters<Exec>[1],
    ctx: Context,
  ) {
    if (this.#closed) throw new Error("Bash jobs closed");
    if (this.#live.size >= 16) throw new Error("Too many running bash jobs");
    const timeout = options?.timeout ?? 3600;
    if (!(timeout > 0 && timeout <= 3600)) throw new Error("Invalid bash timeout (maximum 3600 seconds)");
    let signal = ctx.abortSignal;
    signal?.throwIfAborted();
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    const job: Job = {
      id: uuidv7(), owner, access, tail: "", truncated: false, done: Promise.resolve(), stop: cancel,
    };
    const abort = () => cancel();
    signal?.addEventListener("abort", abort, { once: true });
    let forward = options?.onOutput;
    const detach = () => {
      forward = undefined;
      signal?.removeEventListener("abort", abort);
      signal = undefined;
    };

    this.#live.set(job, detach);
    try {
      this.#busy(this.#live.size);
      const result = env.exec(command, {
        ...options, timeout,
        onOutput(text, scope, info) {
          append(job, text, info.skipped !== undefined);
          forward?.(text, scope, info);
        },
      }, context);
      // stop 只发取消信号；直到原生 exec 落定才释放名额和保活计数。
      job.done = result.then(
        value => { job.status = status(value); },
        () => { job.status = context.abortSignal?.aborted ? "stopped" : "failed"; },
      ).finally(() => this.#release(job));
      return { job, result, detach };
    } catch (error) {
      cancel();
      this.#release(job);
      throw error;
    }
  }

  #release(job: Job) {
    this.#live.get(job)?.();
    this.#live.delete(job);
    // 卸载会撤回整个贡献，不能再写已结束对象的 writable。
    if (!this.#closed) {
      // Transfer the busy hold to the reporter before releasing the process slot.
      if (this.#history.has(job.id)) this.#finished(job);
      this.#busy(this.#live.size);
    }
  }

  publish(job: Job): Job | undefined {
    if (this.#closed) throw new Error("Bash jobs closed");
    if (this.#history.has(job.id)) return;
    let evicted: Job | undefined;
    if (this.#history.size >= 48) {
      // 在途最多 16 条，满表时总有已结束的记录可淘汰。
      for (const [id, old] of this.#history) {
        if (!old.job.status) continue;
        clearTimeout(old.expiry);
        this.#history.delete(id);
        evicted = old.job;
        break;
      }
    }
    this.#history.set(job.id, { job });
    // 即使命令在让出和发布之间结束，也只安排一次过期。
    void job.done.then(() => {
      const entry = this.#history.get(job.id);
      if (entry) entry.expiry = setTimeout(() => this.#history.delete(job.id), 300_000).unref();
    });
    return evicted;
  }

  list(owner: ConversationId): Job[] {
    return Array.from(this.#history.values(), entry => entry.job).filter(job => job.owner === owner);
  }

  get(owner: ConversationId, id: string): Job | undefined {
    const job = this.#history.get(id)?.job;
    return job?.owner === owner ? job : undefined;
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const entry of this.#history.values()) clearTimeout(entry.expiry);
    this.#history.clear();
    for (const [job, detach] of this.#live) {
      detach();
      job.stop();
    }
    // 卸载不能无限等待失联的环境；尚未落定的命令仍由原来的回调收尾。
    const drained = Promise.allSettled([...this.#live.keys()].map(job => job.done));
    await untilDone(drained, 2, BACKGROUND_CONTEXT);
  }
}
