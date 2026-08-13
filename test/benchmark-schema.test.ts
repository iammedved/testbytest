import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseRunRecord,
  parseRunRecordsJsonl,
  parseSuite,
} from '../scripts/benchmark/schema.mjs';

const suite = {
  schemaVersion: 1,
  suiteId: 'public-smoke',
  visibility: 'public',
  tasks: [
    {
      id: 'find-mcp-entry',
      category: 'navigation',
      prompt: 'Найди точку входа MCP 😀',
      expectedFiles: ['src/mcp/server.ts'],
      topK: 5,
    },
  ],
};

const record = {
  schemaVersion: 1,
  suiteId: 'public-smoke',
  runId: '2026-08-13-current-01',
  taskId: 'find-mcp-entry',
  mode: 'current-graft',
  returnedFiles: ['src/mcp/server.ts'],
  wallMs: 42,
  toolCalls: 1,
  inputTokens: null,
  outputTokens: null,
  errorCode: null,
};

function changed<T>(value: T, patch: Record<string, unknown>): T {
  return { ...(value as Record<string, unknown>), ...patch } as T;
}

test('accepts the closed public suite and all three benchmark modes', () => {
  assert.deepEqual(parseSuite(suite), suite);
  for (const mode of ['without-graft', 'current-graft', 'candidate-graft']) {
    assert.deepEqual(parseRunRecord(changed(record, { mode })), changed(record, { mode }));
  }
});

test('rejects unknown keys, duplicate task ids, invalid enums, and unsafe text bounds', () => {
  assert.throws(() => parseSuite(changed(suite, { extra: true })), /suite_unknown_keys/);
  assert.throws(() => parseRunRecord(changed(record, { extra: true })), /record_unknown_keys/);
  assert.throws(() => parseSuite(changed(suite, { tasks: [suite.tasks[0], suite.tasks[0]] })), /suite_duplicate_task/);
  assert.throws(() => parseSuite(changed(suite, { visibility: 'internal' })), /suite_visibility/);
  assert.throws(() => parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { category: 'backend' })] })), /task_category/);
  assert.throws(() => parseRunRecord(changed(record, { mode: 'grep' })), /record_mode/);
  assert.throws(() => parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { prompt: '   ' })] })), /task_prompt/);
  assert.throws(() => parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { prompt: '😀'.repeat(4097) })] })), /task_prompt/);
  assert.throws(() => parseSuite(changed(suite, { suiteId: 'x'.repeat(129) })), /suite_id/);
  assert.throws(() => parseRunRecord(changed(record, { errorCode: 'x'.repeat(129) })), /record_error_code/);
});

test('rejects non-normalized, secret-like, controlled, and duplicate repository paths without reflecting them', () => {
  const hostile = [
    'C:/private/file.ts', '/root/file.ts', '\\\\server\\share\\file.ts', 'src\\file.ts',
    '../file.ts', 'src/../file.ts', 'src//file.ts', './src/file.ts', 'src/./file.ts',
    'https://example.test/file.ts', 'src/secret/file.ts', 'src/secrets.ts', '.env',
    'keys/id_rsa', 'keys/id_rsa.pub', 'src/creden\u0000tials.ts',
  ];
  for (const path of hostile) {
    let error: unknown;
    try {
      parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { expectedFiles: [path] })] }));
    } catch (caught) {
      error = caught;
    }
    assert.ok(error instanceof Error, path);
    assert.match(error.message, /task_expected_path/);
    assert.equal(error.message.includes(path), false, path);
  }
  assert.throws(
    () => parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { expectedFiles: ['src/a.ts', 'src/a.ts'] })] })),
    /task_duplicate_expected_path/,
  );
  assert.throws(() => parseRunRecord(changed(record, { returnedFiles: ['src/a.ts', 'src/a.ts'] })), /record_duplicate_returned_path/);
  assert.throws(() => parseRunRecord(changed(record, { returnedFiles: ['src/private.key'] })), /record_returned_path/);
});

test('rejects non-finite, negative, fractional, and oversized counters', () => {
  for (const [field, values] of Object.entries({
    wallMs: [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 86_400_001],
    toolCalls: [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 10_001],
    inputTokens: [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1_000_000_001],
    outputTokens: [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1_000_000_001],
  })) {
    for (const value of values) {
      assert.throws(() => parseRunRecord(changed(record, { [field]: value })), new RegExp(`record_${field.replace(/[A-Z]/g, (x) => `_${x.toLowerCase()}`)}`));
    }
  }
  for (const topK of [0, 21, 1.5, Number.NaN]) {
    assert.throws(() => parseSuite(changed(suite, { tasks: [changed(suite.tasks[0], { topK })] })), /task_top_k/);
  }
});

test('parses strict JSONL and rejects malformed or mixed-suite records', () => {
  const second = changed(record, { runId: '2026-08-13-candidate-01', mode: 'candidate-graft' });
  assert.deepEqual(parseRunRecordsJsonl(`${JSON.stringify(record)}\r\n${JSON.stringify(second)}\n`), [record, second]);
  assert.throws(() => parseRunRecordsJsonl('{not json}\n'), /jsonl_malformed/);
  assert.throws(() => parseRunRecordsJsonl(`${JSON.stringify(record)}\n\n`), /jsonl_blank_line/);
  assert.throws(
    () => parseRunRecordsJsonl(`${JSON.stringify(record)}\n${JSON.stringify(changed(second, { suiteId: 'other-suite' }))}\n`),
    /jsonl_mixed_suite/,
  );
  assert.throws(() => parseRunRecordsJsonl(`${JSON.stringify(record)}\n`.repeat(3001)), /jsonl_too_many_records/);
});
