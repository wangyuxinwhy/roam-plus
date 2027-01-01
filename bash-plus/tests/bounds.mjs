import assert from 'node:assert/strict';
import { BACKGROUND_CONTEXT, withCancel } from '@earendil-works/pi-roam/v1';
import { Jobs, untilDone } from '../plugin/jobs.ts';

export async function checkBounds() {
  const owner = 1;
  const access = { owner, maxBytes: 50 * 1024, maxLines: 2000 };
  const started = [], finished = [];
  let busy = 0;
  const jobs = new Jobs(n => { busy = n; }, job => finished.push(job.id));

  // 取消只改 signal，由测试单独决定 exec 何时真正返回。
  function start(publish = true) {
    const caller = withCancel(BACKGROUND_CONTEXT);
    const pending = Promise.withResolvers();
    let signal, emit;
    const env = { exec(_command, options, ctx) {
      signal = ctx.abortSignal;
      emit = (text, skipped) => options.onOutput(text, ctx, { stream: 'stdout', skipped });
      started.push(pending);
      return pending.promise;
    } };
    const { job, detach } = jobs.start(owner, access, env, 'synthetic', {}, caller.context);
    if (publish) {
      jobs.publish(job);
      detach();
    }
    function settle() {
      pending.resolve(signal.aborted ? { ok: false, error: { code: 'aborted' } } : { ok: true, value: { exitCode: 0 } });
      return job.done;
    }
    return { job, signal, emit, cancel: caller.cancel, settle };
  }

  try {
    const live = Array.from({ length: 15 }, () => start());
    const attached = start(false);
    const full = () => {
      const count = started.length;
      assert.equal(busy, 16);
      assert.throws(() => start(), /too many running bash jobs/i);
      assert.equal(started.length, count);
    };
    assert.equal(started.length, 16);
    full();
    attached.cancel();
    assert.equal(attached.signal.aborted, true);
    await Promise.resolve();
    full();
    await attached.settle();
    assert.equal(attached.job.status, 'stopped');
    assert.equal(busy, 15);
    assert.deepEqual(finished, []); // 未发布的命令不通知。

    const [first, second] = live;
    first.cancel();
    assert.equal(first.signal.aborted, false);
    const waiter = withCancel(BACKGROUND_CONTEXT);
    const waiting = untilDone(first.job.done, 1, waiter.context);
    const reason = new Error('cancel this wait');
    waiter.cancel(reason);
    await assert.rejects(waiting, error => error === reason);
    assert.equal(first.signal.aborted, false);
    first.emit('😀'.repeat(2048));
    assert.equal(first.job.truncated, false);
    first.emit('界'); // 字节边界落在第一个四字节字符之中。
    assert.equal(first.job.tail, '😀'.repeat(2047) + '界');
    assert.equal(first.job.truncated, true);
    second.emit('before');
    second.emit('after', { bytes: 99, newlines: 1, endsWithNewline: true });
    assert.equal(second.job.tail, 'after');
    assert.equal(second.job.truncated, true);

    // 最老的 15 条仍在运行。第 49 条必须淘汰第 16 条，而非最老的在途任务。
    const completed = [];
    for (let i = 0; i < 34; i++) {
      const next = start();
      if (i === 0) {
        next.job.stop();
        assert.equal(next.signal.aborted, true);
        full();
      }
      await next.settle();
      completed.push(next.job.id);
      assert.equal(jobs.list(owner).length, Math.min(48, live.length + completed.length));
    }
    assert.deepEqual(finished, completed);
    assert.deepEqual(jobs.list(owner).map(job => job.id), [...live.map(x => x.job.id), ...completed.slice(1)]);
    await Promise.all(live.map(x => x.settle()));
    assert.equal(first.job.status, 'exitCode=0');
    assert.equal(busy, 0);
    console.log('PASS 16 live / 48 history, cancellation boundaries, UTF-8 tail + skipped output');
  } finally {
    for (const pending of started) pending.resolve({ ok: false, error: { code: 'aborted' } });
    await jobs.close();
  }
}
