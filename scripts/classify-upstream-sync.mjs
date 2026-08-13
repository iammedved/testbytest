import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const LOW_FILES = new Set(['README.md', 'CHANGELOG.md', 'CREDITS.md', 'LICENSE']);
const SENSITIVE = [
  /^\.github\/workflows\//, /^\.codex-plugin\//, /^\.mcp\.json$/, /^\.agents\//,
  /^skills\//, /^src\/(?:mcp|hosts|claude)\//, /^scripts\/windows\//,
  /^scripts\/classify-upstream-sync\.mjs$/, /^docs\/(?:UPSTREAM_SYNC|RELEASING)\.md$/,
  /^(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/,
];
const MEDIUM = /^(?:src|test|viewer)\//;
const INVALID = /[\0-\x1f\x7f\\]/;

function invalidResult() {
  return { risk: 'high', isEmpty: false, paths: [], reasons: ['malformed-input'], counts: { low: 0, medium: 0, high: 1 } };
}

function canonicalPath(path) {
  if (typeof path !== 'string' || !path || INVALID.test(path) || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.startsWith('//')) return null;
  const pieces = path.split('/');
  if (pieces.some((part) => !part || part === '.' || part === '..')) return null;
  return path;
}

function level(path) {
  if (SENSITIVE.some((rule) => rule.test(path))) return ['high', 'protected-path'];
  if (MEDIUM.test(path)) return ['medium', 'source-or-test'];
  if (path.startsWith('docs/') || LOW_FILES.has(path)) return ['low', 'documentation-only'];
  return ['high', 'unknown-path'];
}

export function classifyNameStatus(input) {
  if (typeof input !== 'string') return invalidResult();
  if (input === '') return { risk: 'none', isEmpty: true, paths: [], reasons: [], counts: { low: 0, medium: 0, high: 0 } };
  const fields = input.split('\0');
  if (fields.pop() !== '') return invalidResult();
  const paths = [];
  for (let index = 0; index < fields.length;) {
    const status = fields[index++];
    const renamed = /^([RC])(\d{1,3})$/.exec(status);
    const ordinary = /^(?:A|M|D|T|U|X|B)$/.test(status);
    if (!renamed && !ordinary || renamed && Number(renamed[2]) > 100) return invalidResult();
    const pathCount = renamed ? 2 : 1;
    if (index + pathCount > fields.length) return invalidResult();
    for (let offset = 0; offset < pathCount; offset += 1) {
      const path = canonicalPath(fields[index++]);
      if (!path) return invalidResult();
      paths.push(path);
    }
  }
  const ordered = [...new Set(paths)].sort((left, right) => left.localeCompare(right, 'en'));
  const counts = { low: 0, medium: 0, high: 0 };
  const reasons = new Set();
  for (const path of ordered) {
    const [risk, reason] = level(path); counts[risk] += 1; reasons.add(reason);
  }
  const risk = counts.high ? 'high' : counts.medium ? 'medium' : 'low';
  return { risk, isEmpty: false, paths: ordered, reasons: [...reasons].sort(), counts };
}

async function main() {
  const [inputFile] = process.argv.slice(2);
  const input = inputFile ? await readFile(inputFile, 'utf8') : await new Promise((resolve, reject) => {
    const chunks = []; process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.once('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); process.stdin.once('error', reject);
  });
  process.stdout.write(`${JSON.stringify(classifyNameStatus(input))}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file://${process.argv[1].replace(/\\/g, '/')}`))) main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
