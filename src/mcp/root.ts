import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAbsolute, resolve } from "node:path";

/** Resolve an explicit local MCP root without accepting URLs that escape it. */
export function resolveMcpRoot(value: unknown): string | null {
  if (typeof value !== "string" || !value || /[\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith("\\\\") || value.startsWith("//")) return null;
  try {
    let path = value;
    if (value.startsWith("file:")) {
      const url = new URL(value);
      if (url.protocol !== "file:" || url.host || url.username || url.password || url.search || url.hash || /%2f|%5c|%2e/i.test(url.pathname)) return null;
      path = fileURLToPath(url);
    } else if (!isAbsolute(value) || (/^[a-z]+:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) || value.split(/[\\/]+/).some((segment) => segment === "." || segment === "..")) return null;
    const absolute = resolve(path);
    return existsSync(absolute) && statSync(absolute).isDirectory() ? absolute : null;
  } catch { return null; }
}
