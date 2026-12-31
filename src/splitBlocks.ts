import { markdownTokens } from "./tags";
import { withoutByteOrderMark } from "./tokenizer";

export interface SplitBlocksOptions {
  /** As the prop of `<Md>`: `false` reads `{% ... %}` as text. Default: `true`. */
  tagSyntax?: boolean;
}

/** The source of each top-level block. The last one may be incomplete while the text streams in. */
export function splitBlocks(source: string, { tagSyntax }: SplitBlocksOptions = {}): string[] {
  const src = withoutByteOrderMark(source);
  // Where each line starts and ends, with the line breaks the tokenizer counts.
  const lineStarts: number[] = [0];
  const lineEnds: number[] = [];
  const lineBreak = /\r\n?|\n/g;
  for (let match = lineBreak.exec(src); match; match = lineBreak.exec(src)) {
    lineEnds.push(match.index);
    lineStarts.push(match.index + match[0].length);
  }
  lineEnds.push(src.length);
  const lineCount = lineStarts.length;

  // The first line of every block: a token that opens while no other block is open.
  const firstLines: number[] = [0];
  let depth = 0;
  for (const token of markdownTokens(src, { tagSyntax })) {
    const nesting = token.nesting ?? 0;
    const line = token.map?.[0];
    if (depth === 0 && nesting >= 0 && typeof line === "number" && line > firstLines[firstLines.length - 1] && line < lineCount) {
      firstLines.push(line);
    }
    depth = Math.max(0, depth + nesting);
  }

  const isBlank = (line: number) => src.slice(lineStarts[line], lineEnds[line]).trim() === "";
  const blocks: string[] = [];
  firstLines.forEach((first, index) => {
    let start = first;
    let end = index + 1 < firstLines.length ? firstLines[index + 1] : lineCount;
    while (start < end && isBlank(start)) start++;
    while (end > start && isBlank(end - 1)) end--;
    if (start < end) blocks.push(src.slice(lineStarts[start], lineEnds[end - 1]));
  });
  return blocks;
}
