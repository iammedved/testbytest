/** Pure, filesystem-free admission policy for graph source candidates. */
export type AdmissionReason = "admitted" | "hard_secret" | "default_generated" | "config_denied" | "invalid_path" | "invalid_config";
export interface AdmissionDecision { admitted: boolean; reason: AdmissionReason; }
export interface AdmissionPolicy { allowPaths?: string[]; denyPaths?: string[]; denyExtensions?: string[]; }
export const INVALID_ADMISSION_POLICY = Symbol("invalid_admission_policy");
export type AdmissionPolicyResult = AdmissionPolicy | typeof INVALID_ADMISSION_POLICY | undefined;

const MAX_PATH_LENGTH = 240;
const FORBIDDEN_PATH_CHARS = /[\\*?\[\]{}()|^$+]/;
const SECRET_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx"]);
const GENERATED_SEGMENTS = new Set(["generated", "bundles"]);
const GENERATED_MARKERS = [".min.", ".bundle.", ".generated.", ".gen."];

function canonicalPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_PATH_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith("/") || value.startsWith("//") || value.includes("//") || value.includes("\\") || /^[a-zA-Z]:/.test(value)) return null;
  const segments = value.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || FORBIDDEN_PATH_CHARS.test(segment))) return null;
  return value;
}
function canonicalExtension(value: unknown): string | null {
  return typeof value === "string" && value.length <= 32 && /^\.[A-Za-z0-9-]+$/.test(value) ? value : null;
}
function validList(value: unknown, cap: number, validator: (item: unknown) => string | null): string[] | null {
  if (!Array.isArray(value) || value.length > cap) return null;
  const out: string[] = [];
  for (const item of value) { const valid = validator(item); if (!valid) return null; out.push(valid); }
  return out;
}
/** Validate only literal, bounded policy arrays. */
export function validateAdmissionPolicy(value: unknown): AdmissionPolicyResult {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return INVALID_ADMISSION_POLICY;
  const raw = value as Record<string, unknown>;
  const keys = Object.keys(raw);
  if (keys.some((key) => key !== "allowPaths" && key !== "denyPaths" && key !== "denyExtensions")) return INVALID_ADMISSION_POLICY;
  const policy: AdmissionPolicy = {};
  for (const [key, cap, validator] of [["allowPaths", 128, canonicalPath], ["denyPaths", 128, canonicalPath], ["denyExtensions", 64, canonicalExtension]] as const) {
    if (!Object.hasOwn(raw, key)) continue;
    const list = validList(raw[key], cap, validator);
    if (!list) return INVALID_ADMISSION_POLICY;
    policy[key] = list;
  }
  return policy;
}
function hasPath(paths: string[] | undefined, path: string): boolean {
  return paths?.some((candidate) => candidate.toLowerCase() === path.toLowerCase()) ?? false;
}
function hardSecret(path: string): boolean {
  const segments = path.toLowerCase().split("/");
  const basename = segments[segments.length - 1];
  const extension = basename.includes(".") ? `.${basename.split(".").at(-1)}` : "";
  const secretNamedSource = /^(secrets|credentials)(\.[a-z0-9-]+)?$/.test(basename);
  return basename === ".env" || basename.startsWith(".env.") || SECRET_EXTENSIONS.has(extension) ||
    /^(id_rsa|id_ed25519)(\.pub)?$/.test(basename) || secretNamedSource;
}
function defaultGenerated(path: string): boolean {
  const segments = path.toLowerCase().split("/");
  const basename = segments[segments.length - 1];
  return basename.endsWith(".map") || GENERATED_MARKERS.some((marker) => basename.includes(marker)) || segments.some((segment) => GENERATED_SEGMENTS.has(segment));
}
/** Decide one canonical POSIX repo-relative candidate without touching disk. */
export function decideAdmission(path: unknown, policy: AdmissionPolicyResult = undefined): AdmissionDecision {
  const canonical = canonicalPath(path);
  if (!canonical) return { admitted: false, reason: "invalid_path" };
  if (policy === INVALID_ADMISSION_POLICY) return { admitted: false, reason: "invalid_config" };
  if (hardSecret(canonical)) return { admitted: false, reason: "hard_secret" };
  const generated = defaultGenerated(canonical);
  if (generated && !hasPath(policy?.allowPaths, canonical)) return { admitted: false, reason: "default_generated" };
  const ext = canonical.slice(canonical.lastIndexOf("."));
  if (hasPath(policy?.denyPaths, canonical) || policy?.denyExtensions?.some((candidate) => candidate.toLowerCase() === ext.toLowerCase())) return { admitted: false, reason: "config_denied" };
  return { admitted: true, reason: "admitted" };
}
