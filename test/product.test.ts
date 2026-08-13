import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import packageJson from '../package.json' with { type: 'json' };
import { PRODUCT } from '../src/product.js';

const root = resolve(import.meta.dirname, '..');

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

test('public API documentation uses the community package identity', () => {
  const indexSource = readFileSync(resolve(root, 'src/index.ts'), 'utf8');
  assert.match(indexSource, /import \{ buildGraph, checkGraph \} from "@iammedved\/codex-graft"/);
  assert.match(indexSource, /await buildGraph\("\."\)/);
  assert.match(indexSource, /await checkGraph\("\."\)/);
  assert.match(indexSource, /export \{ buildGraph \} from "\.\/graph\/build\.js"/);
  assert.doesNotMatch(indexSource, /@nanonets\/graft/);
  assert.doesNotMatch(indexSource, /engine\.init/);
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
