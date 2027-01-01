import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { BACKGROUND_CONTEXT as ctx, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { WorkerBusy } from '@earendil-works/pi-roam/v1/worker';

export async function checkLifecycle(h, call, assertGone, folder) {
  // Harness 自己也贡献计数，等本轮结束再看；重启后必须从新 host 取 registry。
  async function busy(expected) {
    const limit = withAbortSignal(AbortSignal.timeout(5000), ctx);
    await (await h.harness(limit)).durable.waitForIdle(limit);
    const count = await h.host.registry(WorkerBusy, limit);
    await until(count, n => n === expected, limit);
    assert.equal(count.value, expected);
  }

  await busy(0);
  const pending = await call('bash', {
    command: 'echo $$ >> restart-starts; echo restart-private; exec sleep 30', wait: 0.3,
  });
  const id = pending.match(/running job=([A-Za-z0-9-]+)/)?.[1];
  assert.ok(id, pending);
  await busy(1);
  const starts = () => readFile(resolve(folder, 'restart-starts'), 'utf8');
  const before = await starts();
  assert.match(before, /^\d+\n$/);
  assert.match(await call('bash_job', { action: 'read', id }), /restart-private/);

  const second = await call('bash', { command: 'exec sleep 30', wait: 0 });
  const other = second.match(/running job=([A-Za-z0-9-]+)/)?.[1];
  assert.ok(other && other !== id, second);
  await busy(2);
  assert.match(await call('bash_job', { action: 'stop', id: other, wait: 3 }), /stopped/);
  await busy(1);

  // 重启前进程仍在；正常关闭必须回收，不应由新 Worker 再启动。
  process.kill(Number(before), 0);
  await h.restart(ctx);
  await assertGone('restart-starts');
  const denied = await call('bash_job', { action: 'read', id }, true);
  assert.match(denied, /Unknown bash job/i);
  assert.doesNotMatch(denied, /restart-private/);
  assert.equal(await call('bash_job', { action: 'list' }), 'No bash jobs');
  await busy(0);
  assert.equal(await starts(), before);
  console.log('PASS WorkerBusy 0→1→2→1→0, restart kills old PID, no replay or old jobs');
}
