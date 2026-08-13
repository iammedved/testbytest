#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, parse as parsePath, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluateSuite } from './evaluate.mjs';
import { BenchmarkSchemaError, parseRunRecord, parseRunRecordsJsonl, parseSuite } from './schema.mjs';

const MAX_INPUT_BYTES = 16 * 1024 * 1024;
const MAX_ASK_BYTES = 4 * 1024 * 1024;
const ASK_TIMEOUT_MS = 30_000;
const ROOT_ASK_KEYS = new Set(['query', 'mode', 'subject', 'hits', 'note', 'saved', 'coverage', 'coverageStrong', 'scopes']);
const HIT_KEYS = new Set(['kind', 'title', 'pointer', 'snippet', 'relation', 'related', 'score', 'code', 'scope']);

class BenchmarkCliError extends Error {
  constructor(code) {
    super(`benchmark_cli:${code}`);
    this.name = 'BenchmarkCliError';
    this.code = code;
  }
}

function fail(code) {
  throw new BenchmarkCliError(code);
}

function parseFlags(tokens, allowedValue, allowedBoolean) {
  const values = {};
  const booleans = new Set();
  for (let index = 0; index < tokens.length; index += 1) {
    const flag = tokens[index];
    if (allowedBoolean.has(flag)) {
      if (booleans.has(flag)) fail('duplicate_flag');
      booleans.add(flag);
      continue;
    }
    if (!allowedValue.has(flag) || index + 1 >= tokens.length || tokens[index + 1].startsWith('--')) fail('arguments');
    if (Object.hasOwn(values, flag)) fail('duplicate_flag');
    values[flag] = tokens[index + 1];
    index += 1;
  }
  return { values, booleans };
}

function required(values, flag) {
  if (!Object.hasOwn(values, flag)) fail('missing_argument');
  return values[flag];
}

function assertNoLinkAncestry(path) {
  if (process.platform === 'win32' && /^(?:[\\/]{2}|\\\\\?\\)/u.test(path)) fail('path_remote');
  const absolute = resolve(path);
  const { root } = parsePath(absolute);
  let current = root;
  for (const segment of absolute.slice(root.length).split(/[\\/]/u).filter(Boolean)) {
    current = resolve(current, segment);
    if (!existsSync(current)) continue;
    const info = lstatSync(current);
    if (info.isSymbolicLink()) fail('path_reparse');
  }
  return absolute;
}

function regularFile(path) {
  const absolute = assertNoLinkAncestry(path);
  if (!existsSync(absolute) || !lstatSync(absolute).isFile()) fail('input_file');
  if (statSync(absolute).size > MAX_INPUT_BYTES) fail('input_too_large');
  return absolute;
}

function directory(path, mustBeAbsolute = false) {
  if (mustBeAbsolute && !isAbsolute(path)) fail('absolute_path_required');
  const absolute = assertNoLinkAncestry(path);
  if (!existsSync(absolute) || !lstatSync(absolute).isDirectory()) fail('input_directory');
  return absolute;
}

function readJson(path) {
  const file = regularFile(path);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    fail('json_invalid');
  }
}

function readJsonl(path) {
  const file = regularFile(path);
  return parseRunRecordsJsonl(readFileSync(file, 'utf8'));
}

export function atomicWrite(path, content, replace, operations = { rename: renameSync }) {
  const absolute = resolve(path);
  const parent = assertNoLinkAncestry(dirname(absolute));
  if (!existsSync(parent) || !lstatSync(parent).isDirectory()) fail('output_parent');
  if (existsSync(absolute)) {
    assertNoLinkAncestry(absolute);
    if (!lstatSync(absolute).isFile()) fail('output_file');
    if (!replace) fail('output_exists');
  }
  const suffix = `${process.pid}-${randomUUID()}`;
  const temporary = resolve(parent, `.${basename(absolute)}.tmp-${suffix}`);
  let descriptor;
  try {
    descriptor = openSync(temporary, 'wx', 0o600);
    writeFileSync(descriptor, content, 'utf8');
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    operations.rename(temporary, absolute);
  } catch (error) {
    if (descriptor !== undefined) {
      try { closeSync(descriptor); } catch { /* best effort */ }
    }
    if (error instanceof BenchmarkCliError) throw error;
    fail('output_write');
  } finally {
    try { if (existsSync(temporary)) rmSync(temporary, { force: true }); } catch { /* bounded cleanup */ }
  }
}

function git(repository, args) {
  const result = spawnSync('git', ['-C', repository, ...args], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { status: result.status, stdout: typeof result.stdout === 'string' ? result.stdout.trim() : '' };
}

function within(directory, candidate) {
  const from = resolve(directory);
  const to = resolve(candidate);
  const comparison = process.platform === 'win32' ? to.toLowerCase() : to;
  const prefix = `${process.platform === 'win32' ? from.toLowerCase() : from}${parsePath(from).root === from ? '' : '\\'}`;
  return comparison === (process.platform === 'win32' ? from.toLowerCase() : from) || comparison.startsWith(prefix) ||
    comparison.startsWith(`${process.platform === 'win32' ? from.toLowerCase() : from}/`);
}

function assertPrivateOutput(output, requiredRepository, code) {
  const absolute = assertNoLinkAncestry(output);
  const parent = dirname(absolute);
  const rootResult = git(requiredRepository ?? parent, ['rev-parse', '--show-toplevel']);
  if (rootResult.status !== 0 || !rootResult.stdout) fail(code);
  const repository = assertNoLinkAncestry(rootResult.stdout);
  if (requiredRepository && resolve(repository) !== resolve(requiredRepository)) fail(code);
  const privateRoot = resolve(repository, '.codex', 'graft-benchmark');
  if (!within(privateRoot, absolute) || absolute === privateRoot) fail(code);
  const repositoryRelative = relative(repository, absolute).replaceAll('\\', '/');
  if (git(repository, ['ls-files', '--error-unmatch', '--', repositoryRelative]).status === 0) fail(code);
  const ignored = git(repository, ['check-ignore', '-v', '--no-index', '--', repositoryRelative]);
  if (ignored.status !== 0 || !/(?:^|[\\/])\.git[\\/]info[\\/]exclude:/iu.test(ignored.stdout)) fail(code);
  return absolute;
}

function ownDataObject(value, allowed, code) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail(code);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== 'string' || !allowed.has(key))) fail(code);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) fail(code);
  }
  return value;
}

function returnedPaths(stdout) {
  if (typeof stdout !== 'string' || Buffer.byteLength(stdout, 'utf8') > MAX_ASK_BYTES) fail('ask_output');
  let value;
  try { value = JSON.parse(stdout); } catch { fail('ask_output'); }
  const result = ownDataObject(value, ROOT_ASK_KEYS, 'ask_output');
  if (!Array.isArray(result.hits) || result.hits.length > 100) fail('ask_output');
  const ordered = [];
  const seen = new Set();
  for (const rawHit of result.hits) {
    const hit = ownDataObject(rawHit, HIT_KEYS, 'ask_output');
    if (typeof hit.pointer !== 'string') fail('ask_output');
    const path = hit.pointer.replace(/:L\d+(?:-L\d+)?$/u, '');
    if (!seen.has(path)) { seen.add(path); ordered.push(path); }
  }
  return ordered;
}

function collectTask(task, suiteId, runId, mode, repository, graftCli) {
  const started = performance.now();
  const result = spawnSync(process.execPath, [
    graftCli, 'ask', task.prompt, repository, '--json', '--source', '-n', String(task.topK),
  ], {
    cwd: repository, encoding: 'utf8', timeout: ASK_TIMEOUT_MS, maxBuffer: MAX_ASK_BYTES,
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const wallMs = Math.min(86_400_000, Math.max(0, Math.round(performance.now() - started)));
  let returnedFiles = [];
  let errorCode = null;
  if (result.error?.code === 'ETIMEDOUT') errorCode = 'ask_timeout';
  else if (result.error || result.status !== 0) errorCode = 'ask_exit';
  else {
    try { returnedFiles = returnedPaths(result.stdout); } catch { errorCode = 'ask_output'; }
  }
  try {
    return parseRunRecord({
      schemaVersion: 1, suiteId, runId, taskId: task.id, mode, returnedFiles,
      wallMs, toolCalls: 1, inputTokens: null, outputTokens: null, errorCode,
    });
  } catch {
    return parseRunRecord({
      schemaVersion: 1, suiteId, runId, taskId: task.id, mode, returnedFiles: [],
      wallMs, toolCalls: 1, inputTokens: null, outputTokens: null, errorCode: 'ask_output',
    });
  }
}

function validateCommand(tokens) {
  const { values, booleans } = parseFlags(tokens, new Set(['--suite']), new Set());
  if (booleans.size !== 0) fail('arguments');
  const suite = parseSuite(readJson(required(values, '--suite')));
  process.stdout.write(`${JSON.stringify({ valid: true, schemaVersion: 1, suiteId: suite.suiteId, tasks: suite.tasks.length })}\n`);
}

function evaluateCommand(tokens) {
  const { values, booleans } = parseFlags(tokens, new Set(['--suite', '--runs', '--out']), new Set(['--details', '--replace']));
  const suite = parseSuite(readJson(required(values, '--suite')));
  const records = readJsonl(required(values, '--runs'));
  const details = booleans.has('--details');
  let output = Object.hasOwn(values, '--out') ? resolve(values['--out']) : undefined;
  if (details && !output) fail('details_require_output');
  if (booleans.has('--replace') && !output) fail('replace_requires_output');
  if (details) output = assertPrivateOutput(output, undefined, 'details_private_output');
  const report = evaluateSuite(suite, records, { details });
  const encoded = `${JSON.stringify(report, null, 2)}\n`;
  if (output) atomicWrite(output, encoded, booleans.has('--replace'));
  else process.stdout.write(encoded);
}

function collectCommand(tokens) {
  const { values, booleans } = parseFlags(tokens, new Set(['--suite', '--repo', '--mode', '--graft-cli', '--out', '--run-id']), new Set(['--replace']));
  const suite = parseSuite(readJson(required(values, '--suite')));
  const mode = required(values, '--mode');
  if (mode !== 'current-graft' && mode !== 'candidate-graft') fail('collector_mode');
  const repository = directory(required(values, '--repo'), true);
  const graftCliValue = required(values, '--graft-cli');
  if (!isAbsolute(graftCliValue)) fail('absolute_path_required');
  const graftCli = regularFile(graftCliValue);
  let output = resolve(required(values, '--out'));
  if (suite.visibility === 'private') output = assertPrivateOutput(output, repository, 'private_output');
  const runId = Object.hasOwn(values, '--run-id') ? values['--run-id'] : `${mode}-${Date.now()}-${randomUUID()}`;
  const records = suite.tasks.map((task) => collectTask(task, suite.suiteId, runId, mode, repository, graftCli));
  atomicWrite(output, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, booleans.has('--replace'));
  process.stdout.write(`${JSON.stringify({ collected: records.length, suiteId: suite.suiteId, mode })}\n`);
}

export function main(argv = process.argv.slice(2)) {
  const [command, ...tokens] = argv;
  if (command === 'validate') return validateCommand(tokens);
  if (command === 'evaluate') return evaluateCommand(tokens);
  if (command === 'collect-graft') return collectCommand(tokens);
  fail('command');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === pathToFileURL(fileURLToPath(import.meta.url)).href) {
  try {
    main();
  } catch (error) {
    const code = error instanceof BenchmarkCliError ? error.code : error instanceof BenchmarkSchemaError ? 'schema_invalid' : 'internal_error';
    process.stderr.write(`benchmark_cli:${code}\n`);
    process.exitCode = 1;
  }
}
