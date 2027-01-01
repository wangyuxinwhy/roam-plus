import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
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

function workspace(t, module) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'pack-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  const out = join(base, 'new release');
  const root = join(repo, module);
  const marker = join(base, 'ran');
  const env = {
    HOME: base, PATH: process.env.PATH, TMPDIR: base, GIT_CONFIG_NOSYSTEM: '1',
    npm_config_dry_run: 'true', npm_config_pack_destination: join(base, 'do-not-use'),
  };
  mkdirSync(repo);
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
    base, repo, root, out, marker, commit, env,
    ok: (...args) => run(0, ...args), fail: (...args) => run(1, ...args),
  };
}

function fixture(t, module = 'roam-connect') {
  const work = workspace(t, module);
  const { root, marker } = work;
  const connect = module === 'roam-connect';
  const src = connect ? join(root, 'plugins/pi-roam-connect') : root;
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
  return {
    ...work, src, plugin, pkg,
    files: ['package.json', 'plugin.json', 'LICENSE', 'README.md', 'CHANGELOG.md', ...code].sort(),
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
  fail('unknown-product', id, out);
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

// Exercise the real committed file layout, never copy local dependencies or untracked files.
function committedSource(t, module, ...flags) {
  const work = workspace(t, module);
  const cwd = join(import.meta.dirname, '..');
  const options = { cwd, env: work.env };
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { ...options, encoding: 'utf8' }).trim();
  const all = join(work.base, 'full');
  execFileSync(process.execPath, [join(import.meta.dirname, 'release.mjs'), 'build', module, commit, all, ...flags], options);
  return { ...work, all, original: read(join(all, 'manifest.json')) };
}

function markdownFixture(t) {
  const work = committedSource(t, 'markdown-plus', '--all');
  const { repo, root, all } = work;
  const src = join(root, 'plugin');
  put(join(repo, 'package.json'), { chord: { plugins: ['markdown-plus/plugin/core'] } });
  for (const name of ['core', 'glossary', 'package.json', 'tsconfig.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const target = ['LICENSE', 'THIRD_PARTY_NOTICES.md'].includes(name) ? root : src;
    cpSync(join(all, 'source', name), join(target, name), { recursive: true });
  }
  return { ...work, src };
}

test('Markdown+ and Glossary are single, independent sources with unmodified facets and credits', t => {
  const { base, src, original, ok, commit } = markdownFixture(t);
  put(join(src, 'core/secret.ts'), 'not for distribution');
  put(join(src, 'glossary/.env'), 'not for distribution');
  const rev = commit();
  for (const [target, slug, folder] of [['markdown-plus', 'markdown', 'core'], ['glossary', 'glossary', 'glossary']]) {
    const addon = folder === 'glossary';
    const out = join(base, target);
    ok(target, rev, out);
    const result = read(join(out, 'manifest.json'));
    const plugin = original.plugins.find(p => p.name === `edic.${slug}`);
    assert.deepEqual(result.plugins, [plugin]);
    assert.equal(result.variant, addon ? 'all' : 'root');
    assert.equal(result.commit, rev);
    const archive = join(out, result.tarball.filename);
    assert.equal(result.tarball.sha256, sha(readFileSync(archive)));
    execFileSync('tar', ['-xzf', archive, '-C', out]);
    const root = join(out, 'package');
    const pkg = read(join(root, 'package.json'));
    assert.deepEqual(pkg, result.package);
    assert.deepEqual(pkg.chord, { plugins: [folder] });
    assert.equal(pkg.name, `@roam-plus/${slug}`);
    assert.equal(pkg.version, plugin.version);
    assert.equal(pkg.description, read(join(root, folder, 'plugin.json')).description);
    assert.deepEqual(pkg.peerDependencies, { [peer]: '1.12.0' });
    assert.equal(pkg.license, 'MIT');
    assert(!pkg.private && !pkg.scripts && !pkg.dependencies);
    const originalExports = read(join(src, 'package.json')).exports;
    const { './glossary': glossary, ...reader } = originalExports;
    assert.deepEqual(pkg.exports, addon ? { './contract': glossary } : reader);
    const keep = Object.keys(original.files).filter(path => path.startsWith(`${folder}/`));
    if (addon) {
      assert(plugin.requires.includes('edic.markdown'));
      for (const file of ['plugin.ts', 'contract.ts', 'contract.web.ts', 'symbols.tsx',
        'material/LICENSE', 'material/NOTICE', 'material/provenance.json']) keep.push(`core/${file}`);
    }
    keep.push('LICENSE', 'THIRD_PARTY_NOTICES.md');
    assert.deepEqual(Object.keys(result.files), [...keep, 'README.md', 'package.json'].sort());
    for (const file of keep) assert.equal(sha(readFileSync(join(root, file))), original.files[file], file);
    const guide = readFileSync(join(root, 'README.md'), 'utf8');
    assert.match(guide, /macOS Pi Roam 1\.12\.0, build 202612251826/);
    assert.match(guide, /manually apply\s+both parts.*AnswerBody.*scope/);
    assert(guide.includes(`/${rev}/markdown-plus/docs/installation.md`));
    assert.match(guide, /Install and enable Markdown\+ first; remove Glossary first/);
    assert.match(guide, /answer-elements v2 and answer-enhancements v1/);
    const declarations = readFileSync(join(root, 'core/contract.web.ts'), 'utf8');
    assert.match(declarations, /"answer-elements",\s*\{ version: 2 \}/);
    assert.match(declarations, /"answer-enhancements",\s*\{ version: 1 \}/);
    assert.match(guide, addon ? /Requires .*edic\.markdown/ : /edic\.glossary.*optional/);
    for (const [, path] of guide.matchAll(/\]\((?!https:)([^)]+)\)/g)) assert(existsSync(join(root, path)), path);
  }
});

test('reject missing Markdown+ dependency, changed upstream notices or missing shared helpers', t => {
  const { src, root, out, fail, commit } = markdownFixture(t);
  for (const [module, path, replacement] of [
    ['glossary', 'glossary/plugin.json', { ...read(join(src, 'glossary/plugin.json')), requires: ['pi.harness'] }],
    ['glossary', 'core/contract.web.ts', 'unreviewed registry change'],
    ['glossary', 'core/symbols.tsx', null], ['glossary', 'core/material/NOTICE', 'truncated'],
    ['markdown-plus', 'core/embed/vendor/plotly-LICENSE', null],
    ['markdown-plus', 'core/embed/vendor/plotly-THIRD-PARTY.txt', 'truncated'],
    ['markdown-plus', '../THIRD_PARTY_NOTICES.md', 'truncated'],
  ]) {
    const file = join(src, path);
    const original = readFileSync(file);
    if (replacement === null) rmSync(file);
    else put(file, replacement);
    fail(module, commit(), out);
    assert(!existsSync(out));
    put(file, original);
  }
  rmSync(join(root, 'LICENSE'));
  fail('glossary', commit(), out);
  assert(!existsSync(out));
});

for (const [module, slug, id, requires] of [
  ['bash-plus', 'bash', 'edic.bashyield', []],
  ['roam-exa', 'exa', 'edic.exa', ['pi.secrets', 'pi.harness']],
  ['roam-typography', 'typography', 'local.typography', ['pi.preferences']],
]) {
  test(`${module}: standalone source, reviewed license, no development files or upgrade assets`, t => {
    const { all, original, root, out, marker, commit, ok, fail } = committedSource(t, module);
    const bash = slug === 'bash';
    const exa = slug === 'exa';
    const src = bash ? join(root, 'plugin') : root;
    cpSync(join(all, 'source'), src, { recursive: true });
    const pkg = read(join(src, 'package.json'));
    const plugin = read(join(src, 'plugin.json'));
    for (const extra of ['.env', '.npmrc', 'profile.json', 'secret.ts', 'fonts.css', 'fonts/demo.woff2',
      'test/private.ts', 'other/plugin.json', 'scripts/pack-upgrade.mjs']) put(join(src, extra), 'not for distribution');
    put(join(src, 'package.json'), { ...pkg, files: ['*'], scripts: { prepack: `touch "${marker}"` } });
    const rev = commit();
    ok(module, rev, out);
    const result = read(join(out, 'manifest.json'));
    assert.equal(result.variant, 'git');
    assert.deepEqual(result.plugins, [{ name: id, version: plugin.version, requires }]);
    const archive = join(out, result.tarball.filename);
    execFileSync('tar', ['-xzf', archive, '-C', out]);
    const dir = join(out, 'package');
    const packed = read(join(dir, 'package.json'));
    assert.deepEqual(result.package, packed);
    assert.equal(packed.name, `@roam-plus/${slug}`);
    assert.equal(packed.repository.directory, bash ? 'bash-plus/plugin' : module);
    assert.equal(packed.version, plugin.version);
    assert.equal(packed.license, exa ? 'MIT' : 'UNLICENSED');
    assert.equal(packed.private, exa ? undefined : true);
    assert.deepEqual(packed.peerDependencies, { [peer]: bash ? '1.12.0' : '^1.12.0' });
    assert.deepEqual(packed.exports, bash ? undefined : { './contract': './contract.ts' });
    for (const field of ['author', 'chord', 'scripts', 'files', 'dependencies', 'devDependencies', 'publishConfig']) {
      assert(!Object.hasOwn(packed, field));
    }
    // All top-level runtime files in the reviewed commit; no nested directories or generated licenses.
    const files = Object.keys(original.files).filter(f => !f.includes('/') && /\.(?:tsx?|css|md)$/.test(f));
    const expected = [...files, 'plugin.json', 'package.json'].sort();
    assert.deepEqual(Object.keys(result.files), expected);
    assert.deepEqual(readdirSync(dir).sort(), expected);
    for (const file of expected) {
      if (file === 'package.json' || (bash && file === 'README.md')) continue;
      assert.equal(sha(readFileSync(join(dir, file))), original.files[file], file);
    }
    const guide = readFileSync(join(dir, 'README.md'), 'utf8');
    if (bash) {
      assert(guide.startsWith(readFileSync(join(src, 'README.md'), 'utf8')));
      assert.match(guide, /隔离实验.*中断命令.*丢失未读结果/);
      assert.match(guide, /模型请求.*费用/);
    } else if (exa) {
      assert.match(guide, /pi-roam-exa.*declare MIT.*did not include a separate license file or identify an author/);
      assert.match(guide, /can consume credits/);
    } else {
      assert.match(guide, /不要用裸包替换带资源的安装/);
      assert.match(readFileSync(join(dir, 'snapshot.ts'), 'utf8'), /export const snapshot: Legacy \| null = null;/);
    }
    rmSync(out, { recursive: true });
    if (!exa) {
      ok(module, rev, out, '--scope', '@custom');
      assert.deepEqual(read(join(out, 'manifest.json')).package, { ...packed, name: `@custom/${slug}` });
      rmSync(out, { recursive: true });
    }
    fail(module, rev, out, '--publish');
    fail(module, rev, out, '--fonts', src);
    const bad = [
      ['package.json', { ...pkg, peerDependencies: { [peer]: '*' } }],
      ['package.json', { ...pkg, license: exa ? 'UNLICENSED' : 'MIT' }],
      ['plugin.json', { ...plugin, name: 'other.plugin' }],
      ['plugin.json', { ...plugin, requires: ['other.plugin'] }],
      ['LICENSE', 'unexpected notice'],
    ];
    if (bash || exa) bad.push(['README.md', 'Missing risks or attribution']);
    else bad.push(['snapshot.ts', 'import "./fonts.css"; export const snapshot = {}; // = null;']);
    for (const [file, replacement] of bad) {
      const path = join(src, file);
      const prior = existsSync(path) ? readFileSync(path) : undefined;
      put(path, replacement);
      fail(module, commit(), out, '--scope', '@custom');
      assert(!existsSync(out));
      if (prior) put(path, prior);
      else rmSync(path);
    }
  });
}
