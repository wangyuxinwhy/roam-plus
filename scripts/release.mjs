// Offline folder releases. Only --fonts executes code from the specified commit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const variants = {
  'roam-agy': ['git'], 'roam-exa': ['git'], 'roam-connect': ['git'], 'bash-plus': ['git'],
  'markdown-plus': ['root', 'all'], 'roam-typography': ['git', 'fonts'],
};
const usage = `Usage (build from the repository root):
  node scripts/release.mjs build <module> <full-commit-id> <new-directory> [--all | --fonts <old-source>]
  node scripts/release.mjs verify <release-directory> [source-directory]
Modules: ${Object.keys(variants).join(', ')}
Markdown+ defaults to the root selection (8); --all includes glossary (9).
Typography --fonts runs scripts/pack-upgrade.mjs from the commit. Use only a reviewed, trusted commit.
Use real paths without symlinks; the output parent must exist outside the checkout.
Verify compares relative file names and bytes with a trusted manifest, not authenticity,
permissions, empty directories, installation, activation or runtime behavior.`;

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = (value, indent = 2) => JSON.stringify(value, null, indent) + '\n';
const write = (path, bytes, mode) => writeFileSync(path, bytes, { flag: 'wx', mode });
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

function directory(path) {
  assert(path && !path.startsWith('--'), usage);
  const absolute = resolve(path);
  if (dirname(absolute) !== absolute) directory(dirname(absolute));
  assert(lstatSync(absolute).isDirectory(), `Expected a directory, not a link: ${absolute}`);
  return realpathSync.native(absolute);
}

function outside(root, output) {
  const path = relative(root, output);
  assert(path === '..' || path.startsWith(`..${sep}`), `Output must be outside ${root}`);
}

function read(path) {
  const stat = lstatSync(path);
  assert(stat.isFile() && stat.nlink === 1, `Expected a regular file, not a link: ${path}`);
  return readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
}

// Read raw objects: no checkout filters, export-ignore, replacements or lazy fetching.
function git(args, input) {
  return execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', ...args], {
    input, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_ALLOW_PROTOCOL: '' },
  });
}

// Batch binary-safe reads; the size prefix (not a line split) delimits each blob.
function blobs(commit, paths) {
  const tree = git(['ls-tree', '-rz', commit, '--', ...paths]);
  const entries = new TextDecoder('utf-8', { fatal: true }).decode(tree).split('\0').filter(Boolean);
  const files = new Map();
  const hashes = [];
  for (const entry of entries) {
    const [, mode, hash, path] = /^(100644|100755) blob ([a-f0-9]+)\t(.+)$/s.exec(entry) ?? [];
    assert(path, `Unsupported Git entry (link or submodule): ${entry}`);
    assert(!path.includes('\\') && !path.split('/').some(part =>
      !part || /^(?:\.|\.\.|\.git|node_modules)$/i.test(part)), `Unsafe Git path: ${path}`);
    files.set(path, { mode: mode === '100755' ? 0o755 : 0o644 });
    hashes.push(hash);
  }
  assert(files.size && files.size === hashes.length, 'Missing module or duplicate paths');
  let batch = git(['cat-file', '--batch=%(objectsize)'], hashes.join('\n') + '\n');
  for (const file of files.values()) {
    const newline = batch.indexOf(10);
    const size = Number(batch.toString('ascii', 0, newline));
    const end = newline + 1 + size;
    assert(newline > 0 && Number.isSafeInteger(size) && batch[end] === 10, 'Missing or invalid Git blob');
    file.bytes = batch.subarray(newline + 1, end);
    batch = batch.subarray(end + 1);
  }
  return files;
}

function extract(module, commit, variant, target) {
  const markdown = module === 'markdown-plus';
  const prefix = markdown || module === 'bash-plus' ? `${module}/plugin/` : `${module}/`;
  const notices = markdown ? ['LICENSE', 'THIRD_PARTY_NOTICES.md'] : [];
  const paths = [prefix, ...notices.map(file => `${module}/${file}`)];
  if (variant === 'root') paths.push('package.json');
  const tree = blobs(commit, paths);
  const files = new Map();
  for (const [path, file] of tree) {
    if (path.startsWith(prefix)) files.set(path.slice(prefix.length), file);
  }
  for (const name of notices) {
    const file = tree.get(`${module}/${name}`);
    assert(file && !files.has(name), `Missing or duplicate Markdown+ notice: ${name}`);
    files.set(name, file);
  }
  if (markdown) selectMarkdown(files, prefix, variant, tree.get('package.json'));
  mkdirSync(target);
  for (const [name, { bytes, mode }] of files) {
    const path = join(target, name);
    mkdirSync(dirname(path), { recursive: true });
    write(path, bytes, mode);
  }
}

function selectMarkdown(files, prefix, variant, rootPackage) {
  const pkg = JSON.parse(files.get('package.json').bytes);
  const all = pkg.chord.plugins;
  const declared = [...files.keys()].filter(name => name.endsWith('/plugin.json'));
  // Keep historical split packages reproducible for rollback, not arbitrary intermediate sets.
  const bundled = Array.isArray(all) && all.length === 2;
  const count = bundled ? 2 : 9;
  assert(Array.isArray(all) && all.length === count && new Set(all).size === count && all.includes('glossary') &&
    declared.length === count && all.every(dir => declared.includes(`${dir}/plugin.json`)),
    'Expected Markdown+ and glossary, or the historical nine-plugin package');
  if (bundled) {
    assert(all.includes('core'), 'Missing Markdown+ core');
    const core = JSON.parse(files.get('core/plugin.json').bytes);
    assert.equal(core.name, 'edic.markdown');
    // Pi checks a single-plugin package against that plugin's metadata.
    assert.equal(core.version, pkg.version, 'Markdown+ core and package versions must match');
    assert.equal(core.description, pkg.description, 'Markdown+ core and package descriptions must match');
  }
  assert.equal(JSON.parse(files.get('glossary/plugin.json').bytes).name, 'edic.glossary');
  if (variant === 'root') {
    const root = JSON.parse(rootPackage.bytes).chord.plugins;
    const expected = all.filter(dir => dir !== 'glossary').map(dir => prefix + dir);
    assert(Array.isArray(root) && root.length === expected.length && new Set(root).size === expected.length &&
      expected.every(dir => root.includes(dir)), bundled ? 'Expected only Markdown+ core at the root' : 'Expected exactly eight root plugins without glossary');
    for (const name of files.keys()) if (name.startsWith('glossary/')) files.delete(name);
    pkg.chord.plugins = root.map(dir => dir.slice(prefix.length));
  }
  const glossary = /^\.\/glossary(?:\/|$)/;
  for (const [key, value] of Object.entries(pkg.exports)) {
    assert(typeof value === 'string', `Unsupported Markdown+ export: ${key}`);
    if (variant === 'root' && (glossary.test(key) || glossary.test(value))) delete pkg.exports[key];
    else assert(value.startsWith('./') && files.has(value.slice(2)), `Missing Markdown+ export: ${value}`);
  }
  if (variant === 'root') files.get('package.json').bytes = json(pkg, '\t');
}

function inventory(root) {
  const files = new Map();
  function visit(dir) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (lstatSync(path).isDirectory()) visit(path);
      else files.set(relative(root, path).split(sep).join('/'), sha(read(path)));
    }
  }
  assert(lstatSync(root).isDirectory(), 'Expected a source directory');
  visit(root);
  return Object.fromEntries([...files.keys()].sort().map(name => [name, files.get(name)]));
}

function manifest(module, commit, variant, source, files) {
  assert(Object.hasOwn(variants, module) && variants[module].includes(variant), 'Invalid module or variant');
  assert(typeof commit === 'string' && commitId.test(commit), 'Invalid commit');
  function metadata(file) {
    assert(Object.hasOwn(files, file), `Missing or invalid manifest path: ${file}`);
    const data = JSON.parse(read(join(source, file)));
    for (const key of ['name', 'version']) {
      assert(typeof data[key] === 'string' && data[key].trim(), `Invalid ${key}: ${file}`);
    }
    return data;
  }
  const { name, version, chord } = metadata('package.json');
  const dirs = chord?.plugins ?? ['.'];
  assert(Array.isArray(dirs) && dirs.length, 'Invalid chord.plugins');
  const plugins = dirs.map(dir => {
    assert(typeof dir === 'string', 'Invalid plugin path');
    const { name, version, requires = [] } = metadata(dir === '.' ? 'plugin.json' : `${dir}/plugin.json`);
    assert(Array.isArray(requires) && requires.every(id => typeof id === 'string'), `Invalid requires: ${name}`);
    return { name, version, requires };
  });
  assert(new Set(plugins.map(p => p.name)).size === plugins.length, 'Duplicate plugin ID');
  if (variant === 'root') {
    assert(!plugins.some(p => p.name === 'edic.glossary' || p.requires.includes('edic.glossary')),
      'Unexpected glossary plugin or dependency');
  }
  const treeSha256 = sha(JSON.stringify(Object.entries(files)));
  return { module, commit, variant, package: { name, version }, plugins, files, treeSha256 };
}

function build(module, commit, output, ...options) {
  assert(Object.hasOwn(variants, module) && output && !output.startsWith('--'), usage);
  let [variant] = variants[module];
  if (module === 'markdown-plus' && options.length === 1 && options[0] === '--all') variant = 'all';
  else if (module === 'roam-typography' && options.length === 2 && options[0] === '--fonts') variant = 'fonts';
  else assert(!options.length, usage);
  assert(commitId.test(commit) && git(['rev-parse', '--verify', `${commit}^{commit}`]).toString().trim() === commit,
    'Expected a full Git commit ID');
  assert.equal(git(['rev-parse', '--show-prefix']).toString(), '\n', 'Build from the repository root');
  const out = resolve(output);
  const parent = directory(dirname(out));
  for (const field of git(['worktree', 'list', '--porcelain', '-z']).toString().split('\0')) {
    if (field.startsWith('worktree ')) outside(field.slice(9), parent);
  }
  const old = variant === 'fonts' && directory(options[1]);
  if (old) outside(old, parent);
  mkdirSync(out, { mode: 0o700 }); // Never clean up a pre-existing directory.
  try {
    const source = join(out, 'source');
    if (old) {
      const stage = join(out, 'stage');
      extract(module, commit, variant, stage);
      execFileSync(process.execPath, [join(stage, 'scripts/pack-upgrade.mjs'), old, source], {
        cwd: stage, env: {}, stdio: 'inherit',
      });
      rmSync(stage, { recursive: true });
    } else extract(module, commit, variant, source);
    const data = manifest(module, commit, variant, source, inventory(source));
    write(join(out, 'manifest.json'), json(data));
    return data;
  } catch (error) {
    rmSync(out, { recursive: true, force: true });
    throw error;
  }
}

function verify(release, candidate, ...rest) {
  assert(!rest.length, usage);
  const root = directory(release);
  const expected = JSON.parse(read(join(root, 'manifest.json')));
  const source = directory(candidate ?? join(root, 'source'));
  const files = inventory(source);
  const diff = [];
  for (const file of Object.keys(expected.files)) {
    if (!Object.hasOwn(files, file)) diff.push(`missing: ${file}`);
    else if (files[file] !== expected.files[file]) diff.push(`changed: ${file}`);
  }
  for (const file of Object.keys(files)) {
    if (!Object.hasOwn(expected.files, file)) diff.push(`extra: ${file}`);
  }
  if (diff.length) throw Error(diff.join('\n'));
  const data = manifest(expected.module, expected.commit, expected.variant, source, files);
  assert.deepEqual(data, expected, 'Inconsistent release manifest');
  return data;
}

try {
  const [, , command, ...args] = process.argv;
  if (command === '--help') console.log(usage);
  else {
    assert(command === 'build' || command === 'verify', usage);
    const data = command === 'build' ? build(...args) : verify(...args);
    console.log(`${command} OK ${data.module} ${data.variant} ${data.commit} ${data.treeSha256}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
