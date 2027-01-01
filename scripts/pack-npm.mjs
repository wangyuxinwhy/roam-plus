// One npm source per independently updatable product. Never run package code or publish.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';

// Reviewed Git paths only. Do not glob even the plugin directory: npm includes some files
// regardless of `files`. Revisit each allowlist when adding runtime imports or notices.
const common = ['plugin.json', 'plugin.ts', 'contract.ts', 'server.ts', 'worker.ts', 'web.tsx', 'README.md', 'CHANGELOG.md'];
// A shared source package, but two separate update boundaries. Keep relative imports
// intact: Glossary needs a few definitions and icons, not a second Markdown+ plugin.
const under = (dir, names) => names.split(' ').map(file => `${dir}/${file}`);
// Both packages carry the same registry declarations (answer-elements v2, answer-enhancements v1).
// Before repinning, test old reader + new Glossary AND new reader + old Glossary.
const shared = {
  'core/plugin.ts': '0f2213cf5bb3003e28427bfd2e478f40b7ef12fecea84baa874069218b5b0643',
  'core/contract.ts': 'e28f6e7e99da9ba41733d31179b9ee2a6fd002db3b00e1d531797f220d686e3c',
  'core/contract.web.ts': '278ce39ea8f76bd9cac3531b31f1fd613438fa51f0366cf8d408169e9821254d',
  'core/material/LICENSE': '58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd',
  'core/material/NOTICE': 'b8f78985e67374a31666c37546d1530368ed351b511b50e4c6935710fb696e5a',
  'core/material/provenance.json': '085721bd46f4f51bde1a7d1680a3111e5f2862ce21a6d86678ab8cbbf7f198f3',
  'THIRD_PARTY_NOTICES.md': '5052099b62de7e042bdfcf42d3a8c5c480ca7988377d0967151b48bf1955fc65',
};
const plotly = {
  'core/embed/vendor/plotly-LICENSE': '8c45d9eaf50c2f72dd9c7ab9ef440788ba58a3538484b5c51c1f17d5128752e7',
  'core/embed/vendor/plotly-THIRD-PARTY.txt': '718ac913ce5312425666f8b450875b04fb4d60dfc499904f398b13aff6d492e9',
  'core/embed/vendor/plotly-cartesian.min.js': 'cd05fbfe728f6c0c29ecc8a3503b9392986bcf1d9006c0e26e3d9fd110654165',
};
const markdown = {
  module: 'markdown-plus', peer: '1.12.0',
  license: '4658a189936ac7bf2e8d75c7c0b74b9ceeda4d5d04b6e3e8827d6700f6e3a4a9', // Markdown+ contributors
};
const products = {
  'markdown-plus': {
    ...markdown, dir: 'core', id: 'edic.markdown', slug: 'markdown', variant: 'root',
    reviewed: { ...shared, ...plotly },
    files: [
      ...under('core', 'plugin.json README.md server.ts web.tsx worker.ts plugin-texts.ts contract.worker.ts'),
      ...under('core', 'blocks.ts callout.module.css callout.ts inline.ts panel.module.css panel.tsx resize.ts schema.ts'),
      ...under('core/audio', 'player.module.css player.tsx spec.ts web.tsx'),
      ...under('core/embed', 'contract.web.ts embed.module.css figure.ts lifetime.ts path.ts plotly.module.css plotly.tsx'),
      ...under('core/embed', 'spec.ts vendor/plotly-cartesian.min.d.ts web.tsx workspace.module.css workspace.tsx'),
      ...under('core/image', 'diagram.module.css diagram.tsx drawing.ts overlay.module.css picture.module.css spec.ts web.tsx'),
      ...under('core/links', 'contract.web.ts links.module.css metadata.ts preview.tsx reader.ts spec.ts web.tsx'),
      ...under('core/links-feishu', 'resource.ts titles.ts web.tsx'),
      ...under('core/links-github', 'resource.ts titles.ts web.tsx'),
      ...under('core/thing', 'spec.ts thing.module.css web.tsx'),
    ],
  },
  glossary: {
    ...markdown, dir: 'glossary', id: 'edic.glossary', slug: 'glossary', variant: 'all', reviewed: shared,
    files: [
      ...under('glossary', 'plugin.json README.md plugin.ts server.ts web.tsx worker.ts contract.ts messages.ts'),
      ...under('glossary', 'book.module.css book.ts card.tsx links.ts live.tsx match.ts spec.ts v1.ts'),
    ],
  },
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
commit with stable x.y.z plugin versions. The output parent
must be an existing private directory outside all worktrees (no symlinks).
Produces one .tgz and manifest.json for review. No upload, installation or signing.`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(readFileSync(file));
const json = object => JSON.stringify(object, null, 2) + '\n';
const write = (file, bytes) => writeFileSync(file, bytes, { flag: 'wx' });
const host = '@earendil-works/pi-roam';

function markdownReadme(product, commit) {
  const link = `https://github.com/wangyuxinwhy/roam-plus/blob/${commit}/markdown-plus`;
  const glossary = product.dir === 'glossary';
  return `# Markdown+${glossary ? ' · Glossary' : ''}

**Trial for macOS Pi Roam 1.12.0, build 202612251826 only.** The owner must manually apply
both parts of the Transcript patch: the AnswerBody slot and its session/conversation scope.
Use Elanor Markdown 0.3.1. Installing this package does not patch Pi. An unpatched host or a different build is unsupported.
Read the [installation and upgrade restrictions](${link}/docs/installation.md) first.
Do not install duplicate plugin IDs or automatically replace a split installation.

${glossary ? 'Requires a separate, compatible, enabled Markdown+ (edic.markdown). Shared definitions are not a reader.' : 'Provides edic.markdown alone. Glossary (edic.glossary) is optional and installed separately.'}
Install and enable Markdown+ first; remove Glossary first. A plugin can appear loaded even if a
requirement is missing. Verify term lookup in an answer, not just the plugin status. The shared
registries are answer-elements v2 and answer-enhancements v1. Before releasing a change, test
both new Markdown+ with old Glossary and old Markdown+ with new Glossary.
See the [plugin guide](${product.dir}/README.md) and [changelog](${link}/CHANGELOG.md).

[MIT license](LICENSE) · [Module notices](THIRD_PARTY_NOTICES.md) ([original paths](${link}/THIRD_PARTY_NOTICES.md)).
Material Symbols: [license](core/material/LICENSE), [notice](core/material/NOTICE), [provenance](core/material/provenance.json).
${glossary ? 'The module notices also describe components not included in this add-on.' : 'Plotly: [license](core/embed/vendor/plotly-LICENSE), [third-party credits](core/embed/vendor/plotly-THIRD-PARTY.txt).'}
`;
}

function markdownLayout(source, product, pkg, plugin) {
  const glossary = product.dir === 'glossary';
  assert.deepEqual(pkg.chord.plugins, glossary ? ['core', 'glossary'] : ['core'], 'Expected consolidated Markdown+');
  assert.equal(source.plugins[0].name, 'edic.markdown');
  if (glossary) assert(plugin.requires.includes('edic.markdown'), 'Glossary requires Markdown+');
  for (const [file, digest] of Object.entries(product.reviewed)) {
    assert.equal(source.files[file], digest, `Missing or changed ${file}; review compatibility and notices`);
  }
  const files = ['core/symbols.tsx', ...Object.keys(product.reviewed), ...product.files];
  const exports = glossary ? { './contract': pkg.exports['./glossary'] } : pkg.exports;
  assert.equal(exports['./contract'], `./${product.dir}/contract.ts`);
  for (const path of Object.values(exports)) assert(files.includes(path.slice(2)), `Missing export: ${path}`);
  return {
    files, exports, directory: 'markdown-plus/plugin', chord: { plugins: [product.dir] },
    readme: markdownReadme(product, source.commit),
  };
}

function stage(root, source, product, name, dir) {
  const isMarkdown = source.module === 'markdown-plus';
  const base = join(root, product.dir);
  const pkg = read(join(isMarkdown ? root : base, 'package.json'));
  const { version, description } = read(join(base, 'plugin.json'));
  const plugin = source.plugins.find(p => p.name === product.id);
  assert(plugin && plugin.version === version, 'Expected the selected plugin');
  assert.equal(pkg.type, 'module');
  assert(!pkg.dependencies && !pkg.optionalDependencies, 'Review runtime dependencies');
  assert.equal(pkg.license, 'MIT');
  assert.equal(source.files.LICENSE, product.license, 'Missing or changed MIT notice; review attribution');
  assert.deepEqual(pkg.peerDependencies, { [host]: product.peer }, 'Review Pi Roam peer range');
  assert(/^(?:0|[1-9]\d{0,14})(?:\.(?:0|[1-9]\d{0,14})){2}$/.test(version), 'Expected a stable x.y.z version');
  assert(typeof description === 'string' && description.trim(), 'Missing plugin description');
  const layout = isMarkdown ? markdownLayout(source, product, pkg, plugin) : singleLayout(root, source, product, pkg);
  const metadata = {
    name, version, description, type: 'module', license: 'MIT', keywords: ['pi-roam-plugin'],
    repository: { type: 'git', url: 'git+https://github.com/wangyuxinwhy/roam-plus.git', directory: layout.directory },
    engines: { node: '>=26.15.1' }, peerDependencies: pkg.peerDependencies, exports: layout.exports, chord: layout.chord,
  };
  const generated = new Map([['package.json', json(metadata)]]);
  if (layout.readme) generated.set('README.md', layout.readme);
  const files = {};
  for (const path of [...generated.keys(), 'LICENSE', ...layout.files].sort()) {
    const from = path === 'LICENSE' || !layout.prefix ? path : `${layout.prefix}/${path}`;
    const bytes = generated.has(path) ? Buffer.from(generated.get(path)) : readFileSync(join(root, from));
    assert(bytes.length, `Empty file: ${path}`);
    files[path] = hash(bytes);
    if (!generated.has(path)) assert.equal(files[path], source.files[from], `Unexpected release file: ${from}`);
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    write(target, bytes);
    chmodSync(target, 0o644); // Stable archive modes even under a private umask.
  }
  return { metadata, files, plugins: [plugin] };
}

function singleLayout(root, source, product, pkg) {
  const { module, plugins } = source;
  assert.equal(plugins.length, 1, 'Expected just the selected plugin');
  assert.deepEqual(read(join(root, 'package.json')).chord?.plugins ?? ['.'], [product.dir], 'Unexpected plugin path');
  assert(!pkg.private && !pkg.chord, 'Review package structure');
  assert.deepEqual(pkg.exports, { './contract': './contract.ts' }, 'Review exported files');
  assert.equal(pkg.version, plugins[0].version, 'Plugin/package version mismatch');
  if (module === 'roam-agy') {
    const text = readFileSync(join(root, 'README.md'), 'utf8');
    assert(text.includes('Yoliani/pi-roam-stack') && text.includes('Rahularya01/pi-antigravity'), 'Missing upstream attribution');
  }
  const prefix = product.dir === '.' ? '' : product.dir;
  return { prefix, directory: prefix ? `${module}/${prefix}` : module, exports: pkg.exports, files: [...common, ...product.files] };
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
  const argsForRelease = ['build', product.module ?? module, commit, out];
  if (product.variant === 'all') argsForRelease.push('--all');
  execFileSync(process.execPath, [join(import.meta.dirname, 'release.mjs'), ...argsForRelease], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  try {
    const manifest = join(out, 'manifest.json');
    const source = read(manifest);
    assert.equal(source.variant, product.variant ?? 'git');
    const root = join(out, 'source');
    const work = join(out, 'work');
    const dir = join(work, 'package');
    const staged = stage(root, source, product, name, dir);
    const tarball = pack(out, work, dir, staged);
    const result = {
      module, commit, variant: source.variant, sourceTreeSha256: source.treeSha256,
      package: staged.metadata, plugins: staged.plugins, files: staged.files, tarball,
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
