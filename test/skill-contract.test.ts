import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const normalizeLines = (text: string): string => text.replace(/\r\n/g, '\n');
const skill = normalizeLines(readFileSync(resolve(root, 'skills/codex-graft/SKILL.md'), 'utf8'));
const agent = normalizeLines(readFileSync(resolve(root, 'skills/codex-graft/agents/openai.yaml'), 'utf8'));

test('skill is discoverable for cross-file navigation and impact work', () => {
  assert.match(skill, /^---\nname: codex-graft\ndescription: Use when .*unfamiliar.*cross-file.*impact.*navigation/m);
  assert.doesNotMatch(skill, /TODO|\[TODO:/i);
});

test('skill establishes graph-first evidence and bounded receipts', () => {
  for (const required of [
    'repository rules', 'entry points', 'graft_repo_map', 'graft_find_code', 'graft_file_api',
    'graft_trace_calls', 'graft_find_all', 'graft_check_freshness', 'estimated', 'not actual usage',
  ]) assert.match(skill, new RegExp(required, 'i'));
  assert.match(skill, /freshness[^.]*not[^.]*completeness/i);
  assert.match(skill, /critical impact[^.]*source[^.]*typecheck[^.]*tests/i);
});

test('skill has exact safe fallbacks and no implicit network or hooks', () => {
  for (const required of ['dynamic', 'reflection', 'generated', 'CSS', 'docs', 'unsupported language', 'rg'])
    assert.match(skill, new RegExp(required, 'i'));
  assert.match(skill, /external cache/i);
  assert.match(skill, /CODEX_GRAFT_CACHE_ROOT/);
  assert.match(skill, /SHA-256/i);
  assert.match(skill, /--dir[^.]*takes precedence/i);
  assert.match(skill, /no hooks/i);
  assert.match(skill, /no deep/i);
  assert.match(skill, /no network/i);
  assert.match(skill, /never index[^.]*secrets|never expose[^.]*secrets/i);
});

test('skill metadata is valid UTF-8 friendly YAML and prompts invocation', () => {
  assert.doesNotMatch(agent, /�/);
  assert.match(agent, /display_name: "Graft Bridge for Codex - Community"/);
  assert.match(agent, /default_prompt: "Use \$codex-graft /);
});
