import { BACKGROUND_CONTEXT, reportError, withCancel } from "@earendil-works/pi-roam/v1";
import { type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type gate, sameAccess } from "./access.ts";
import { deliver } from "./delivery.ts";
import type { Job } from "./jobs.ts";

// One ticket per yielded job. Only terminal tickets keep the worker busy here;
// the running process is already counted by Jobs. No shell command is persisted.
type Ticket = { job: Job; open: OpenHarness; stops: number; waits: number };

export class Notices {
  readonly #check: ReturnType<typeof gate>;
  readonly #busy: (count: number) => void;
  readonly #tickets = new Map<string, Ticket>();
  readonly #life = withCancel(BACKGROUND_CONTEXT);
  #timer?: ReturnType<typeof setTimeout>;
  #sending = false;

  constructor(check: ReturnType<typeof gate>, busy: (count: number) => void) {
    this.#check = check;
    this.#busy = busy;
  }

  watch(job: Job, open: OpenHarness, stops: number) {
    this.#tickets.set(job.id, { job, open, stops, waits: 0 });
  }

  finished(job: Job) {
    if (!this.#tickets.has(job.id)) return;
    if (job.status === "stopped") this.#tickets.delete(job.id);
    this.#schedule();
  }

  // A read of running output does not claim completion. Stop always does, even
  // if the shell exits normally just as cancellation is requested.
  seen(job: Job) {
    if (this.#tickets.delete(job.id)) this.#schedule();
  }

  hold(job: Job) {
    const ticket = this.#tickets.get(job.id);
    if (ticket) ticket.waits++;
    return () => {
      if (!ticket) return;
      ticket.waits--;
      this.#schedule();
    };
  }

  #schedule() {
    if (this.#life.context.abortSignal?.aborted) return;
    const finished = [...this.#tickets.values()].filter(t => t.job.status);
    this.#busy(this.#sending || finished.length ? 1 : 0);
    if (!finished.some(t => !t.waits)) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
      return;
    }
    if (this.#sending || this.#timer) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#flush();
    }, 250);
  }

  async #flush() {
    const ready = [...this.#tickets.values()].filter(t => t.job.status && !t.waits);
    const first = ready[0];
    if (!first) return;
    const { job, open, stops } = first;
    const batch = ready.filter(t => t.open === open && t.stops === stops && sameAccess(t.job.access, job.access));
    this.#sending = true;
    const { context, cancel } = withCancel(this.#life.context);
    const timeout = setTimeout(cancel, 5000);
    try {
      if (open.closing) return;
      await open.ready(context);
      const access = await this.#check(job.owner, undefined, context, job.access, true);
      if (!access?.stillAllowed) return;
      const { stillAllowed } = access;
      const eligible = (id: string) =>
        !context.abortSignal?.aborted && this.#tickets.get(id)?.waits === 0 && stillAllowed();
      await deliver(open, job.owner, stops, batch.map(t => ({ id: t.job.id, status: t.job.status! })), eligible, context);
    } catch (error) {
      if (!open.closing && !context.abortSignal?.aborted) reportError("Bash+ completion", error, context);
    } finally {
      clearTimeout(timeout);
      cancel();
      // Admission can be irrevocable even if we lost its reply. Never resubmit a split batch.
      for (const { job } of batch) this.#tickets.delete(job.id);
      this.#sending = false;
      this.#schedule();
    }
  }

  close() {
    this.#life.cancel();
    clearTimeout(this.#timer);
    this.#tickets.clear();
  }
}
