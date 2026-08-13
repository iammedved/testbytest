import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { parseRunRecordsJsonl } from '../scripts/benchmark/schema.mjs';
import { atomicWrite } from '../scripts/benchmark/cli.mjs';

const cli = resolve('scripts/benchmark/cli.mjs');
const example = resolve('scripts/benchmark/example-suite.json');

function run(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: resolve('.'), encoding: 'utf8', timeout: 20_000, windowsHide: true,
  });
}

function suite(taskCount = 1, visibility: 'private' | 'public' = 'private') {
  return {
    schemaVersion: 1,
    suiteId: 'cli-smoke',
    visibility,
    tasks: Array.from({ length: taskCount }, (_, index) => ({
      id: `task-${index + 1}`,
      category: 'navigation',
      prompt: `Find public entry ${index + 1}`,
      expectedFiles: ['src/mcp/server.ts'],
      topK: index + 2,
    })),
  };
}

function privateOutputRoot(root: string) {
  spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8', windowsHide: true });
  const outputRoot = join(root, '.codex', 'graft-benchmark');
  mkdirSync(outputRoot, { recursive: true });
  writeFileSync(join(root, '.git', 'info', 'exclude'), '.codex/graft-benchmark/\n');
  return outputRoot;
}

test('module import has no CLI side effects', () => {
  const imported = spawnSync(process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(new URL('../scripts/benchmark/cli.mjs', import.meta.url).href)}).then(() => console.log('IMPORTED'))`], {
    cwd: resolve('.'), encoding: 'utf8', windowsHide: true,
  });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout.trim(), 'IMPORTED');
  assert.equal(imported.stderr, '');
});

test('validate accepts the public example and rejects malformed suites with bounded errors', () => {
  const valid = run(['validate', '--suite', example]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout), { valid: true, schemaVersion: 1, suiteId: 'public-smoke', tasks: 2 });

  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-validate-'));
  const invalid = join(root, 'invalid.json');
  writeFileSync(invalid, '{"PRIVATE_BODY":');
  const rejected = run(['validate', '--suite', invalid]);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /^benchmark_cli:[a-z0-9_]+\r?\n$/);
  assert.equal(rejected.stderr.includes('PRIVATE_BODY'), false);
});

test('evaluate prints aggregate JSON, requires explicit local output for details, and writes atomically', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-evaluate-'));
  const outputRoot = privateOutputRoot(root);
  const suiteFile = join(root, 'suite.json');
  const runsFile = join(root, 'runs.jsonl');
  const outFile = join(outputRoot, 'report.json');
  writeFileSync(suiteFile, JSON.stringify(suite()));
  writeFileSync(runsFile, `${JSON.stringify({
    schemaVersion: 1, suiteId: 'cli-smoke', runId: 'current-01', taskId: 'task-1', mode: 'current-graft',
    returnedFiles: ['src/mcp/server.ts'], wallMs: 9, toolCalls: 1,
    inputTokens: null, outputTokens: null, errorCode: null,
  })}\n`);

  const aggregate = run(['evaluate', '--suite', suiteFile, '--runs', runsFile]);
  assert.equal(aggregate.status, 0, aggregate.stderr);
  assert.equal(JSON.parse(aggregate.stdout).byMode['current-graft'].recallAtK, 1);
  assert.equal(aggregate.stdout.includes('src/mcp/server.ts'), false);
  assert.equal(run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--details']).status, 1);
  assert.equal(run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', join(root, 'public-report.json'), '--details']).status, 1);

  writeFileSync(outFile, 'ORIGINAL_BYTES');
  const refused = run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', outFile]);
  assert.equal(refused.status, 1);
  assert.equal(readFileSync(outFile, 'utf8'), 'ORIGINAL_BYTES');
  const replaced = run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', outFile, '--replace', '--details']);
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(JSON.parse(readFileSync(outFile, 'utf8')).details.byMode['current-graft'][0].taskId, 'task-1');
  assert.deepEqual(readdirSync(root).filter((name) => name.includes('.tmp-') || name.includes('.bak-')), []);

  spawnSync('git', ['-C', root, 'add', '-f', '.codex/graft-benchmark/report.json'], { encoding: 'utf8', windowsHide: true });
  assert.equal(run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', outFile, '--replace', '--details']).status, 1);
});

test('atomic replacement is one rename and preserves the original when that rename fails', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-atomic-'));
  const output = join(root, 'report.json');
  writeFileSync(output, 'ORIGINAL_BYTES');
  assert.throws(() => atomicWrite(output, 'REPLACEMENT_BYTES', true, { rename() { throw new Error('INJECTED_RENAME_FAILURE'); } }), /output_write/);
  assert.equal(readFileSync(output, 'utf8'), 'ORIGINAL_BYTES');
  assert.deepEqual(readdirSync(root).filter((name) => name.includes('.tmp-') || name.includes('.bak-')), []);
});

test('details reject reparse and UNC-like destinations before writing', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-private-path-'));
  const real = join(root, 'real');
  const linked = join(root, '.codex', 'graft-benchmark');
  mkdirSync(real);
  mkdirSync(join(root, '.codex'));
  spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8', windowsHide: true });
  writeFileSync(join(root, '.git', 'info', 'exclude'), '.codex/graft-benchmark/\n');
  try {
    symlinkSync(real, linked, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    t.skip(`junction unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const suiteFile = join(root, 'suite.json');
  const runsFile = join(root, 'runs.jsonl');
  writeFileSync(suiteFile, JSON.stringify(suite()));
  writeFileSync(runsFile, `${JSON.stringify({ schemaVersion: 1, suiteId: 'cli-smoke', runId: 'x', taskId: 'task-1', mode: 'current-graft', returnedFiles: [], wallMs: 1, toolCalls: 1, inputTokens: null, outputTokens: null, errorCode: null })}\n`);
  assert.equal(run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', join(linked, 'report.json'), '--details']).status, 1);
  assert.equal(existsSync(join(real, 'report.json')), false);
  if (process.platform === 'win32') {
    assert.equal(run(['evaluate', '--suite', suiteFile, '--runs', runsFile, '--out', '\\\\server\\share\\report.json', '--details']).status, 1);
  }
});

test('collect-graft invokes the exact CLI argv and records only ordered unique relative paths and metrics', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-collect-'));
  const suiteFile = join(root, 'suite.json');
  const fakeCli = join(root, 'fake-graft.mjs');
  const evidence = join(root, 'argv.jsonl');
  const outFile = join(root, 'runs.jsonl');
  writeFileSync(suiteFile, JSON.stringify(suite(2, 'public')));
  writeFileSync(fakeCli, `
import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(evidence)}, JSON.stringify(args) + '\\n');
process.stdout.write(JSON.stringify({ query: args[1], mode: 'lexical', hits: [
  { kind: 'symbol', title: 'PRIVATE_TITLE', pointer: 'src/mcp/server.ts:L1-L2', snippet: 'PRIVATE_RESPONSE_BODY', score: 2, code: 'PRIVATE_SOURCE' },
  { kind: 'symbol', title: 'duplicate', pointer: 'src/mcp/server.ts:L8', snippet: 'PRIVATE_RESPONSE_BODY_2', score: 1 }
] }));
`);

  const collected = run([
    'collect-graft', '--suite', suiteFile, '--repo', resolve('.'), '--mode', 'current-graft',
    '--graft-cli', fakeCli, '--out', outFile, '--run-id', 'current-01',
  ]);
  assert.equal(collected.status, 0, collected.stderr);
  const records = parseRunRecordsJsonl(readFileSync(outFile, 'utf8'));
  assert.equal(records.length, 2);
  for (const record of records) {
    assert.equal(record.mode, 'current-graft');
    assert.equal(record.runId, 'current-01');
    assert.deepEqual(record.returnedFiles, ['src/mcp/server.ts']);
    assert.equal(record.toolCalls, 1);
    assert.ok(Number.isSafeInteger(record.wallMs) && record.wallMs >= 0);
  }
  const persisted = readFileSync(outFile, 'utf8');
  for (const secret of ['PRIVATE_TITLE', 'PRIVATE_RESPONSE_BODY', 'PRIVATE_SOURCE', 'Find public entry']) {
    assert.equal(persisted.includes(secret), false, secret);
  }
  const argv = readFileSync(evidence, 'utf8').trim().split(/\r?\n/u).map((line) => JSON.parse(line));
  assert.deepEqual(argv, suite(2).tasks.map((task) => [
    'ask', task.prompt, resolve('.'), '--json', '--source', '-n', String(task.topK),
  ]));
  assert.equal(run(['collect-graft', '--suite', suiteFile, '--repo', resolve('.'), '--mode', 'without-graft', '--graft-cli', fakeCli, '--out', join(root, 'forbidden.jsonl')]).status, 1);
  assert.equal(existsSync(join(root, 'forbidden.jsonl')), false);

  const defaultOne = join(root, 'default-one.jsonl');
  const defaultTwo = join(root, 'default-two.jsonl');
  assert.equal(run(['collect-graft', '--suite', suiteFile, '--repo', resolve('.'), '--mode', 'candidate-graft', '--graft-cli', fakeCli, '--out', defaultOne]).status, 0);
  assert.equal(run(['collect-graft', '--suite', suiteFile, '--repo', resolve('.'), '--mode', 'candidate-graft', '--graft-cli', fakeCli, '--out', defaultTwo]).status, 0);
  const one = parseRunRecordsJsonl(readFileSync(defaultOne, 'utf8'));
  const two = parseRunRecordsJsonl(readFileSync(defaultTwo, 'utf8'));
  assert.equal(new Set(one.map((entry) => entry.runId)).size, 1);
  assert.equal(new Set(two.map((entry) => entry.runId)).size, 1);
  assert.notEqual(one[0].runId, two[0].runId);
});

test('private collect-graft writes only under the repository ignored benchmark directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'codex-graft-benchmark-private-collect-'));
  const outputRoot = privateOutputRoot(root);
  const suiteFile = join(root, 'suite.json');
  const fakeCli = join(root, 'fake-graft.mjs');
  const ordinary = join(root, 'ordinary.jsonl');
  const privateOutput = join(outputRoot, 'runs.jsonl');
  writeFileSync(suiteFile, JSON.stringify(suite()));
  writeFileSync(fakeCli, "process.stdout.write(JSON.stringify({hits:[]}));");
  const args = ['collect-graft', '--suite', suiteFile, '--repo', root, '--mode', 'current-graft', '--graft-cli', fakeCli];
  assert.equal(run([...args, '--out', ordinary]).status, 1);
  assert.equal(existsSync(ordinary), false);
  const accepted = run([...args, '--out', privateOutput]);
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(existsSync(privateOutput), true);
});
