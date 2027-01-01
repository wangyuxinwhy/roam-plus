import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { BACKGROUND_CONTEXT as ctx, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { fauxAssistantMessage, InboxDoc, WorkerBusy } from '@earendil-works/pi-roam/v1/worker';

const deadline = () => withAbortSignal(AbortSignal.timeout(7000), ctx);

export async function checkGuards(h, call, folder, switchBash) {
  const { durable } = await h.harness(ctx);
  const root = await durable.root(ctx);
  const busy = await h.host.registry(WorkerBusy, ctx);
  let wakes = 0;
  function unexpected() {
    wakes++;
    return fauxAssistantMessage('unexpected wake');
  }

  // 机密标记只在让出后写进门文件，不出现在模型发出的命令中。
  async function start(key, owner) {
    const command = `until [[ -s guard-${key} ]]; do sleep 0.02; done; cat guard-${key}`;
    const text = await call('bash', { command, wait: 0, timeout: 15 }, false, owner);
    const id = text.match(/running job=([A-Za-z0-9-]+)/)?.[1];
    assert.ok(id, text);
    const limit = deadline();
    await durable.waitForIdle(limit);
    await until(busy, n => n === 1, limit);
    return id;
  }

  async function latest(owner) {
    const { items } = await owner.entries({}, 1, undefined, ctx);
    assert.ok(items.length, `Missing transcript for ${owner.id}`);
    return items[0].id;
  }

  // 进程结束会把保活交给通知队列。等两者都释放，再检查模型、记录和待投递输入。
  async function quietDuring(owners, action) {
    const before = await Promise.all(owners.map(latest));
    h.respond([unexpected, unexpected]);
    await action();
    const limit = deadline();
    await until(busy, n => n === 0, limit);
    await durable.waitForIdle(limit);
    assert.equal(wakes, 0, 'Unexpected automatic model request');
    assert.deepEqual(await Promise.all(owners.map(latest)), before, 'Unexpected transcript entry');
    for (const owner of owners) {
      const inbox = await durable.snapshot(InboxDoc, owner.id, limit);
      assert.equal(inbox?.items.length ?? 0, 0, `Unexpected queued input for ${owner.id}`);
    }
  }

  const id = await start('disabled');
  try {
    await switchBash(root, false);
    await quietDuring([root], () => writeFile(resolve(folder, 'guard-disabled'), 'disabled-secret'));
    const denied = await call('bash_job', { action: 'read', id }, true);
    assert.doesNotMatch(denied, /disabled-secret|guard-disabled|exitCode=|running job=/);
  } finally {
    await quietDuring([root], () => switchBash(root, true));
  }

  // 恢复后暂不主动读主会话的终态，避免用“已读”掩盖重投。同时验证非 main 的自然完成。
  const other = await durable.createConversation({ ownership: { kind: 'ownerless' } }, ctx);
  assert.notEqual(other.id, root.id);
  const mainHead = await latest(root);
  const second = await start('other', other);
  await quietDuring([root, other], () => writeFile(resolve(folder, 'guard-other'), 'other-secret'));
  const own = await call('bash_job', { action: 'read', id: second }, false, other);
  assert.ok(own.includes('other-secret') && own.includes(`exitCode=0 job=${second}`), own);
  assert.equal(await latest(root), mainHead, 'Completion redirected to main or replayed after re-enable');
  const done = await call('bash_job', { action: 'read', id });
  assert.ok(done.includes('disabled-secret') && done.includes(`exitCode=0 job=${id}`), done);
  assert.doesNotMatch(done, /other-secret/);
  console.log('PASS completion while disabled stays private, no replay on restore, non-main completion wakes neither conversation');
}
