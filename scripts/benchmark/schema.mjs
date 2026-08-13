const CATEGORIES = new Set(['navigation', 'impact', 'frontend', 'ci-iac', 'desktop', 'migration', 'other']);
const MODES = new Set(['without-graft', 'current-graft', 'candidate-graft']);
const VISIBILITIES = new Set(['public', 'private']);
const IDENTIFIER = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,127})$/;
const ERROR_CODE = /^[a-z0-9](?:[a-z0-9_-]{0,127})$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;
const DRIVE_PATH = /^[A-Za-z]:/u;
const MAX_PROMPT_CODE_POINTS = 4096;
const MAX_PATH_CODE_POINTS = 512;
const MAX_TASKS = 1000;
const MAX_FILES = 100;
const MAX_WALL_MS = 86_400_000;
const MAX_TOOL_CALLS = 10_000;
const MAX_TOKENS = 1_000_000_000;
const MAX_JSONL_CODE_UNITS = 16 * 1024 * 1024;
const MAX_JSONL_RECORDS = 3000;

const SUITE_KEYS = ['schemaVersion', 'suiteId', 'visibility', 'tasks'];
const TASK_KEYS = ['id', 'category', 'prompt', 'expectedFiles', 'topK'];
const RECORD_KEYS = [
  'schemaVersion', 'suiteId', 'runId', 'taskId', 'mode', 'returnedFiles',
  'wallMs', 'toolCalls', 'inputTokens', 'outputTokens', 'errorCode',
];

const SECRET_SEGMENTS = new Set([
  '.aws', '.gnupg', '.ssh', 'credentials', 'credential', 'private-keys',
  'private_keys', 'secrets', 'secret', 'keys',
]);
const SECRET_BASENAMES = new Set([
  '.env', '.npmrc', '.pypirc', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519',
]);
const SECRET_EXTENSIONS = new Set(['.key', '.pem', '.p12', '.pfx', '.jks', '.keystore']);

export class BenchmarkSchemaError extends Error {
  constructor(code, identifier) {
    const safeIdentifier = typeof identifier === 'string' && IDENTIFIER.test(identifier) ? identifier : undefined;
    super(safeIdentifier ? `benchmark_schema:${code}:${safeIdentifier}` : `benchmark_schema:${code}`);
    this.name = 'BenchmarkSchemaError';
    this.code = code;
    this.identifier = safeIdentifier;
  }
}

function fail(code, identifier) {
  throw new BenchmarkSchemaError(code, identifier);
}

function safely(code, operation) {
  try {
    return operation();
  } catch (error) {
    if (error instanceof BenchmarkSchemaError) throw error;
    fail(code);
  }
}

function assertObject(value, code) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(code);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(code);
  return value;
}

function assertKeys(value, keys, code, identifier) {
  const ownKeys = Reflect.ownKeys(value);
  if (ownKeys.some((key) => typeof key !== 'string')) fail(code, identifier);
  const actual = ownKeys.sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) fail(code, identifier);
  for (const key of actual) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail(code, identifier);
  }
}

function isWellFormed(value) {
  return typeof value.isWellFormed === 'function' ? value.isWellFormed() : !/(?:[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF])/u.test(value);
}

function codePointLength(value) {
  return [...value].length;
}

function parseIdentifier(value, code) {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) fail(code);
  return value;
}

function parsePrompt(value, identifier) {
  if (
    typeof value !== 'string' || value.trim().length === 0 || CONTROL.test(value) ||
    !isWellFormed(value) || codePointLength(value) > MAX_PROMPT_CODE_POINTS
  ) fail('task_prompt', identifier);
  return value;
}

function isSecretPath(segments) {
  const lowered = segments.map((segment) => segment.toLowerCase());
  if (lowered.some((segment) => SECRET_SEGMENTS.has(segment))) return true;
  const basename = lowered.at(-1);
  if (
    SECRET_BASENAMES.has(basename) || basename.startsWith('.env.') ||
    /^(?:secrets?|credentials?)(?:\.[a-z0-9-]+)?$/u.test(basename) ||
    /^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)\.pub$/u.test(basename)
  ) return true;
  return [...SECRET_EXTENSIONS].some((extension) => basename.endsWith(extension));
}

function parseRepositoryPath(value, code, identifier) {
  if (
    typeof value !== 'string' || value.length === 0 || value.length !== value.trim().length ||
    CONTROL.test(value) || !isWellFormed(value) || codePointLength(value) > MAX_PATH_CODE_POINTS ||
    value.includes('\\') || value.startsWith('/') || value.startsWith('//') || DRIVE_PATH.test(value) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value)
  ) fail(code, identifier);
  const segments = value.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) fail(code, identifier);
  if (isSecretPath(segments)) fail(code, identifier);
  return value;
}

function parsePathList(value, options) {
  if (!Array.isArray(value) || value.length < options.minimum || value.length > MAX_FILES) fail(options.code, options.identifier);
  const parsed = value.map((path) => parseRepositoryPath(path, options.pathCode, options.identifier));
  if (new Set(parsed).size !== parsed.length) fail(options.duplicateCode, options.identifier);
  return parsed;
}

function parseInteger(value, maximum, code, identifier, nullable = false) {
  if (nullable && value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) fail(code, identifier);
  return value;
}

function parseTask(value) {
  const task = assertObject(value, 'task_object');
  assertKeys(task, TASK_KEYS, 'task_unknown_keys');
  const id = parseIdentifier(task.id, 'task_id');
  if (!CATEGORIES.has(task.category)) fail('task_category', id);
  const prompt = parsePrompt(task.prompt, id);
  const expectedFiles = parsePathList(task.expectedFiles, {
    minimum: 1, code: 'task_expected_files', pathCode: 'task_expected_path',
    duplicateCode: 'task_duplicate_expected_path', identifier: id,
  });
  if (!Number.isSafeInteger(task.topK) || task.topK < 1 || task.topK > 20) fail('task_top_k', id);
  return { id, category: task.category, prompt, expectedFiles, topK: task.topK };
}

function parseSuiteValue(value) {
  const suite = assertObject(value, 'suite_object');
  assertKeys(suite, SUITE_KEYS, 'suite_unknown_keys');
  const identifier = typeof suite.suiteId === 'string' && IDENTIFIER.test(suite.suiteId) ? suite.suiteId : undefined;
  if (suite.schemaVersion !== 1) fail('suite_schema_version', identifier);
  const suiteId = parseIdentifier(suite.suiteId, 'suite_id');
  if (!VISIBILITIES.has(suite.visibility)) fail('suite_visibility', suiteId);
  if (!Array.isArray(suite.tasks) || suite.tasks.length < 1 || suite.tasks.length > MAX_TASKS) fail('suite_tasks', suiteId);
  const tasks = suite.tasks.map(parseTask);
  if (new Set(tasks.map((task) => task.id)).size !== tasks.length) fail('suite_duplicate_task', suiteId);
  return { schemaVersion: 1, suiteId, visibility: suite.visibility, tasks };
}

export function parseSuite(value) {
  return safely('suite_invalid_input', () => parseSuiteValue(value));
}

function parseRunRecordValue(value) {
  const record = assertObject(value, 'record_object');
  assertKeys(record, RECORD_KEYS, 'record_unknown_keys');
  const identifier = typeof record.taskId === 'string' && IDENTIFIER.test(record.taskId) ? record.taskId : undefined;
  if (record.schemaVersion !== 1) fail('record_schema_version', identifier);
  const suiteId = parseIdentifier(record.suiteId, 'record_suite_id');
  const runId = parseIdentifier(record.runId, 'record_run_id');
  const taskId = parseIdentifier(record.taskId, 'record_task_id');
  if (!MODES.has(record.mode)) fail('record_mode', taskId);
  const returnedFiles = parsePathList(record.returnedFiles, {
    minimum: 0, code: 'record_returned_files', pathCode: 'record_returned_path',
    duplicateCode: 'record_duplicate_returned_path', identifier: taskId,
  });
  const wallMs = parseInteger(record.wallMs, MAX_WALL_MS, 'record_wall_ms', taskId);
  const toolCalls = parseInteger(record.toolCalls, MAX_TOOL_CALLS, 'record_tool_calls', taskId);
  const inputTokens = parseInteger(record.inputTokens, MAX_TOKENS, 'record_input_tokens', taskId, true);
  const outputTokens = parseInteger(record.outputTokens, MAX_TOKENS, 'record_output_tokens', taskId, true);
  if (record.errorCode !== null && (typeof record.errorCode !== 'string' || !ERROR_CODE.test(record.errorCode))) {
    fail('record_error_code', taskId);
  }
  return {
    schemaVersion: 1, suiteId, runId, taskId, mode: record.mode, returnedFiles,
    wallMs, toolCalls, inputTokens, outputTokens, errorCode: record.errorCode,
  };
}

export function parseRunRecord(value) {
  return safely('record_invalid_input', () => parseRunRecordValue(value));
}

export function parseRunRecordsJsonl(value) {
  if (typeof value !== 'string' || value.length === 0) fail('jsonl_empty');
  if (value.length > MAX_JSONL_CODE_UNITS) fail('jsonl_too_large');
  const lines = value.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length === 0) fail('jsonl_empty');
  if (lines.length > MAX_JSONL_RECORDS) fail('jsonl_too_many_records');
  const records = [];
  for (const lineWithCarriageReturn of lines) {
    const line = lineWithCarriageReturn.endsWith('\r') ? lineWithCarriageReturn.slice(0, -1) : lineWithCarriageReturn;
    if (line.length === 0) fail('jsonl_blank_line');
    let raw;
    try {
      raw = JSON.parse(line);
    } catch {
      fail('jsonl_malformed');
    }
    records.push(parseRunRecord(raw));
  }
  const suiteIds = new Set(records.map((record) => record.suiteId));
  if (suiteIds.size !== 1) fail('jsonl_mixed_suite');
  return records;
}

export const benchmarkSchemaLimits = Object.freeze({
  maxPromptCodePoints: MAX_PROMPT_CODE_POINTS,
  maxPathCodePoints: MAX_PATH_CODE_POINTS,
  maxTasks: MAX_TASKS,
  maxFiles: MAX_FILES,
  maxWallMs: MAX_WALL_MS,
  maxToolCalls: MAX_TOOL_CALLS,
  maxTokens: MAX_TOKENS,
  maxJsonlCodeUnits: MAX_JSONL_CODE_UNITS,
  maxJsonlRecords: MAX_JSONL_RECORDS,
});
