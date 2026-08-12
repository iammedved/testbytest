import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyNameStatus } from '../scripts/classify-upstream-sync.mjs';
test('classifier is deterministic and fails closed', () => {
  assert.deepEqual(classifyNameStatus(''), { risk: 'none', paths: [] });
  assert.equal(classifyNameStatus('M\0README.md\0').risk, 'low');
  assert.equal(classifyNameStatus('M\0src/a.ts\0').risk, 'medium');
  assert.equal(classifyNameStatus('M\0.github/workflows/ci.yml\0').risk, 'high');
  assert.equal(classifyNameStatus('M\0../escape\0').risk, 'high');
});
