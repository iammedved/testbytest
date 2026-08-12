import { test } from 'node:test';
import assert from 'node:assert/strict';
import packageJson from '../package.json' with { type: 'json' };
import { PRODUCT } from '../src/product.js';

test('product metadata identifies the independent unofficial community distribution', () => {
  assert.equal(PRODUCT.displayName, 'Graft Bridge for Codex — Community');
  assert.equal(PRODUCT.isOfficial, false);
  assert.match(PRODUCT.affiliationNotice, /not affiliated|unofficial/i);
  assert.equal(PRODUCT.repository.url, 'https://github.com/iammedved/testbytest.git');
  assert.deepEqual(PRODUCT.cliAliases, ['graft', 'codex-graft']);
});

test('package metadata exposes the community package and both compatible CLI aliases', () => {
  assert.equal(packageJson.name, PRODUCT.packageName);
  assert.equal(packageJson.version, PRODUCT.version);
  assert.equal(packageJson.repository.url, 'git+https://github.com/iammedved/testbytest.git');
  assert.deepEqual(packageJson.bin, {
    graft: 'dist/cli.js',
    'codex-graft': 'dist/cli.js',
  });
});

test('product metadata records the immutable upstream compatibility baseline', () => {
  assert.deepEqual(PRODUCT.upstream, {
    name: 'NanoNets/Graft',
    version: '0.10.0',
    commit: 'fecbd71425347eee188137385b7d106e2bfd634a',
  });
  assert.equal(Object.isFrozen(PRODUCT), true);
  assert.equal(Object.isFrozen(PRODUCT.upstream), true);
});
