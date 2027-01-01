// One npm source per independently updatable product. Never run package code or publish.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';

// Reviewed Git paths only. Do not glob even the plugin directory: npm includes some files
// regardless of `files`. Revisit each allowlist when adding runtime imports or notices.
const common = ['plugin.json', 'plugin.ts', 'contract.ts', 'server.ts', 'worker.ts', 'web.tsx', 'README.md', 'CHANGELOG.md'];
const products = {
  'roam-agy': {
    dir: '.', id: 'edgardo.antigravity', slug: 'antigravity', peer: '^1.10.0',
    license: '34d68c63b9709bd956ab5fc77db760bb97926ee25c1d49da7930f8c114558655', // Edgardo Yoliani
    files: [
      'ARCHITECTURE.md', 'OPERATIONS.md', 'messages.ts', 'policy.ts', 'provider-server.ts',
      'settings.module.css', 'settings.tsx', 'agy/acp.ts', 'agy/bridge.ts', 'agy/config.ts',
      'agy/continuation.ts', 'agy/model.ts', 'agy/profile.ts', 'agy/provider.ts', 'agy/proxy.ts',
      'agy/session.ts', 'agy/transcript.ts',
    ],
  },
  'roam-connect': {
    dir: 'plugins/pi-roam-connect', id: 'edic.roam.connect', slug: 'connect', peer: '1.12.0',
    license: '193e99f82a5b43da7d842687457a0b863863c79a2a3120e5c52811d7f1a5853b', // wangyuxinwhy
    files: [
      'discovery.ts', 'privacy.ts', 'docs/bootstrap.md', 'docs/discovery.md', 'docs/examples.md',
      'docs/operations.md', 'docs/permissions.md', 'docs/programming.md',
    ],
  },
};
const usage = `Usage: node scripts/pack-npm.mjs <${Object.keys(products).join('|')}> <full-commit-id> <new-directory> [--scope @roam-plus]
Run at the repository root with Node >=26.15.1, Git, npm and tar. Use a reviewed
commit with matching stable x.y.z package and plugin versions. The output parent
must be an existing private directory outside all worktrees (no symlinks).
Produces one .tgz and manifest.json for review. No upload, installation or signing.`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(readFileSync(file));
const json = object => JSON.stringify(object, null, 2) + '\n';
const write = (file, bytes) => writeFileSync(file, bytes, { flag: 'wx' });
const host = '@earendil-works/pi-roam';

function stage(root, source, product, name, dir) {
  const { module, plugins } = source;
  const base = join(root, product.dir);
  const pkg = read(join(base, 'package.json'));
  const { version, description } = read(join(base, 'plugin.json'));
  assert(plugins.length === 1 && plugins[0].name === product.id, 'Expected just the selected plugin');
  assert.deepEqual(read(join(root, 'package.json')).chord?.plugins ?? ['.'], [product.dir], 'Unexpected plugin path');
  assert.equal(pkg.type, 'module');
  assert(!pkg.private && !pkg.chord && !pkg.dependencies && !pkg.optionalDependencies,
    'Review package structure and dependencies');
  assert.equal(pkg.license, 'MIT');
  assert.equal(source.files.LICENSE, product.license, 'Missing or changed MIT notice; review attribution');
  assert.deepEqual(pkg.peerDependencies, { [host]: product.peer }, 'Review Pi Roam peer range');
  assert.deepEqual(pkg.exports, { './contract': './contract.ts' }, 'Review exported files');
  assert.equal(pkg.version, version, 'Plugin/package version mismatch');
  assert(/^(?:0|[1-9]\d{0,14})(?:\.(?:0|[1-9]\d{0,14})){2}$/.test(version), 'Expected a stable x.y.z version');
  assert(typeof description === 'string' && description.trim(), 'Missing plugin description');
  if (module === 'roam-agy') {
    const text = readFileSync(join(base, 'README.md'), 'utf8');
    assert(text.includes('Yoliani/pi-roam-stack') && text.includes('Rahularya01/pi-antigravity'), 'Missing upstream attribution');
  }
  const directory = product.dir === '.' ? module : `${module}/${product.dir}`;
  const metadata = {
    name, version, description, type: 'module', license: 'MIT', keywords: ['pi-roam-plugin'],
    repository: { type: 'git', url: 'git+https://github.com/wangyuxinwhy/roam-plus.git', directory },
    engines: { node: '>=26.15.1' }, peerDependencies: pkg.peerDependencies, exports: pkg.exports,
  };
  const files = {};
  for (const path of ['package.json', 'LICENSE', ...common, ...product.files].sort()) {
    const from = path === 'LICENSE' || product.dir === '.' ? path : `${product.dir}/${path}`;
    const bytes = path === 'package.json' ? Buffer.from(json(metadata)) : readFileSync(join(root, from));
    assert(bytes.length, `Empty file: ${path}`);
    files[path] = hash(bytes);
    if (path !== 'package.json') assert.equal(files[path], source.files[from], `Unexpected release file: ${from}`);
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    write(target, bytes);
    chmodSync(target, 0o644); // Stable archive modes even under a private umask.
  }
  return { metadata, files };
}

function pack(out, work, dir, { metadata, files }) {
  // Neither the caller's npm config/cache nor a source's .npmrc belongs in this build.
  const env = {
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter), HOME: work, TMPDIR: work,
    npm_config_userconfig: join(work, 'user.npmrc'), npm_config_globalconfig: join(work, 'global.npmrc'),
    npm_config_cache: join(work, 'cache'), npm_config_update_notifier: 'false',
  };
  const options = { cwd: dir, env, maxBuffer: 32 * 1024 * 1024 };
  // Only the standalone staging directory, never the module's development workspace.
  const reports = JSON.parse(execFileSync('npm', [
    'pack', '--offline', '--ignore-scripts', '--workspaces=false', '--json', '--pack-destination', out,
  ], options));
  const { name, version } = metadata;
  const filename = `${name.slice(1).replace('/', '-')}-${version}.tgz`;
  assert.equal(reports.length, 1);
  assert.equal(reports[0].filename, filename);
  const archive = join(out, filename);
  const tgz = readFileSync(archive);
  const integrity = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
  assert.equal(reports[0].integrity, integrity);
  // Read back every archive member without extracting into a filesystem or running it.
  const tar = (...args) => execFileSync('tar', args, options);
  const names = tar('-tzf', archive).toString().trimEnd().split('\n');
  assert.deepEqual(names.sort(), Object.keys(files).map(path => `package/${path}`), 'Unexpected npm tarball contents');
  for (const [path, digest] of Object.entries(files)) {
    assert.equal(hash(tar('-xOzf', archive, `package/${path}`)), digest, `Packed bytes changed: ${path}`);
  }
  return { filename, size: tgz.length, sha256: hash(tgz), integrity };
}

function build(module, commit, output, ...args) {
  assert(Object.hasOwn(products, module) && output && !output.startsWith('--'), usage);
  assert(!args.length || (args.length === 2 && args[0] === '--scope'), usage);
  const scope = args[1] ?? '@roam-plus';
  const product = products[module];
  const name = `${scope}/${product.slug}`;
  assert(/^@[a-z0-9][a-z0-9._-]*$/.test(scope) && name.length <= 214, 'Expected a lowercase npm scope like @roam-plus');
  const out = resolve(output);
  // release owns path and commit validation. Only clean up once it created a NEW private directory.
  execFileSync(process.execPath, [join(import.meta.dirname, 'release.mjs'), 'build', module, commit, out], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  try {
    const manifest = join(out, 'manifest.json');
    const source = read(manifest);
    assert.equal(source.variant, 'git');
    const root = join(out, 'source');
    const work = join(out, 'work');
    const dir = join(work, 'package');
    const staged = stage(root, source, product, name, dir);
    const tarball = pack(out, work, dir, staged);
    const result = {
      module, commit, variant: source.variant, sourceTreeSha256: source.treeSha256,
      package: staged.metadata, plugins: source.plugins, files: staged.files, tarball,
    };
    rmSync(work, { recursive: true });
    rmSync(root, { recursive: true });
    rmSync(manifest);
    write(manifest, json(result));
    return result;
  } catch (error) {
    rmSync(out, { recursive: true, force: true });
    throw error;
  }
}

try {
  const args = process.argv.slice(2);
  if (args[0] === '--help') console.log(usage);
  else {
    const { package: pkg, commit, tarball } = build(...args);
    console.log(`pack OK ${pkg.name}@${pkg.version} ${commit} ${tarball.filename} ${tarball.sha256}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
