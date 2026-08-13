import { dump, load } from 'js-yaml';

export interface Frontmatter {
  data: Record<string, unknown>;
  content: string;
}

const OPENING = /^(?:\uFEFF)?---\r?\n/;
const CLOSING = /(?:^|\r?\n)---(?:\r?\n|$)/;

/** Parse the YAML frontmatter subset used by graft's markdown graph files. */
export function parseFrontmatter(source: string): Frontmatter {
  const opening = OPENING.exec(source);
  if (!opening) return { data: {}, content: source };
  const rest = source.slice(opening[0].length);
  const closing = CLOSING.exec(rest);
  if (!closing || closing.index === undefined) return { data: {}, content: source };
  const yaml = rest.slice(0, closing.index);
  const parsed = yaml === '' ? null : load(yaml);
  if (parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
    throw new Error('frontmatter must be a mapping');
  }
  return { data: (parsed ?? {}) as Record<string, unknown>, content: rest.slice(closing.index + closing[0].length) };
}

/** Serialize compatible frontmatter deterministically without gray-matter. */
export function stringifyFrontmatter(content: string, data: Record<string, unknown>): string {
  return `---\n${dump(data, { lineWidth: -1, noRefs: true })}---\n${content}`;
}
