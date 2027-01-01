// 用真实测试会话和进程内 Worker 验证模型看到的工具结果；仅模型使用脚本替身。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT as ctx, until, withTicks } from '@earendil-works/pi-roam/v1';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { conversationKey } from '@earendil-works/pi-roam/v1/harness';
import { OneThing, Things } from '@earendil-works/pi-roam/v1/server';
import { TEST_MODEL_PROVIDER, builtInPlugin, owner, testHarness, testServer } from '@earendil-works/pi-roam/v1/testing';
import { CodingToolsKind } from '@earendil-works/pi-roam/v1/tools';
import { fauxAssistantMessage, fauxToolCall, LiveDoc } from '@earendil-works/pi-roam/v1/worker';
import { stopConversation } from '@earendil-works/pi-roam/v1/worker/sessions';

// --stock 为无插件对照；--default 真等默认窗口；--long-sync 让 Code Mode 跨过该窗口。
const stock = process.argv.includes('--stock');
const plugins = stock ? [] : [resolve('plugin')];
const folder = await mkdtemp(resolve('tests/run-'));
let server, h;
async function call(tool, args, expectError = false, conversation) {
  const start = performance.now();
  const request = fauxToolCall(tool, args);
  h.respond([
    fauxAssistantMessage([request], { stopReason: 'toolUse' }),
    fauxAssistantMessage('ok'),
  ]);
  const run = conversation
    ? await (await conversation.submit({type:'input', content:tool}, ctx)).wait(ctx)
    : await h.ask(tool, ctx);
  assert.equal(run.status, 'done', JSON.stringify(run));
  // h.results() 只记录 root；另一个 Conversation 必须读它自己的工具结果。
  let result;
  if (conversation) {
    const {messages} = await conversation.context(ctx);
    const item = messages.findLast(m => m.role === 'toolResult' && m.toolCallId === request.id);
    assert.ok(item, `Missing ${tool} result for ${conversation.id}`);
    result = {tool:item.toolName, isError:item.isError, text:item.content.map(p => p.text ?? '').join('')};
  } else {
    result = h.results().at(-1);
  }
  console.log(`${tool} ${args.action ?? ''} ${Math.round(performance.now() - start)}ms`, result?.text.slice(-240));
  assert.equal(result?.tool, tool);
  assert.equal(result.isError, expectError, result.text);
  return result.text;
}

function jobId(text) {
  const id = text.match(/running job=([A-Za-z0-9-]+)(?=\s|$)/)?.[1];
  assert.ok(id, text);
  return id;
}

async function assertGone(file) {
  const pid = Number(await readFile(resolve(folder, file), 'utf8'));
  assert.ok(Number.isInteger(pid) && pid > 0);
  assert.throws(() => process.kill(pid, 0), {code:'ESRCH'});
}

// 仅操作 testServer 自己的种子 Coding tools。等 Worker 的实际工具集变化，而非猜传播延迟。
async function switchBash(root, on) {
  const target = await server.host.root(async c => {
    const one = await c.get(OneThing, {kind:CodingToolsKind.name});
    const thing = await until(one.thing, id => id !== '', c);
    const workspace = await (await c.get(Things, {})).pi({}, c);
    return {workspace, thing};
  }, ctx);
  await server.host.root(async c => {
    const edit = withTicks(await c.get(CodingToolsKind.contract, target), 'edit');
    assert.ok(edit, 'Fixture owner cannot edit Coding tools');
    const disabled = await edit.switchTool({tool:'bash', on}, c);
    assert.equal(disabled.includes('bash'), !on);
  }, ctx, {principal:await owner(server, ctx)});
  const deadline = performance.now() + 5000;
  while ((await root.agent(ctx)).tools.some(t => t.name === 'bash') !== on) {
    assert.ok(performance.now() < deadline, `Worker did not apply bash=${on}`);
    await sleep(20);
  }
}

async function checkIsolation(id) {
  const open = await h.harness(ctx);
  const {durable} = open;
  const root = await durable.root(ctx);
  const other = await durable.createConversation({ownership:{kind:'ownerless'}}, ctx);
  assert.notEqual(other.id, root.id);
  const agent = await root.agent(ctx);
  const bash = agent.tools.find(t => t.name === 'bash');
  const job = agent.tools.find(t => t.name === 'bash_job');
  assert.ok(bash && job);
  assert.ok(!agent.callable.some(t => t.name === 'bash_job'));
  const script = await call('codemode', {code:`
    try { await tools.bash_job({action:'read', id:'${id}'}); return 'unexpected access'; }
    catch { return 'denied'; }`});
  assert.match(script, /denied/);

  // 同一 Worker 共享内存表；B 有完整权限，也不能对 A 的在途 job 做任何操作。
  const otherList = await call('bash_job', {action:'list'}, false, other);
  assert.ok(!otherList.includes(id));
  for (const action of ['read', 'wait', 'stop']) {
    const denied = await call('bash_job', {action, id, wait:0}, true, other);
    assert.doesNotMatch(denied, /private-output|running job=/);
  }
  assert.equal(jobId(await call('bash_job', {action:'read', id})), id);
  console.log('PASS same-worker conversation isolation + Code Mode denied');

  // 用 Durable 自身的 tools 过滤器，不模拟 api.agent()。只给 bash 时不能留下无法管理的 job。
  await other.configure({tools:[bash]}, ctx);
  assert.deepEqual((await other.agent(ctx)).tools.map(t => t.name), ['bash']);
  const sync = await call('bash', {command:'sleep 0.2; printf sync-only', wait:0}, false, other);
  assert.equal(sync.trim(), 'sync-only');
  await other.configure({tools:null}, ctx);
  assert.equal(await call('bash_job', {action:'list'}, false, other), otherList);

  // 用 sessions 的实际 Stop 路径停止 B 的进程，不应连带停止 A。
  const own = jobId(await call('bash', {
    command:'echo $$ > other-pid; exec sleep 15', wait:0.2,
  }, false, other));
  assert.ok(!(await call('bash_job', {action:'list'})).includes(own));
  await stopConversation(open, conversationKey(other.id), ctx);
  assert.match(await call('bash_job', {action:'wait', id:own, wait:3}, false, other), /stopped/);
  await assertGone('other-pid');
  assert.equal(jobId(await call('bash_job', {action:'read', id})), id);
  console.log('PASS conversation Stop kills only its own job');

  // 反向白名单：即便能调用 bash_job，缺 bash 也不能读本 Conversation 的输出。
  // 先让真实的 wait 开始执行，再收窄当前 Conversation 的授权。返回时不可沿用旧快照。
  const waiting = call('bash_job', {action:'wait', id, wait:1}, true);
  try {
    const deadline = performance.now() + 3000;
    while (!(await durable.snapshot(LiveDoc, root.id, ctx))?.tools?.some(
      t => t.name === 'bash_job' && t.status === 'running')) {
      assert.ok(performance.now() < deadline, 'wait was never running');
      await sleep(10);
    }
    await root.configure({tools:[job]}, ctx);
    assert.doesNotMatch(await waiting, /private-output|running job=/);
    assert.deepEqual((await root.agent(ctx)).tools.map(t => t.name), ['bash_job']);
    const denied = await call('bash_job', {action:'read', id}, true);
    assert.doesNotMatch(denied, /private-output|running job=/);
  } finally {
    await root.configure({tools:null}, ctx);
    await waiting;
  }
  await switchBash(root, false);
  try {
    await call('bash', {command:'touch forbidden-start', wait:0}, true);
    await assert.rejects(readFile(resolve(folder,'forbidden-start')), {code:'ENOENT'});
    const deniedList = await call('bash_job', {action:'list'}, true);
    assert.ok(!deniedList.includes(id));
    const denied = await call('bash_job', {action:'read', id}, true);
    assert.doesNotMatch(denied, /private-output|running job=/);
  } finally {
    await switchBash(root, true);
  }
  console.log('PASS bash-only sync, job-only denied + Coding tools disabled');
}

async function checkJobs() {
  for (const action of ['read', 'wait', 'stop']) await call('bash_job', {action}, true);
  await call('bash_job', {action:'read', id:'not-a-job'}, true);
  for (const limits of [{wait:-1}, {wait:3601}, {timeout:3601}]) {
    await call('bash', {command:'touch invalid-start', ...limits}, true);
  }
  await assert.rejects(readFile(resolve(folder,'invalid-start')), {code:'ENOENT'});

  // 两个命令同时在途。第二个先结束；第一个在另一个 Conversation 和权限测试期间仍存活。
  const first = jobId(await call('bash', {
    command:'echo $$ > live-pid; echo private-output; exec sleep 30 # private-command', wait:0, timeout:35,
  }));
  const second = jobId(await call('bash', {
    command:`until [[ -e release-long ]]; do sleep 0.05; done
      printf omitted-prefix; printf '%24000s' x; echo kept-suffix; exit 23`, wait:0, timeout:15,
  }));
  assert.notEqual(first, second);
  assert.equal(jobId(await call('bash_job', {action:'wait', id:first, wait:0})), first);
  const list = await call('bash_job', {action:'list'});
  for (const id of [first, second]) {
    assert.equal(list.split(id).length, 2, list);
    assert.ok(list.split('\n').some(row => row.includes(id) && row.includes('running')), list);
  }
  assert.doesNotMatch(list, /private-command|private-output|release-long|kept-suffix|sleep 30/);
  await writeFile(resolve(folder, 'release-long'), 'go');
  const done = await call('bash_job', {action:'wait', id:second, wait:5});
  assert.ok(done.includes(`exitCode=23 job=${second}`));
  assert.match(done, /kept-suffix/);
  assert.doesNotMatch(done, /omitted-prefix|private-output/);
  assert.ok(Buffer.byteLength(done) <= 8192 + 256, 'tail exceeds 8 KiB + status');
  assert.equal(await call('bash_job', {action:'read', id:second}), done);
  const terminal = await call('bash_job', {action:'list'});
  assert.ok(terminal.split('\n').some(row => row.includes(second) && row.includes('exitCode=23')), terminal);
  assert.doesNotMatch(terminal, /private-output|kept-suffix/);
  assert.match(await call('bash_job', {action:'read', id:first}), /private-output/);
  await checkIsolation(first);
  const stopped = await call('bash_job', {action:'stop', id:first, wait:3});
  assert.match(stopped, /stopped/);
  await assertGone('live-pid');
  assert.equal(await call('bash_job', {action:'stop', id:first}), stopped);
  assert.equal(await call('bash_job', {action:'read', id:first}), stopped);
  console.log('PASS limits, wait:0, concurrent jobs, list, nonzero, bounded tail + idempotent stop');
}

try {
  server = await testServer({plugins: [TEST_MODEL_PROVIDER, ...plugins]}, ctx);
  const machine = await server.host.root(async c => {
    const one = await c.get(OneThing, {kind: ThisDevice.name});
    return until(one.thing, id => id !== '', c);
  }, ctx);
  h = await testHarness(server, {
    plugins: [builtInPlugin('environments'), builtInPlugin('tools'), ...plugins],
    location: {machine, folder},
  }, ctx);
  assert.equal((await call('bash', {command:'printf fast'})).trim(), 'fast');
  const sync = process.argv.includes('--long-sync') ? 'sleep 10.5; printf sync' : 'printf sync';
  const output = await call('codemode', {code: `return await tools.bash({command: '${sync}'})`});
  assert.deepEqual(JSON.parse(output.split('Output:\n').at(-1)), {output:'sync', truncated:false, exitCode:0});
  const nonzero = await call('codemode', {code:`return await tools.bash({command:'sleep 0.1; printf failed; exit 19', wait:0})`});
  assert.deepEqual(JSON.parse(nonzero.split('Output:\n').at(-1)), {output:'failed', truncated:false, exitCode:19});
  // exec 保留 PID；超时必须杀掉该进程，不只是提前回报错误。信号 0 只查询是否还在。
  const timeout = await call('bash', {command:'echo $$ > timeout-pid; exec sleep 4', timeout:0.25}, true);
  assert.match(timeout, /timed out/i);
  await assertGone('timeout-pid');
  console.log('PASS fast + codemode + timeout');
  if (stock) {
    // 原生 schema 接受多余字段，但 wait 对原生 bash 没有效果。
    const text = await call('bash', {command:'printf start; sleep 0.6; printf end', wait:0.3});
    assert.equal(text, 'startend');
    console.log('PASS stock ignores wait');
  } else {
    // 由测试放行；记录首尾 PID 和所有启动，排除重跑、抢先完成或提前终止。
    const defaults = process.argv.includes('--default');
    const command = `echo $$ >> starts; echo started-$$
      for ((i=0;i<${defaults ? 300 : 100};i++)); do
        if [[ -e release ]]; then echo $$ >> ends; echo ended-$$; exit 0; fi
        sleep 0.05
      done
      exit 77`;
    const start = performance.now();
    const pending = await call('bash', defaults ? {command} : {command, wait:0.3});
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= (defaults ? 9900 : 290) && elapsed < (defaults ? 14500 : 4000), `${elapsed}ms`);
    const id = jobId(pending);
    const starts = await readFile(resolve(folder,'starts'), 'utf8');
    assert.match(starts, /^\d+\n$/);
    const pid = starts.trim();
    assert.ok(pending.includes(`started-${pid}`), pending);
    const live = await call('bash_job', {action:'read', id});
    assert.ok(live.includes(`started-${pid}`), live);
    await assert.rejects(readFile(resolve(folder,'ends')), {code:'ENOENT'});
    await writeFile(resolve(folder,'release'), 'go');
    const done = await call('bash_job', {action:'wait', id, wait:3});
    assert.match(done, /exitCode=0\b/);
    assert.ok(done.includes(`ended-${pid}`), done);
    for (const file of ['starts', 'ends']) assert.equal(await readFile(resolve(folder,file), 'utf8'), starts);
    console.log('PASS one PID across yield, read, wait and exit:', pid);

    // 让出之后仍保留超时，也能由模型提前停止。
    for (const action of ['stop', 'wait']) {
      const command = `echo $$ > ${action}-pid; exec sleep 4`;
      const id = jobId(await call('bash', {command, wait:0.2, timeout:1}));
      const terminal = await call('bash_job', {action, id, wait:2});
      assert.match(terminal, action === 'stop' ? /stopped/i : /timed out|timeout/i);
      await assertGone(`${action}-pid`);
    }
    console.log('PASS stop + timeout after yield');
    if (!defaults) {
      const { checkBounds } = await import('./bounds.mjs');
      await checkBounds();
      await checkJobs();
      const { checkLifecycle } = await import('./lifecycle.mjs');
      await checkLifecycle(h, call, assertGone, folder);
      const { checkNotifications } = await import('./notifications.mjs');
      await checkNotifications(h, call, folder);
      const { checkGuards } = await import('./guards.mjs');
      await checkGuards(h, call, folder, switchBash);
    }
  }
  assert.deepEqual(h.errors, []);
  assert.deepEqual(server.errors, []);
} finally {
  try { await h?.close(ctx); }
  finally {
    try { await server?.close(ctx); }
    finally { await rm(folder, {recursive:true, force:true}); }
  }
}
