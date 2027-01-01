import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const cli = join(import.meta.dirname, 'pack-npm.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(readFileSync(file));
const peer = '@earendil-works/pi-roam';
function put(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'object' && !Buffer.isBuffer(data) ? JSON.stringify(data) : data);
}

function fixture(t, module = 'roam-connect') {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'pack-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  const out = join(base, 'new release');
  const root = join(repo, module);
  const connect = module === 'roam-connect';
  const src = connect ? join(root, 'plugins/pi-roam-connect') : root;
  const marker = join(base, 'ran');
  const env = {
    HOME: base, PATH: process.env.PATH, TMPDIR: base, GIT_CONFIG_NOSYSTEM: '1',
    npm_config_dry_run: 'true', npm_config_pack_destination: join(base, 'do-not-use'),
  };
  const version = '2.1.3';
  const plugin = { version, name: connect ? 'edic.roam.connect' : 'edgardo.antigravity', title: 'Demo', description: 'A fixture.' };
  const pkg = {
    name: 'old-package', version, type: 'module', license: 'MIT', exports: { './contract': './contract.ts' },
    files: ['*'], scripts: { prepack: `touch "${marker}"`, prepare: `touch "${marker}"` },
    peerDependencies: { [peer]: connect ? '1.12.0' : '^1.10.0' },
    devDependencies: { 'no-download': 'file:../elsewhere' }, publishConfig: { registry: 'https://example.invalid' },
  };
  if (connect) {
    put(join(root, 'package.json'), {
      name: 'private-top', private: true, version: '9.9.9', workspaces: ['packages/*', 'plugins/*'],
      chord: { plugins: ['plugins/pi-roam-connect'] },
    });
    put(join(root, 'packages/connect/package.json'), { name: 'node-client', version: '1.0.0' });
    put(join(root, 'packages/connect/index.ts'), 'client only');
  }
  const extra = connect ? [
    'privacy.ts', 'discovery.ts', 'docs/bootstrap.md', 'docs/discovery.md', 'docs/examples.md',
    'docs/operations.md', 'docs/permissions.md', 'docs/programming.md',
  ] : [
    'ARCHITECTURE.md', 'OPERATIONS.md', 'messages.ts', 'policy.ts', 'provider-server.ts', 'settings.tsx',
    'settings.module.css', 'agy/acp.ts', 'agy/bridge.ts', 'agy/config.ts', 'agy/continuation.ts', 'agy/model.ts',
    'agy/profile.ts', 'agy/provider.ts', 'agy/proxy.ts', 'agy/session.ts', 'agy/transcript.ts',
  ];
  const code = ['plugin.ts', 'server.ts', 'contract.ts', 'worker.ts', 'web.tsx', ...extra];
  for (const file of code) put(join(src, file), `// ${file}\nthrow Error('never run')\n`);
  put(join(src, 'README.md'), connect ? 'About' : 'Yoliani/pi-roam-stack and Rahularya01/pi-antigravity');
  put(join(src, 'CHANGELOG.md'), '## [2.1.3]\n');
  put(join(root, 'LICENSE'), readFileSync(join(import.meta.dirname, '..', module, 'LICENSE')));
  put(join(src, 'package.json'), pkg);
  put(join(src, 'plugin.json'), plugin);
  for (const file of ['.npmrc', '.env', 'test/demo.ts', 'docs/private.md', 'agy/keys.ts', 'secret.ts',
    'fonts/embed.woff2', 'package-lock.json', 'profile.json', 'nested/plugin.json', '.npmignore']) {
    put(join(src, file), 'NOT FOR DISTRIBUTION');
  }
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  function commit() {
    git('add', '-f', '.');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  function run(status, ...args) {
    const answer = spawnSync(process.execPath, [cli, ...args], { cwd: repo, env, encoding: 'utf8', timeout: 20000 });
    assert.equal(answer.status, status, `${args}\n${answer.error ?? answer.stderr}`);
    assert(!existsSync(marker));
    return answer.stderr;
  }
  return {
    base, repo, root, src, commit, out, plugin, pkg,
    files: ['package.json', 'plugin.json', 'LICENSE', 'README.md', 'CHANGELOG.md', ...code].sort(),
    ok: (...args) => run(0, ...args), fail: (...args) => run(1, ...args),
  };
}

for (const [module, slug, subdir] of [
  ['roam-connect', 'connect', '/plugins/pi-roam-connect'], ['roam-agy', 'antigravity', ''],
]) {
  test(`${module}: one reviewed product at the selected commit, inventory matches the real archive`, t => {
    const { root, src, commit, out, ok, files, plugin, pkg } = fixture(t, module);
    const id = commit();
    const original = readFileSync(join(src, 'server.ts'));
    put(join(src, 'server.ts'), 'different commit');
    commit();
    put(join(src, 'server.ts'), 'uncommitted change');
    ok(module, id, out);
    const result = read(join(out, 'manifest.json'));
    const { filename, size, sha256, integrity } = result.tarball;
    assert.deepEqual(readdirSync(out).sort(), ['manifest.json', filename]);
    assert.equal(filename, `roam-plus-${slug}-${plugin.version}.tgz`);
    const tgz = join(out, filename);
    const data = readFileSync(tgz);
    assert.equal(data.length, size);
    assert.equal(sha256, sha(data));
    assert.equal(integrity, 'sha512-' + createHash('sha512').update(data).digest('base64'));
    assert.equal(result.commit, id);
    assert.equal(result.variant, 'git');
    assert.match(result.sourceTreeSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(result.plugins, [{ name: plugin.name, version: plugin.version, requires: [] }]);
    assert.deepEqual(Object.keys(result.files), files);
    const stage = join(out, 'unpacked');
    mkdirSync(stage);
    execFileSync('tar', ['-xzf', tgz, '-C', stage]);
    for (const file of files) {
      const bytes = readFileSync(join(stage, 'package', file));
      assert.equal(sha(bytes), result.files[file]);
      if (file !== 'package.json') assert.deepEqual(bytes, file === 'server.ts' ? original :
        readFileSync(join(file === 'LICENSE' ? root : src, file)));
    }
    const packed = read(join(stage, 'package/package.json'));
    assert.deepEqual(packed, result.package);
    assert.equal(packed.name, `@roam-plus/${slug}`);
    assert.equal(packed.version, plugin.version);
    assert.equal(packed.repository.directory, module + subdir);
    assert.equal(packed.repository.url, 'git+https://github.com/wangyuxinwhy/roam-plus.git');
    assert.equal(packed.license, 'MIT');
    assert.deepEqual(packed.peerDependencies, pkg.peerDependencies);
    assert.deepEqual(packed.exports, pkg.exports);
    for (const key of ['workspaces', 'private', 'scripts', 'devDependencies', 'publishConfig', 'files', 'chord']) {
      assert(!Object.hasOwn(packed, key));
    }
  });
}

test('scope is explicit; bad inputs, worktrees, links and existing paths are not destinations', t => {
  const { base, repo, out, ok, fail, commit } = fixture(t);
  const id = commit();
  const module = 'roam-connect';
  for (const bad of ['@', 'scope', '@UPPER', '@a/b', '@../bad', '@a\n', '--registry', '@' + 'a'.repeat(210)]) {
    fail(module, id, out, '--scope', bad);
  }
  fail(module, id, out, '--publish');
  fail('roam-typography', id, out);
  fail(module, 'HEAD', out);
  fail(module, id.slice(0, 8), out);
  const inside = join(repo, 'new');
  fail(module, id, inside);
  symlinkSync(repo, join(base, 'link'));
  fail(module, id, join(base, 'link/new'));
  assert(!existsSync(inside) && !existsSync(out));
  ok(module, id, out, '--scope', '@sample-scope');
  const first = read(join(out, 'manifest.json'));
  assert.equal(first.package.name, '@sample-scope/connect');
  fail(module, id, out);
  assert.deepEqual(read(join(out, 'manifest.json')), first);
  const other = join(base, 'repeat');
  ok(module, id, other, '--scope', '@sample-scope');
  assert.deepEqual(read(join(other, 'manifest.json')), first);
});

test('reject changed peer, missing notices, metadata drift, extra products and missing runtime files; no residue', t => {
  const { root, src, out, fail, commit, pkg, plugin } = fixture(t);
  const source = join(root, 'package.json');
  const top = read(source);
  for (const [file, bad] of [
    ['package.json', { ...pkg, peerDependencies: { [peer]: 'not-a-range' } }],
    ['package.json', { ...pkg, version: '4.0.0' }],
    ['package.json', { ...pkg, dependencies: { alien: '*' } }],
    ['package.json', { ...pkg, license: 'UNLICENSED' }],
    ['plugin.json', { ...plugin, name: 'other.plugin' }], ['server.ts', null],
    ['CHANGELOG.md', null], ['../../LICENSE', 'MIT License'], ['../../LICENSE', null],
    ['../../package.json', { ...top, chord: { plugins: ['plugins/pi-roam-connect', 'extra'] } }],
  ]) {
    const path = join(src, file);
    const original = readFileSync(path);
    if (bad === null) rmSync(path);
    else put(path, bad);
    if (path === source) put(join(root, 'extra/plugin.json'), { ...plugin, name: 'other.plugin' });
    fail('roam-connect', commit(), out);
    assert(!existsSync(out));
    put(path, original);
  }
  symlinkSync('server.ts', join(src, 'link'));
  fail('roam-connect', commit(), out);
  assert(!existsSync(out));
});

test('reject matching but invalid package versions and lost Antigravity credits', t => {
  const { src, out, fail, commit, pkg, plugin } = fixture(t, 'roam-agy');
  put(join(src, 'package.json'), { ...pkg, version: '2.03.4' });
  put(join(src, 'plugin.json'), { ...plugin, version: '2.03.4' });
  assert.match(fail('roam-agy', commit(), out), /stable x.y.z/);
  put(join(src, 'package.json'), pkg);
  put(join(src, 'plugin.json'), plugin);
  put(join(src, 'README.md'), 'Without the original credits');
  assert.match(fail('roam-agy', commit(), out), /attribution/);
  assert(!existsSync(out));
});
