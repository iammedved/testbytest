import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, stringifyFrontmatter } from '../src/util/frontmatter.js';

test('frontmatter codec preserves data and body across a compatible round trip', () => {
  const source = '---\nslug: auth-service\nsources:\n  - path: auth.ts\n---\n# Auth\n';
  const parsed = parseFrontmatter(source);
  assert.deepEqual(parsed.data, { slug: 'auth-service', sources: [{ path: 'auth.ts' }] });
  assert.equal(parsed.content, '# Auth\n');
  assert.equal(stringifyFrontmatter(parsed.content, parsed.data), source);
});

test('parses an empty LF frontmatter block as empty metadata', () => {
  const parsed = parseFrontmatter('---\n---\nbody');

  assert.deepEqual(parsed.data, {});
  assert.equal(parsed.content, 'body');
});
