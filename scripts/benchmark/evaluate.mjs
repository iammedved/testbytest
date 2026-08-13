import { BenchmarkSchemaError, parseRunRecord, parseSuite } from './schema.mjs';

const MODES = ['without-graft', 'current-graft', 'candidate-graft'];

function fail(code) {
  throw new BenchmarkSchemaError(code);
}

function nearestRank(values, percentile) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)];
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values) {
  return values.length === 0 ? null : sum(values) / values.length;
}

function parseOptions(options) {
  if (options === undefined) return { details: false };
  try {
    if (
      options === null || typeof options !== 'object' || Array.isArray(options) ||
      Object.getPrototypeOf(options) !== Object.prototype
    ) fail('evaluate_options');
    const keys = Reflect.ownKeys(options);
    if (keys.length !== 1 || keys[0] !== 'details') fail('evaluate_options');
    const descriptor = Object.getOwnPropertyDescriptor(options, 'details');
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'boolean') {
      fail('evaluate_options');
    }
    return { details: descriptor.value };
  } catch (error) {
    if (error instanceof BenchmarkSchemaError) throw error;
    fail('evaluate_options');
  }
}

function evaluateMode(tasks, records, includeDetails) {
  const byTask = new Map(records.map((record) => [record.taskId, record]));
  const recalls = [];
  const precisions = [];
  const reciprocalRanks = [];
  const details = [];
  let completed = 0;
  let failed = 0;

  for (const task of tasks) {
    const record = byTask.get(task.id);
    const status = record === undefined ? 'missing' : record.errorCode === null ? 'completed' : 'failed';
    if (status === 'completed') completed += 1;
    if (status === 'failed') failed += 1;
    const returned = status === 'completed' ? record.returnedFiles.slice(0, task.topK) : [];
    const expected = new Set(task.expectedFiles);
    const hits = returned.filter((path) => expected.has(path));
    recalls.push(hits.length / task.expectedFiles.length);
    precisions.push(hits.length / task.topK);
    const firstRank = returned.findIndex((path) => expected.has(path));
    reciprocalRanks.push(firstRank === -1 ? 0 : 1 / (firstRank + 1));
    if (includeDetails) {
      const returnedSet = new Set(returned);
      details.push({
        taskId: task.id,
        status,
        missingExpectedFiles: task.expectedFiles.filter((path) => !returnedSet.has(path)),
      });
    }
  }

  const allInputTokens = records.length > 0 && records.every((record) => record.inputTokens !== null);
  const allOutputTokens = records.length > 0 && records.every((record) => record.outputTokens !== null);
  const metrics = {
    total: tasks.length,
    completed,
    failed,
    missing: tasks.length - records.length,
    recallAtK: mean(recalls) ?? 0,
    precisionAtK: mean(precisions) ?? 0,
    mrr: mean(reciprocalRanks) ?? 0,
    wallMsP50: nearestRank(records.map((record) => record.wallMs), 0.5),
    wallMsP95: nearestRank(records.map((record) => record.wallMs), 0.95),
    meanToolCalls: mean(records.map((record) => record.toolCalls)),
    inputTokens: allInputTokens ? sum(records.map((record) => record.inputTokens)) : null,
    outputTokens: allOutputTokens ? sum(records.map((record) => record.outputTokens)) : null,
  };
  return includeDetails ? { metrics, details } : { metrics };
}

function evaluateSuiteValue(suiteValue, recordValues, optionsValue) {
  const suite = parseSuite(suiteValue);
  if (!Array.isArray(recordValues)) fail('evaluate_records');
  const records = recordValues.map(parseRunRecord);
  const options = parseOptions(optionsValue);
  const tasksById = new Map(suite.tasks.map((task) => [task.id, task]));
  const unique = new Set();
  for (const record of records) {
    if (record.suiteId !== suite.suiteId) fail('evaluate_suite_mismatch');
    if (!tasksById.has(record.taskId)) fail('evaluate_unknown_task');
    const key = `${record.mode}\u0000${record.taskId}`;
    if (unique.has(key)) fail('evaluate_duplicate_record');
    unique.add(key);
  }
  for (const mode of MODES) {
    if (new Set(records.filter((record) => record.mode === mode).map((record) => record.runId)).size > 1) {
      fail('evaluate_mixed_run');
    }
  }

  const byMode = {};
  const detailsByMode = {};
  for (const mode of MODES) {
    const modeRecords = records.filter((record) => record.mode === mode);
    const result = evaluateMode(suite.tasks, modeRecords, options.details);
    byMode[mode] = result.metrics;
    if (options.details) detailsByMode[mode] = result.details;
  }
  const report = { schemaVersion: 1, suiteId: suite.suiteId, taskCount: suite.tasks.length, byMode };
  if (options.details) report.details = { byMode: detailsByMode };
  return report;
}

export function evaluateSuite(suiteValue, recordValues, optionsValue) {
  try {
    return evaluateSuiteValue(suiteValue, recordValues, optionsValue);
  } catch (error) {
    if (error instanceof BenchmarkSchemaError) throw error;
    fail('evaluate_invalid_input');
  }
}
