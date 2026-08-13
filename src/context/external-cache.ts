import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

export interface ExternalCacheOptions {
  cacheRoot?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

const DOMAIN = 'codex-graft-cache-v1\0';
let configuredRoot: string | undefined;

function platformPath(platform: NodeJS.Platform) {
  return platform === 'win32' ? win32 : posix;
}

function configurationError(detail: string): Error {
  return new Error(`invalid external cache root: ${detail}`);
}

function rejectUnsafePath(value: string, platform: NodeJS.Platform): void {
  if (!value || value !== value.trim() || /[\u0000-\u001f\u007f]/.test(value)) throw configurationError('use a non-empty path without control characters');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^file:/i.test(value)) throw configurationError('URI values are not allowed');
  if (/^(?:\\\\|\/\/)/.test(value) || /^\\\\[?.]\\/.test(value)) throw configurationError('UNC and device paths are not allowed');
  if (!platformPath(platform).isAbsolute(value)) throw configurationError('path must be absolute');
}

function canonicalAbsolute(value: string, platform: NodeJS.Platform): string {
  rejectUnsafePath(value, platform);
  return platformPath(platform).resolve(value);
}

function rejectLinkIfPresent(path: string, label: string): void {
  if (!existsSync(path)) return;
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) throw configurationError(`${label} must not be a symbolic link or reparse point`);
  if (!stat.isDirectory()) throw configurationError(`${label} must be a directory`);
}

function rejectUnsafeAncestors(pathValue: string, platform: NodeJS.Platform): void {
  const path = platformPath(platform);
  let current = pathValue;
  while (true) {
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) throw configurationError('cache path ancestry must not contain a symbolic link or reparse point');
      if (!stat.isDirectory()) throw configurationError('cache path ancestry must contain directories only');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

export function resolveExternalCacheRoot(options: ExternalCacheOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const candidate = options.cacheRoot ?? env.CODEX_GRAFT_CACHE_ROOT ?? (
    platform === 'win32'
      ? (env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, 'CodexGraft', 'graphs') : undefined)
      : (env.XDG_CACHE_HOME ? posix.join(env.XDG_CACHE_HOME, 'codex-graft', 'graphs') : posix.join(options.homeDir ?? homedir(), '.cache', 'codex-graft', 'graphs'))
  );
  if (!candidate) throw configurationError('CODEX_GRAFT_CACHE_ROOT or LOCALAPPDATA is required');
  const root = canonicalAbsolute(candidate, platform);
  rejectUnsafeAncestors(root, platform);
  rejectLinkIfPresent(root, 'cache root');
  return root;
}

function repositoryIdentity(repositoryRoot: string, platform: NodeJS.Platform): string {
  const resolved = canonicalAbsolute(repositoryRoot, platform);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isInside(parent: string, child: string, platform: NodeJS.Platform): boolean {
  const path = platformPath(platform);
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function externalContextDirFor(repositoryRoot: string, options: ExternalCacheOptions = {}): string {
  const platform = options.platform ?? process.platform;
  const path = platformPath(platform);
  const repo = canonicalAbsolute(repositoryRoot, platform);
  const cacheRoot = resolveExternalCacheRoot({ ...options, platform });
  if (isInside(repo, cacheRoot, platform)) throw configurationError('cache root must be outside the repository');
  const identity = repositoryIdentity(repo, platform);
  const namespace = createHash('sha256').update(`${DOMAIN}${identity}`, 'utf8').digest('hex');
  const destination = path.join(cacheRoot, namespace);
  rejectLinkIfPresent(destination, 'repository namespace');
  return destination;
}

export function configureExternalCacheRoot(cacheRoot: string | undefined, options: Omit<ExternalCacheOptions, 'cacheRoot'> = {}): void {
  configuredRoot = cacheRoot === undefined ? undefined : resolveExternalCacheRoot({ ...options, cacheRoot });
}

export function configuredExternalContextDirFor(repositoryRoot: string): string | undefined {
  return configuredRoot === undefined ? undefined : externalContextDirFor(repositoryRoot, { cacheRoot: configuredRoot });
}

export function isExternalCacheConfigured(): boolean {
  return configuredRoot !== undefined;
}

export function prepareConfiguredExternalContextDir(repositoryRoot: string): string {
  if (configuredRoot === undefined) throw configurationError('external cache is not configured');
  const destination = externalContextDirFor(repositoryRoot, { cacheRoot: configuredRoot });
  mkdirSync(destination, { recursive: true, mode: 0o700 });
  rejectLinkIfPresent(destination, 'repository namespace');
  if (process.platform !== 'win32') chmodSync(destination, 0o700);
  return destination;
}
