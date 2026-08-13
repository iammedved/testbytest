import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSuite } from '../scripts/benchmark/evaluate.mjs';

const suite = {
  schemaVersion: 1,
  suiteId: 'private-crm',
  visibility: 'private',
  tasks: [
    { id: 'a', category: 'navigation', prompt: 'PRIVATE_PROMPT_A', expectedFiles: ['src/a.ts', 'src/shared.ts'], topK: 2 },
    { id: 'b', category: 'impact', prompt: 'PRIVATE_PROMPT_B', expectedFiles: ['src/b.ts'], topK: 2 },
    { id: 'c', category: 'frontend', prompt: 'PRIVATE_PROMPT_C', expectedFiles: ['src/c.ts'], topK: 2 },
  ],
};

const base = {
  schemaVersion: 1,
  suiteId: 'private-crm',
  runId: 'run-01',
  mode: 'current-graft',
  wallMs: 10,
  toolCalls: 1,
  inputTokens: 10,
  outputTokens: 5,
  errorCode: null,
};

const records = [
  { ...base, taskId: 'a', returnedFiles: ['src/a.ts', 'src/noise.ts'], wallMs: 10, toolCalls: 1, inputTokens: 10, outputTokens: 5 },
  { ...base, taskId: 'b', returnedFiles: ['src/noise.ts', 'src/b.ts'], wallMs: 20, toolCalls: 2, inputTokens: 20, outputTokens: 10 },
  { ...base, taskId: 'c', returnedFiles: [], wallMs: 30, toolCalls: 3, inputTokens: 30, outputTokens: 15, errorCode: 'tool_error' },
];

test('computes literal macro retrieval, timing, call, token, and failure metrics', () => {
  const report = evaluateSuite(suite, records);
  assert.deepEqual(report, {
    schemaVersion: 1,
    suiteId: 'private-crm',
    taskCount: 3,
    byMode: {
      'without-graft': {
        total: 3, completed: 0, failed: 0, missing: 3,
        recallAtK: 0, precisionAtK: 0, mrr: 0,
        wallMsP50: null, wallMsP95: null, meanToolCalls: null,
        inputTokens: null, outputTokens: null,
      },
      'current-graft': {
        total: 3, completed: 2, failed: 1, missing: 0,
        recallAtK: 0.5, precisionAtK: 1 / 3, mrr: 0.5,
        wallMsP50: 20, wallMsP95: 30, meanToolCalls: 2,
        inputTokens: 60, outputTokens: 30,
      },
      'candidate-graft': {
        total: 3, completed: 0, failed: 0, missing: 3,
        recallAtK: 0, precisionAtK: 0, mrr: 0,
        wallMsP50: null, wallMsP95: null, meanToolCalls: null,
        inputTokens: null, outputTokens: null,
      },
    },
  });
});

test('is stable under record order and makes aggregate output private by default', () => {
  const normal = evaluateSuite(suite, records);
  const reversed = evaluateSuite(suite, [...records].reverse());
  assert.deepEqual(reversed, normal);
  const encoded = JSON.stringify(normal);
  for (const secret of ['PRIVATE_PROMPT_A', 'src/a.ts', 'src/noise.ts', 'C:\\Users\\Krony\\suite.json', 'taskId', 'returnedFiles']) {
    assert.equal(encoded.includes(secret), false, secret);
  }
});

test('exposes only explicitly requested local task details and nulls partial token aggregates', () => {
  const partialTokens = records.map((entry, index) => index === 1 ? { ...entry, inputTokens: null, outputTokens: null } : entry);
  const aggregate = evaluateSuite(suite, partialTokens);
  assert.equal(aggregate.byMode['current-graft'].inputTokens, null);
  assert.equal(aggregate.byMode['current-graft'].outputTokens, null);

  const detailed = evaluateSuite(suite, partialTokens, { details: true });
  assert.deepEqual(detailed.details.byMode['current-graft'], [
    { taskId: 'a', status: 'completed', missingExpectedFiles: ['src/shared.ts'] },
    { taskId: 'b', status: 'completed', missingExpectedFiles: [] },
    { taskId: 'c', status: 'failed', missingExpectedFiles: ['src/c.ts'] },
  ]);
  assert.deepEqual(detailed.details.byMode['without-graft'], [
    { taskId: 'a', status: 'missing', missingExpectedFiles: ['src/a.ts', 'src/shared.ts'] },
    { taskId: 'b', status: 'missing', missingExpectedFiles: ['src/b.ts'] },
    { taskId: 'c', status: 'missing', missingExpectedFiles: ['src/c.ts'] },
  ]);
});

test('fails closed for duplicate, unknown, mixed-suite, and mixed-task records', () => {
  assert.throws(() => evaluateSuite(suite, [records[0], records[0]]), /evaluate_duplicate_record/);
  assert.throws(() => evaluateSuite(suite, [{ ...records[0], suiteId: 'other-suite' }]), /evaluate_suite_mismatch/);
  assert.throws(() => evaluateSuite(suite, [{ ...records[0], taskId: 'unknown' }]), /evaluate_unknown_task/);
  assert.throws(() => evaluateSuite(suite, [records[0], { ...records[1], runId: 'run-02' }]), /evaluate_mixed_run/);
});

test('rejects accessor and hidden evaluator options with a safe fixed error', () => {
  const accessor = {} as { details?: boolean };
  Object.defineProperty(accessor, 'details', { enumerable: true, get() { throw new Error('PRIVATE_OPTIONS_LEAK'); } });
  let error: unknown;
  try {
    evaluateSuite(suite, records, accessor);
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof Error);
  assert.match(error.message, /evaluate_options/);
  assert.equal(error.message.includes('PRIVATE_OPTIONS_LEAK'), false);

  const hidden = { details: false };
  Object.defineProperty(hidden, 'unexpectedSecret', { value: true, enumerable: false });
  assert.throws(() => evaluateSuite(suite, records, hidden), /evaluate_options/);

  const hostileRecords = [...records];
  Object.defineProperty(hostileRecords, 1, { enumerable: true, get() { throw new Error('PRIVATE_RECORDS_LEAK'); } });
  let recordsError: unknown;
  try {
    evaluateSuite(suite, hostileRecords);
  } catch (caught) {
    recordsError = caught;
  }
  assert.ok(recordsError instanceof Error);
  assert.match(recordsError.message, /benchmark_schema:evaluate_invalid_input/);
  assert.equal(recordsError.message.includes('PRIVATE_RECORDS_LEAK'), false);
});
