import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'js-yaml';
import { classifyNameStatus } from '../scripts/classify-upstream-sync.mjs';

const valid = 'R100\0docs/old.md\0README.md\0M\0src/feature.ts\0';

test('classifies strict NUL name-status input deterministically', () => {
  assert.deepEqual(classifyNameStatus(''), {
    risk: 'none', isEmpty: true, paths: [], reasons: [], counts: { low: 0, medium: 0, high: 0 },
  });
  assert.deepEqual(classifyNameStatus(valid), {
    risk: 'medium', isEmpty: false, paths: ['docs/old.md', 'README.md', 'src/feature.ts'],
    reasons: ['documentation-only', 'source-or-test'], counts: { low: 2, medium: 1, high: 0 },
  });
});

test('fails closed for malformed statuses and unsafe paths', () => {
  for (const input of [
    'R\0a\0b\0', 'R101\0a\0b\0', 'M100\0a\0', 'Q\0a\0', 'A\0a\0extra\0',
    'M\0../a\0', 'M\0a//b\0', 'M\0a\\b\0', 'M\0C:/a\0', 'M\0\\\\server\\a\0',
    'M\0/a\0', 'M\0a/./b\0', 'M\0a/../b\0', 'M\0a\u007fb\0', 'M\0a\u0001b\0', 'M\0\0',
  ]) {
    const result = classifyNameStatus(input);
    assert.equal(result.risk, 'high', input);
    assert.deepEqual(result.paths, [], input);
    assert.ok(result.reasons.includes('malformed-input'), input);
  }
});

test('marks protected and unknown paths high while keeping exact low allowlist', () => {
  assert.equal(classifyNameStatus('M\0CHANGELOG.md\0').risk, 'low');
  assert.equal(classifyNameStatus('M\0CREDITS.md\0').risk, 'low');
  assert.equal(classifyNameStatus('M\0docs/guide.md\0').risk, 'low');
  for (const path of ['src/mcp/root.ts', 'src/hosts/x.ts', 'src/claude/x.ts', 'scripts/windows/x.ps1', '.mcp.json', '.agents/x', 'skills/x', 'docs/UPSTREAM_SYNC.md', 'other/file']) {
    assert.equal(classifyNameStatus(`M\0${path}\0`).risk, 'high', path);
  }
});

test('CLI accumulates chunked stdin and accepts a Windows-style file path argument', async () => {
  const script = resolve('scripts/classify-upstream-sync.mjs');
  const proc = spawn(process.execPath, [script]);
  const stdout: Buffer[] = []; proc.stdout.on('data', (chunk) => stdout.push(chunk));
  proc.stdin.write('M\0README'); proc.stdin.end('.md\0');
  await once(proc, 'close');
  assert.equal(JSON.parse(Buffer.concat(stdout).toString()).risk, 'low');

  const dir = await mkdtemp(join(tmpdir(), 'upstream-sync-'));
  const file = join(dir, 'input.bin'); await writeFile(file, Buffer.from('M\0src/a.ts\0'));
  const fromFile = spawn(process.execPath, [script, file.replaceAll('/', '\\\\')]);
  const output: Buffer[] = []; fromFile.stdout.on('data', (chunk) => output.push(chunk));
  await once(fromFile, 'close');
  assert.equal(JSON.parse(Buffer.concat(output).toString()).risk, 'medium');
});

async function readWorkflow(name: string): Promise<Record<string, any>> {
  return load(await readFile(resolve('.github/workflows', name), 'utf8')) as Record<string, any>;
}

test('upstream workflow is guarded, pinned, verified, and cannot auto-integrate', async () => {
  const text = await readFile(resolve('.github/workflows/upstream-sync.yml'), 'utf8');
  const workflow = await readWorkflow('upstream-sync.yml');
  assert.equal(workflow.name, 'upstream-sync');
  assert.equal(workflow.on.schedule[0].cron, '3 17 * * *');
  assert.deepEqual(workflow.on.workflow_dispatch, null);
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.concurrency.group, 'upstream-sync-main');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.match(workflow.jobs.prepare.if, /iammedved\/testbytest/);
  assert.deepEqual(workflow.jobs.verify.strategy.matrix.os, ['ubuntu-latest', 'windows-latest']);
  assert.deepEqual(workflow.jobs.propose.permissions, { contents: 'write', 'pull-requests': 'write', issues: 'write' });
  assert.match(text, /https:\/\/github\.com\/NanoNets\/Graft\.git/);
  assert.match(text, /npm ci --ignore-scripts/);
  assert.match(text, /git merge --no-ff --no-edit/);
  assert.match(text, /gh pr create --draft/);
  assert.match(text, /gh pr edit "\$ACTIVE_PR" --add-label "\$RISK_LABEL"/);
  assert.doesNotMatch(text, /^\s*(?:git reset --hard|git rebase|git push[^\n]*--force|gh pr merge|npm publish|gh release create)\b/m);
  for (const sha of text.matchAll(/uses: [^@\s]+@([0-9a-f]{40})/g)) assert.equal(sha[1].length, 40);
});

test('release workflow is manual, tags are exact, and publish uses trusted provenance', async () => {
  const text = await readFile(resolve('.github/workflows/release.yml'), 'utf8');
  const workflow = await readWorkflow('release.yml');
  assert.equal(workflow.name, 'release');
  assert.equal(workflow.on.workflow_dispatch.inputs.tag.required, true);
  assert.equal(workflow.on.workflow_dispatch.inputs.tag.type, 'string');
  assert.deepEqual(workflow.jobs['publish-npm'].permissions, { contents: 'read', 'id-token': 'write' });
  assert.deepEqual(workflow.jobs['create-github-release'].permissions, { contents: 'write' });
  assert.match(text, /\^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$/);
  assert.match(text, /npm publish "\$TGZ" --provenance --access public --ignore-scripts/);
  assert.match(text, /node scripts\/validate-codex-package\.mjs \./);
  const packStep = workflow.jobs['prepare-package'].steps.find((step: { id?: string }) => step.id === 'package');
  assert.match(packStep.run, /package\/scripts\/validate-codex-package\.mjs/);
  assert.match(text, /readonly VALIDATION_DIR="\$\(mktemp -d\)"/);
  assert.match(text, /node "\$VALIDATION_DIR\/package\/scripts\/validate-codex-package\.mjs" "\$VALIDATION_DIR\/package"/);
  assert.doesNotMatch(text, /NPM_TOKEN|npm install/);
  for (const sha of text.matchAll(/uses: [^@\s]+@([0-9a-f]{40})/g)) assert.equal(sha[1].length, 40);
});

test('CI keeps the Windows and Linux Node 20 matrix while adding package checks', async () => {
  const text = await readFile(resolve('.github/workflows/ci.yml'), 'utf8');
  const workflow = await readWorkflow('ci.yml');
  assert.deepEqual(workflow.jobs.test.strategy.matrix.os, ['ubuntu-latest', 'windows-latest']);
  assert.equal(workflow.jobs.test.steps.find((step: { name: string }) => step.name === 'Setup Node.js').with['node-version'], '20');
  assert.match(text, /npm audit --audit-level=high/);
  assert.match(text, /npm ci --ignore-scripts/);
  assert.match(text, /test\/plugin\.test\.ts/);
});
