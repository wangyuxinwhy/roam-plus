// Check the exact archive approved in a preview. This script never publishes anything.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const slugs = {
  'markdown-plus': 'markdown', glossary: 'glossary', 'bash-plus': 'bash', 'roam-agy': 'antigravity',
  'roam-connect': 'connect', 'roam-exa': 'exa', 'roam-typography': 'typography',
};
const stable = /^(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})\.(0|[1-9]\d{0,14})$/;

export function candidate(manifest, bytes, { product, commit, approved }) {
  assert(Object.hasOwn(slugs, product) && manifest.module === product, 'Wrong product');
  assert(/^[a-f0-9]{40}$/.test(commit) && manifest.commit === commit, 'Wrong source commit');
  const { package: pkg, tarball, plugins } = manifest;
  const { name, version } = pkg;
  const slug = slugs[product];
  assert.equal(name, `@roam-plus/${slug}`);
  assert(stable.test(version) && plugins.length === 1 && plugins[0].version === version, 'Expected one stable plugin');
  assert.equal(tarball.filename, `roam-plus-${slug}-${version}.tgz`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  assert.equal(tarball.sha256, sha256);
  assert.equal(tarball.integrity, integrity);
  if (approved !== undefined) {
    assert.equal(approved, `${commit}:${sha256}`, 'Review the preview for this exact commit and package first');
    assert(!pkg.private && pkg.license === 'MIT', 'This candidate is not cleared for npm');
  }
  return { name, version, filename: tarball.filename, tag: `${slug}-v${version}`, sha256, integrity };
}

// Allow a retry after npm succeeded but GitHub archiving failed. Never replace a version or roll latest back.
export function registryState({ name, version, integrity }, metadata) {
  assert(metadata !== null, 'Package does not exist yet. Bootstrap the approved first version with an npm maintainer.');
  assert.equal(metadata.name, name);
  const current = metadata.versions[version];
  if (current) {
    assert.equal(current.dist.integrity, integrity, 'Version already published with different bytes');
    return 'identical';
  }
  const latest = metadata['dist-tags'].latest;
  assert(stable.test(latest), 'Review the nonstandard latest tag before publishing');
  const previous = latest.split('.').map(Number);
  const diff = version.split('.').map((v, i) => Number(v) - previous[i]).find(v => v !== 0);
  assert(diff > 0, 'Refusing to roll back latest');
  return 'new';
}

if (import.meta.main) {
  const [mode, dir] = process.argv.slice(2);
  const { PRODUCT: product, GITHUB_SHA: commit, APPROVAL: digest, GITHUB_OUTPUT: output } = process.env;
  assert(['preview', 'approve', 'before', 'after'].includes(mode));
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  const file = manifest.tarball.filename;
  assert(/^roam-plus-[a-z]+-[0-9.]+\.tgz$/.test(file));
  const info = candidate(manifest, readFileSync(join(dir, file)), {
    product, commit, approved: mode === 'preview' ? undefined : digest ?? '',
  });
  if (mode === 'before' || mode === 'after') {
    const response = await fetch(`https://registry.npmjs.org/${info.name.replace('/', '%2f')}`, {
      redirect: 'error', signal: AbortSignal.timeout(20000), headers: { 'cache-control': 'no-cache' },
    });
    assert(response.ok || response.status === 404, `Registry returned ${response.status}`);
    info.state = registryState(info, response.ok ? await response.json() : null);
    if (mode === 'after') assert.equal(info.state, 'identical', 'Not yet visible on npm. Retry after propagation.');
  }
  console.log(`${info.name}@${info.version} ${commit} sha256:${info.sha256} ${info.state ?? mode}`);
  for (const [key, value] of Object.entries(info)) appendFileSync(output, `${key}=${value}\n`);
}
