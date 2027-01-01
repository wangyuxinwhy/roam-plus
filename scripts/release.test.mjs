import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

const cli = join(import.meta.dirname, 'release.mjs');
const read = file => JSON.parse(readFileSync(file));
function put(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
}

function fixture(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'release-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  mkdirSync(repo);
  const env = { PATH: process.env.PATH, HOME: base, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = () => {
    git('add', '-f', '.');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: args[0] === 'verify' ? base : repo, env, encoding: 'utf8', timeout: 15000,
    });
    assert.equal(result.status, status, `${args}\n${result.error ?? result.stderr}`);
    return result.stderr;
  }
  return {
    base, repo, commit, out: join(base, 'new release'),
    ok: (...args) => run(0, ...args), fail: (...args) => run(1, ...args),
  };
}

const pkg = { name: 'fixture', version: '2.3.4' };
const plugin = { name: 'test.sample', version: '1.0.0', requires: ['pi.files'] };

test('build reads raw blobs at one commit and includes only declared Connect plugins', t => {
  const { base, repo, out, commit, ok } = fixture(t);
  const dir = join(repo, 'roam-connect');
  const file = 'plugins/one/data.bin';
  const bytes = Buffer.from([0, 13, 10, 255]);
  put(join(dir, 'package.json'), { ...pkg, chord: { plugins: ['plugins/one'] } });
  put(join(dir, 'plugins/one/plugin.json'), plugin);
  put(join(dir, 'other/plugin.json'), { ...plugin, name: 'not.selected' });
  put(join(dir, '.gitattributes'), '*.bin export-ignore');
  put(join(dir, file), bytes);
  const id = commit();
  put(join(dir, file), 'new commit');
  commit();
  put(join(dir, 'plugins/one/plugin.json'), 'dirty');
  put(join(dir, 'untracked'), 'local');
  put(join(dir, 'node_modules/local'), 'local');
  const other = join(base, 'other');
  for (const release of [out, other]) ok('build', 'roam-connect', id, release);
  const data = read(join(out, 'manifest.json'));
  assert.deepEqual(data, read(join(other, 'manifest.json')));
  assert.equal(data.commit, id);
  assert.deepEqual(data.package, pkg);
  assert.deepEqual(data.plugins, [plugin]);
  assert.deepEqual(Object.keys(data.files), ['.gitattributes', 'other/plugin.json', 'package.json', file, 'plugins/one/plugin.json']);
  assert.deepEqual(readFileSync(join(out, 'source', file)), bytes);
  assert(!JSON.stringify(data).includes(base));
  ok('verify', out);
});

test('verify is offline, read only and checks a separate tree even at the same version', t => {
  const { base, repo, out, commit, ok, fail } = fixture(t);
  const dir = join(repo, 'bash-plus');
  put(join(dir, 'ignored'), 'not installable');
  put(join(dir, 'plugin/package.json'), pkg);
  put(join(dir, 'plugin/plugin.json'), plugin);
  put(join(dir, 'plugin/plugin.ts'), 'throw Error("do not execute")');
  ok('build', 'bash-plus', commit(), out);
  const candidate = join(base, 'candidate');
  cpSync(join(dir, 'plugin'), candidate, { recursive: true });
  ok('verify', out, candidate);
  rmSync(join(candidate, 'plugin.json'));
  put(join(candidate, 'plugin.ts'), 'changed');
  put(join(candidate, 'node_modules/extra'), 'local');
  const diff = fail('verify', out, candidate);
  assert.match(diff, /missing: plugin.json/);
  assert.match(diff, /changed: plugin.ts/);
  assert.match(diff, /extra: node_modules\/extra/);
  assert.equal(readFileSync(join(candidate, 'plugin.ts'), 'utf8'), 'changed');
  ok('verify', out);
  const file = join(out, 'manifest.json');
  const data = read(file);
  put(file, { ...data, treeSha256: 'wrong' });
  fail('verify', out);
  put(file, { ...data, plugins: [] });
  fail('verify', out);
});

test('Markdown+ root selection, explicit standalone selection and rejected drift', t => {
  const { base, repo, out, commit, ok, fail } = fixture(t);
  const dir = join(repo, 'markdown-plus');
  const dirs = ['core', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const root = dirs.map(name => `markdown-plus/plugin/${name}`).reverse();
  const all = [...dirs, 'glossary'];
  for (const name of all) put(join(dir, 'plugin', name, 'plugin.json'), { ...plugin, name: `edic.${name}` });
  put(join(dir, 'plugin/core/x'), 'core');
  put(join(dir, 'plugin/glossary/y'), 'glossary');
  put(join(dir, 'LICENSE'), 'license');
  put(join(dir, 'THIRD_PARTY_NOTICES.md'), 'notices');
  put(join(dir, 'plugin/package.json'), {
    ...pkg, chord: { plugins: all }, exports: { './core': './core/x', './glossary': './glossary/y' },
  });
  put(join(repo, 'package.json'), { chord: { plugins: root } });
  const id = commit();
  const full = join(base, 'full');
  ok('build', 'markdown-plus', id, out);
  ok('build', 'markdown-plus', id, full, '--all');
  const source = join(out, 'source');
  const selected = read(join(source, 'package.json'));
  assert.equal(readFileSync(join(source, 'package.json'), 'utf8'), JSON.stringify(selected, null, '\t') + '\n');
  assert.deepEqual(selected.chord.plugins, dirs.toReversed());
  assert.deepEqual(selected.exports, { './core': './core/x' });
  assert(!existsSync(join(source, 'glossary')));
  assert.equal(read(join(out, 'manifest.json')).plugins.length, 8);
  assert.equal(read(join(full, 'manifest.json')).plugins.length, 9);
  assert.equal(read(join(full, 'source/package.json')).exports['./glossary'], './glossary/y');
  for (const release of [out, full]) {
    ok('verify', release);
    for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) assert(existsSync(join(release, 'source', file)));
  }
  rmSync(join(dir, 'plugin/core/x'));
  assert.match(fail('build', 'markdown-plus', commit(), join(base, 'missing')), /Missing Markdown\+ export/);
  root[0] = 'markdown-plus/plugin/glossary';
  put(join(repo, 'package.json'), { chord: { plugins: root } });
  const rejected = join(base, 'rejected');
  assert.match(fail('build', 'markdown-plus', commit(), rejected), /eight root plugins/);
  assert(!existsSync(rejected));
});

test('one Markdown+ plugin includes its readers but not the optional glossary', t => {
  const { base, repo, out, commit, ok, fail } = fixture(t);
  const dir = join(repo, 'markdown-plus');
  const full = join(base, 'with-glossary');
  for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) put(join(dir, name), name);
  put(join(repo, 'package.json'), { chord: { plugins: ['markdown-plus/plugin/core'] } });
  put(join(dir, 'plugin/package.json'), {
    ...pkg, chord: { plugins: ['core', 'glossary'] },
    exports: { './embed': './core/embed/contract.web.ts', './glossary': './glossary/contract.ts' },
  });
  const core = { ...plugin, name: 'edic.markdown', version: pkg.version };
  put(join(dir, 'plugin/core/plugin.json'), core);
  put(join(dir, 'plugin/glossary/plugin.json'), { ...plugin, name: 'edic.glossary' });
  put(join(dir, 'plugin/glossary/contract.ts'), 'glossary');
  put(join(dir, 'plugin/core/embed/contract.web.ts'), 'embed');
  const rev = commit();
  ok('build', 'markdown-plus', rev, out);
  ok('build', 'markdown-plus', rev, full, '--all');
  for (const release of [out, full]) ok('verify', release);
  assert.deepEqual(read(join(out, 'manifest.json')).plugins.map(p => p.name), ['edic.markdown']);
  assert.deepEqual(read(join(full, 'manifest.json')).plugins.map(p => p.name), ['edic.markdown', 'edic.glossary']);
  assert.deepEqual(read(join(out, 'source/package.json')).exports, { './embed': './core/embed/contract.web.ts' });
  assert(!existsSync(join(out, 'source/glossary')));
  put(join(dir, 'plugin/core/plugin.json'), { ...core, version: '1.0.0' });
  assert.match(fail('build', 'markdown-plus', commit(), join(base, 'mismatch')), /versions must match/);
  put(join(dir, 'plugin/core/plugin.json'), core);
  put(join(repo, 'package.json'), { chord: { plugins: ['markdown-plus/plugin/embed'] } });
  assert.match(fail('build', 'markdown-plus', commit(), join(base, 'wrong-root')), /only Markdown\+ core/);
  put(join(dir, 'plugin/core/embed/plugin.json'), { ...plugin, name: 'edic.embed' });
  assert.match(fail('build', 'markdown-plus', commit(), join(base, 'stray')), /Expected Markdown\+/);
});

test('reject unsafe inputs without replacing anything or leaving partial releases', t => {
  const { base, repo, out, commit, ok, fail } = fixture(t);
  const dir = join(repo, 'roam-exa');
  put(join(dir, 'package.json'), pkg);
  put(join(dir, 'plugin.json'), plugin);
  const id = commit();
  fail('build', 'unknown', id, out);
  fail('build', 'roam-exa', 'HEAD', out);
  fail('build', 'roam-exa', id, out, '--all');
  fail('build', 'roam-exa', id, out, '--fonts', dir);
  fail('build', 'roam-exa', id, join(repo, 'release'));
  const link = join(base, 'link');
  symlinkSync(base, link);
  fail('build', 'roam-exa', id, join(link, 'child'));
  symlinkSync('package.json', join(dir, 'link'));
  assert.match(fail('build', 'roam-exa', commit(), out), /Unsupported Git entry/);
  rmSync(join(dir, 'link'));
  put(join(dir, 'node_modules/test'), 'tracked');
  assert.match(fail('build', 'roam-exa', commit(), out), /Unsafe Git path/);
  assert(!existsSync(out));
  ok('build', 'roam-exa', id, out);
  fail('build', 'roam-exa', id, out);
  ok('verify', out);
  fail('verify', out, join(link, 'new release/source'));
  symlinkSync(dir, join(out, 'source', 'link'));
  assert.match(fail('verify', out), /not a link/);
});

test('Typography runs only the explicitly selected commit packer, not working files', t => {
  const { base, repo, out, commit, ok, fail } = fixture(t);
  const dir = join(repo, 'roam-typography');
  put(join(dir, 'package.json'), pkg);
  put(join(dir, 'plugin.json'), plugin);
  const packer = join(dir, 'scripts/pack-upgrade.mjs');
  put(packer, `import { mkdirSync, copyFileSync } from 'node:fs';
    const [, , old, out] = process.argv;
    mkdirSync(out);
    for (const file of ['package.json', 'plugin.json']) copyFileSync(file, out + '/' + file);
    copyFileSync(old + '/asset', out + '/asset');`);
  const id = commit();
  put(packer, 'throw Error("dirty packer")');
  ok('build', 'roam-typography', id, out);
  assert.equal(read(join(out, 'manifest.json')).variant, 'git');
  const old = join(base, 'old');
  const upgrade = join(base, 'upgrade');
  mkdirSync(old);
  fail('build', 'roam-typography', id, upgrade, '--fonts', old);
  assert(!existsSync(upgrade));
  put(join(old, 'asset'), 'synthetic');
  ok('build', 'roam-typography', id, upgrade, '--fonts', old);
  const data = read(join(upgrade, 'manifest.json'));
  assert.equal(data.variant, 'fonts');
  assert(!JSON.stringify(data).includes(old));
  assert(!existsSync(join(upgrade, 'stage')));
  assert.equal(readFileSync(join(upgrade, 'source/asset'), 'utf8'), 'synthetic');
  ok('verify', upgrade);
});
