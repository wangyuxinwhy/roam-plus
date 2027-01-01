import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { awaitWithContext, BACKGROUND_CONTEXT as ctx, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { conversationKey } from '@earendil-works/pi-roam/v1/harness';
import { fauxAssistantMessage, fauxToolCall, InboxDoc, LiveDoc, WorkerBusy } from '@earendil-works/pi-roam/v1/worker';
import { StopsDoc, stopConversation } from '@earendil-works/pi-roam/v1/worker/sessions';
import { deliver } from '../plugin/delivery.ts';

const deadline = () => withAbortSignal(AbortSignal.timeout(5000), ctx);
const author = { kind: 'plugin', plugin: 'edic.bashyield', name: 'Bash+' };

export async function checkNotifications(h, call, folder) {
  const open = await h.harness(ctx);
  const { durable } = open;
  const root = await durable.root(ctx);
  const busy = await h.host.registry(WorkerBusy, ctx);
  const release = key => writeFile(resolve(folder, `notify-${key}`), 'go');
  async function start(key, code = 0, owner) {
    const command = `until [[ -e notify-${key} ]]; do sleep 0.02; done
      echo private-output; exit ${code} # private-command`;
    const text = await call('bash', { command, wait: 0, timeout: 15 }, false, owner);
    const id = text.match(/running job=([A-Za-z0-9-]+)/)?.[1];
    assert.ok(id, text);
    return id;
  }

  // 用实际投递和模型调用作为证据；WorkerBusy 覆盖合并窗口，不能只等 Durable 空闲。
  const requests = [];
  function record({ messages }) {
    requests.push(messages.findLast(m => m.role === 'user')?.content);
    return fauxAssistantMessage('ack');
  }
  async function drain(expected) {
    const limit = deadline();
    await until(busy, n => n === 0, limit);
    await durable.waitForIdle(limit);
    assert.equal(requests.length, expected, 'unexpected number of automatic requests');
  }
  async function notices(owner) {
    const { items } = await owner.entries({}, 100, undefined, ctx);
    return items.filter(e => e.data?.author?.plugin === author.plugin);
  }
  async function checkNotice(jobs, total) {
    await drain(1);
    const entries = await notices(root);
    assert.equal(entries.length, total);
    const [entry] = entries; // entries 默认按时间倒序。
    assert.equal(entry.conversationId, root.id);
    assert.deepEqual(entry.data.author, author);
    const blocks = requests.pop();
    const input = typeof blocks === 'string' ? blocks : blocks.map(b => b.text).join('\n');
    assert.match(input, /edic\.bashyield/);
    assert.match(input, /Bash\+/);
    assert.equal(input.match(/exitCode=/g)?.length, jobs.length, input);
    for (const [id, code] of jobs) {
      assert.equal(input.split(id).length, 2, input);
      assert.ok(input.split('\n').some(line => line.includes(id) && line.includes(`exitCode=${code}`)), input);
      assert.ok(JSON.stringify(entry.model).includes(id));
    }
    assert.doesNotMatch(input + JSON.stringify(entry), /private-output|private-command|notify-|sleep 0\.02/);
  }

  // 在真正进入 wait 或收到队列项时放行，不按估算的模型/工具耗时 sleep。
  async function observe(token, ready) {
    const limit = deadline();
    const seen = Promise.withResolvers();
    const check = value => { if (ready(value)) seen.resolve(value); };
    const watch = await durable.observeDoc(token, root.id, {
      advance: ({ value }) => check(value), end: () => seen.reject(new Error('document closed')),
    }, limit);
    assert.ok(watch);
    try {
      check(watch.value);
      return await awaitWithContext(seen.promise, limit);
    } finally { watch.detach(); }
  }

  for (const action of ['wait', 'stop']) {
    const id = await start(action);
    const tool = fauxToolCall('bash_job', { action, id, wait: 3 });
    h.respond([fauxAssistantMessage([tool], { stopReason: 'toolUse' }), fauxAssistantMessage('ok'), record]);
    const [run] = await Promise.all([
      h.ask(action, deadline()),
      action === 'wait' && observe(LiveDoc, doc => doc.tools?.some(t =>
        t.callId === tool.id && t.status === 'running')).then(() => release(action)),
    ]);
    assert.equal(run.status, 'done');
    const result = h.results().at(-1);
    assert.equal(result.isError, false);
    assert.ok(result.text.includes(`${action === 'wait' ? 'exitCode=0' : 'stopped'} job=${id}`), result.text);
    await drain(0);
  }
  const stopped = await start('native-stop');
  h.respond([record]);
  await stopConversation(open, conversationKey(root.id), ctx);
  await drain(0);
  assert.match(await call('bash_job', { action: 'read', id: stopped }), /stopped/);
  console.log('PASS no wake after terminal wait, job stop or native Stop');

  // 只有主 Conversation 合并唤醒；读取 running 不等于已取得终态。
  const other = await durable.createConversation({ ownership: { kind: 'ownerless' } }, ctx);
  const hidden = await start('merge', 47, other);
  const a = await start('merge');
  const b = await start('merge', 23);
  assert.notEqual(a, b);
  assert.ok((await call('bash_job', { action: 'read', id: a })).includes(`running job=${a}`));
  await durable.waitForIdle(deadline());
  h.respond([record, record]);
  await release('merge');
  await checkNotice([[a, 0], [b, 23]], 1);
  assert.equal((await notices(other)).length, 0);
  assert.ok(!JSON.stringify(await notices(root)).includes(hidden));
  console.log('PASS one private idle wake for two main jobs after running read, no other job leak');

  // A subset has a different requestId: only the per-job receipt can suppress this duplicate.
  const stops = (await durable.snapshot(StopsDoc, root.id, ctx)).count;
  h.respond([record, record]);
  await deliver(open, root.id, stops, [{id:b, status:'exitCode=23'}], () => true, ctx);
  await deliver(open, root.id, stops - 1, [{id:'stale', status:'exitCode=0'}], () => true, ctx);
  await drain(0);
  assert.equal((await notices(root)).length, 1);
  console.log('PASS duplicate subset and stale Stop generation do not wake again');

  // 保持一次模型请求未返回，直接验证已排队的 mode，而不是把 followUp 也当成 steer。
  const id = await start('busy', 17);
  let queued;
  h.respond([async () => {
    await release('busy');
    const inbox = await observe(InboxDoc, doc => doc.items.length > 0);
    queued = inbox.items[0];
    return fauxAssistantMessage('busy answer');
  }, record, record]);
  const run = await h.ask('busy request', ctx);
  assert.equal(run.status, 'done');
  assert.equal(queued?.mode, 'steer');
  assert.deepEqual(queued.entry.data.author, author);
  await checkNotice([[id, 17]], 2);
  console.log('PASS busy notification queued as steer and received by model');
}
