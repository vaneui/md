import type { FrontmatterParser } from "./renderContext";

/** Whether the first line that is not blank or a comment opens a YAML list. */
const STARTS_WITH_LIST = /^(?:[ \t]*(?:#[^\r\n]*)?[\r\n])*[ \t]*(?:-(?=[ \t\r\n]|$)|\[)/;

const LINE_START = /(^|[\r\n])(?=[^\r\n])/g;

/** The spec a `vaneui` fence holds. A frontmatter parser gives no list, so a list is read as the value of a key. */
export function fenceSpec(content: string, parser: FrontmatterParser): unknown {
  const spec: unknown = parser(content);
  if (Array.isArray(spec) || !STARTS_WITH_LIST.test(content)) return spec;
  try {
    const { roots } = parser(`roots:\n${content.replace(LINE_START, "$1 ")}`);
    return Array.isArray(roots) ? roots : spec;
  } catch {
    return spec;
  }
}
