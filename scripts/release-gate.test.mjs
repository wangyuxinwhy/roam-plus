import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { candidate, registryState } from './release-gate.mjs';

const bytes = Buffer.from('synthetic package');
const commit = 'a'.repeat(40);
const product = 'roam-exa';
const sha256 = createHash('sha256').update(bytes).digest('hex');
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const name = '@roam-plus/exa';
const version = '1.10.0';
const inputs = { product, commit, approved: `${commit}:${sha256}` };
const manifest = {
  module: product, commit, plugins: [{ version }], package: { name, version, license: 'MIT' },
  tarball: { sha256, integrity, filename: 'roam-plus-exa-1.10.0.tgz' },
};

test('approve one exact product and commit, not a private build or substituted file', () => {
  assert.equal(candidate(manifest, bytes, inputs).tag, 'exa-v1.10.0');
  for (const change of [{ product: 'glossary' }, { commit: 'b'.repeat(40) }, { approved: '' }, { approved: commit }]) {
    assert.throws(() => candidate(manifest, bytes, { ...inputs, ...change }));
  }
  assert.throws(() => candidate(manifest, Buffer.from('changed'), inputs));
  const next = 'b'.repeat(40);
  assert.throws(() => candidate({ ...manifest, commit: next }, bytes, { ...inputs, commit: next }), /Review/);
  for (const change of [{ private: true }, { license: 'UNLICENSED' }]) {
    const denied = { ...manifest, package: { ...manifest.package, ...change } };
    assert.doesNotThrow(() => candidate(denied, bytes, { product, commit }));
    assert.throws(() => candidate(denied, bytes, inputs));
  }
});

test('only publish a newer version, or resume an identical prior upload', () => {
  const info = candidate(manifest, bytes, inputs);
  const metadata = { name, 'dist-tags': { latest: '1.9.9' }, versions: {} };
  assert.throws(() => registryState(info, null), /Bootstrap/);
  assert.equal(registryState(info, metadata), 'new');
  for (const latest of ['1.10.1', '2.0.0', '1.11.0-beta']) {
    assert.throws(() => registryState(info, { ...metadata, 'dist-tags': { latest } }));
  }
  metadata.versions[version] = { dist: { integrity } };
  assert.equal(registryState(info, metadata), 'identical');
  assert.throws(() => registryState({ ...info, integrity: 'different' }, metadata));
});
