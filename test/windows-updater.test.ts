import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

function tarSymlink(name: string, target: string): Buffer {
  const header = Buffer.alloc(512, 0);
  const field = (offset: number, length: number, value: string) => header.write(value, offset, Math.min(length, Buffer.byteLength(value)), 'ascii');
  field(0, 100, name); field(100, 8, '0000777\0'); field(108, 8, '0000000\0'); field(116, 8, '0000000\0'); field(124, 12, '00000000000\0'); field(136, 12, '00000000000\0');
  header.fill(0x20, 148, 156); header[156] = '2'.charCodeAt(0); field(157, 100, target); field(257, 6, 'ustar\0'); field(263, 2, '00');
  const checksum = [...header].reduce((sum, byte) => sum + byte, 0); field(148, 8, `${checksum.toString(8).padStart(6, '0')}\0 `);
  return gzipSync(Buffer.concat([header, Buffer.alloc(1024)]));
}

function createVerifiedPackage(source: string, version: string): { tgz: string; sha: string } {
  const packageDir = join(source, 'package'); mkdirSync(join(packageDir, '.codex-plugin'), { recursive: true }); mkdirSync(join(packageDir, 'skills', 'codex-graft'), { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version }));
  writeFileSync(join(packageDir, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version })); writeFileSync(join(packageDir, '.mcp.json'), '{}'); writeFileSync(join(packageDir, 'skills', 'codex-graft', 'SKILL.md'), '# skill');
  const tgz = join(source, 'package.tgz'); execFileSync('tar.exe', ['-czf', tgz, 'package'], { cwd: source });
  return { tgz, sha: createHash('sha256').update(readFileSync(tgz)).digest('hex') };
}

function writeReleaseFixture(root: string, version: string, sha: string): { metadata: string; checksum: string } {
  const metadata = join(root, 'release.json'); const checksum = join(root, 'release.sha256'); const tarball = `iammedved-codex-graft-${version}.tgz`;
  writeFileSync(metadata, JSON.stringify({ tag_name: `v${version}`, draft: false, prerelease: false, assets: [
    { name: tarball, browser_download_url: `https://github.com/iammedved/testbytest/releases/download/v${version}/${tarball}` },
    { name: `${tarball}.sha256`, browser_download_url: `https://github.com/iammedved/testbytest/releases/download/v${version}/${tarball}.sha256` },
  ] }));
  writeFileSync(checksum, `${sha}  ${tarball}\n`); return { metadata, checksum };
}

test('Windows updater rejects invalid apply input before writing state', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-'));
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-Version', 'invalid'], { encoding: 'utf8' }), /Apply requires verified PackageFile/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater check mode verifies an exact release tuple and reports whether it is newer without applying it', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-check-'));
  const metadata = join(root, 'release.json'); const checksum = join(root, 'release.sha256');
  writeFileSync(metadata, JSON.stringify({
    tag_name: 'v1.2.4', draft: false, prerelease: false,
    assets: [
      { name: 'iammedved-codex-graft-1.2.4.tgz', browser_download_url: 'https://github.com/iammedved/testbytest/releases/download/v1.2.4/iammedved-codex-graft-1.2.4.tgz' },
      { name: 'iammedved-codex-graft-1.2.4.tgz.sha256', browser_download_url: 'https://github.com/iammedved/testbytest/releases/download/v1.2.4/iammedved-codex-graft-1.2.4.tgz.sha256' },
    ],
  }));
  writeFileSync(checksum, `${'a'.repeat(64)}  iammedved-codex-graft-1.2.4.tgz\n`);
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TestStateRoot', root, '-TestReleaseMetadataFile', metadata, '-TestReleaseChecksumFile', checksum], { encoding: 'utf8' });
  assert.match(output, /\"action\":\"check\"/); assert.match(output, /\"availableVersion\":\"1\.2\.4\"/); assert.match(output, /\"updateAvailable\":true/);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater check mode fails closed when release metadata is not an exact verified tuple', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-check-invalid-'));
  const metadata = join(root, 'release.json'); const checksum = join(root, 'release.sha256');
  writeFileSync(metadata, JSON.stringify({ tag_name: 'v1.2.4', draft: false, prerelease: false, assets: [] }));
  writeFileSync(checksum, `${'a'.repeat(64)}  iammedved-codex-graft-1.2.4.tgz\n`);
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TestStateRoot', root, '-TestReleaseMetadataFile', metadata, '-TestReleaseChecksumFile', checksum], { encoding: 'utf8' }), /release|asset|metadata/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater check rejects checksum drift for an installed same-version release without writing state', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-drift-')); const source = mkdtempSync(join(tmpdir(), 'graft-package-')); const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const { tgz, sha } = createVerifiedPackage(source, '1.2.4');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-PackageFile', tgz, '-ExpectedSha256', sha, '-Version', '1.2.4'], { encoding: 'utf8' });
  const before = readFileSync(join(root, 'state.json'), 'utf8'); const { metadata, checksum } = writeReleaseFixture(root, '1.2.4', 'a'.repeat(64));
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TestStateRoot', root, '-TestReleaseMetadataFile', metadata, '-TestReleaseChecksumFile', checksum], { encoding: 'utf8' }), /checksum drift/i);
  assert.equal(readFileSync(join(root, 'state.json'), 'utf8'), before);
});

test('Windows updater check rejects a tampered locally stored package without writing state', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-tampered-')); const source = mkdtempSync(join(tmpdir(), 'graft-package-')); const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const { tgz, sha } = createVerifiedPackage(source, '1.2.4');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-PackageFile', tgz, '-ExpectedSha256', sha, '-Version', '1.2.4'], { encoding: 'utf8' });
  const stateFile = join(root, 'state.json'); const before = readFileSync(stateFile, 'utf8'); writeFileSync(join(root, 'packages', '1.2.4', 'package.tgz'), 'tampered');
  const { metadata, checksum } = writeReleaseFixture(root, '1.2.4', sha);
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-TestStateRoot', root, '-TestReleaseMetadataFile', metadata, '-TestReleaseChecksumFile', checksum], { encoding: 'utf8' }), /stored package SHA256 mismatch/i);
  assert.equal(readFileSync(stateFile, 'utf8'), before);
});

test('Windows updater rejects a production state-root escape before writing state', () => {
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  const root = join(process.cwd(), '.windows-updater-escape');
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-Version', '1.2.3', '-PackageFile', script, '-ExpectedSha256', '0'.repeat(64)], { encoding: 'utf8' }), /SHA256|temporary/i);
  assert.equal(existsSync(join(root, 'state.json')), false);
});

test('Windows updater fails closed for malformed and unknown state schemas', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-state-'));
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  mkdirSync(root, { recursive: true });
  for (const contents of ['{', JSON.stringify({ schemaVersion: 2 }), JSON.stringify({ schemaVersion: 1, current: { version: '1.2.3' }, extra: true })]) {
    writeFileSync(join(root, 'state.json'), contents);
    assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-Rollback', '-TestStateRoot', root], { encoding: 'utf8' }), /state/i);
  }
  assert.equal(existsSync(join(root, 'state.json')), true);
  assert.equal(readFileSync(join(root, 'state.json'), 'utf8').length > 0, true);
});

test('Windows updater activates a verified package and rolls back without deleting it', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-apply-')); const source = mkdtempSync(join(tmpdir(), 'graft-package-'));
  const packageDir = join(source, 'package'); mkdirSync(join(packageDir, '.codex-plugin'), { recursive: true }); mkdirSync(join(packageDir, 'skills', 'codex-graft'), { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name: '@iammedved/codex-graft', version: '1.2.3' }));
  writeFileSync(join(packageDir, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'codex-graft', version: '1.2.3' })); writeFileSync(join(packageDir, '.mcp.json'), '{}'); writeFileSync(join(packageDir, 'skills', 'codex-graft', 'SKILL.md'), '# skill');
  const tgz = join(source, 'package.tgz'); execFileSync('tar.exe', ['-czf', tgz, 'package'], { cwd: source });
  const sha = createHash('sha256').update(readFileSync(tgz)).digest('hex');
  const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-PackageFile', tgz, '-ExpectedSha256', sha, '-Version', '1.2.3'], { encoding: 'utf8' });
  assert.equal(existsSync(join(root, 'packages', '1.2.3', 'package.tgz')), true); assert.match(readFileSync(join(root, 'state.json'), 'utf8'), /1\.2\.3/);
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-Rollback', '-TestStateRoot', root], { encoding: 'utf8' }), /previous/i);
  assert.equal(existsSync(join(root, 'packages', '1.2.3', 'package.tgz')), true);
});

test('Windows updater rejects symlinks before extraction and preserves outside files', () => {
  const root = mkdtempSync(join(tmpdir(), 'graft-win-link-')); const source = mkdtempSync(join(tmpdir(), 'graft-link-'));
  const outside = join(source, 'outside.txt'); writeFileSync(outside, 'sentinel');
  const tgz = join(source, 'malicious.tgz'); writeFileSync(tgz, tarSymlink('package/escape', '../outside.txt'));
  const sha = createHash('sha256').update(readFileSync(tgz)).digest('hex'); const script = join(process.cwd(), 'scripts', 'windows', 'Update-CodexGraft.ps1');
  assert.throws(() => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Apply', '-TestStateRoot', root, '-PackageFile', tgz, '-ExpectedSha256', sha, '-Version', '1.2.3'], { encoding: 'utf8' }), /archive.*(type|link)|unsafe.*archive/i);
  assert.equal(readFileSync(outside, 'utf8'), 'sentinel'); assert.equal(existsSync(join(root, 'state.json')), false);
});
