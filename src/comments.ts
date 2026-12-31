import type { Token } from "./tokenizer";

/** HTML comments. Markdoc's own rules drop text next to a comment, and search the whole source from every opener. */

export const COMMENT_OPEN = "<!--";
export const COMMENT_CLOSE = "-->";

/** `<!-->` is a whole comment, so its end may start two characters after its start. */
export const SHORTEST_COMMENT = 2;

interface InlineState {
  src: string;
  pos: number;
  posMax: number;
  tokens: Token[];
}

interface BlockState {
  src: string;
  bMarks: number[];
  eMarks: number[];
  tShift: number[];
  sCount: number[];
  blkIndent: number;
  line: number;
}

interface CoreState {
  src: string;
  tokens: Token[];
}

interface Parser {
  inline: { ruler: { push(name: string, rule: (state: InlineState, silent: boolean) => boolean): void } };
  block: {
    ruler: {
      before(
        next: string,
        name: string,
        rule: (state: BlockState, startLine: number, endLine: number, silent: boolean) => boolean,
        options: { alt: string[] },
      ): void;
    };
  };
  core: { ruler: { before(next: string, name: string, rule: (state: CoreState) => void): void } };
}

/** Finds the first `-->` from a position. Remembers the last search, so many openers cost one pass. */
export function commentEnds(source: string): (from: number) => number {
  const last = source.lastIndexOf(COMMENT_CLOSE);
  let searched = 0;
  let close = -1;
  return (from) => {
    if (from > last) return -1;
    if (from < searched || from > close) {
      searched = from;
      close = source.indexOf(COMMENT_CLOSE, from);
    }
    return close;
  };
}

/** Where a comment ends: the line of its `-->`, or none when a line before it is outside the comment's container. */
interface Reach {
  close: number;
  endLine: number;
  from: number;
  /** The last line read: the closing one, or the first one outside. */
  to: number;
  closes: boolean;
}

/** What the rules remember of one source, or of one paragraph, so that no line is read once per opener. */
class Search {
  readonly end: (from: number) => number;
  private readonly reaches = new Map<number, Reach>();

  constructor(source: string) {
    this.end = commentEnds(source);
  }

  /** The line `close` is on, or `undefined` when the container of the comment ends before it. */
  closingLine(state: BlockState, startLine: number, endLine: number, close: number): number | undefined {
    if (state.eMarks[endLine - 1] < close) return undefined;
    // A line that ends a paragraph may start left of the container it is read in.
    const indent = state.sCount[startLine] < state.blkIndent ? 0 : state.blkIndent;
    let reach = this.reaches.get(indent);
    if (!reach || reach.close !== close || reach.endLine !== endLine || startLine < reach.from || startLine >= reach.to) {
      let to = startLine;
      let closes = close < state.eMarks[to];
      while (!closes) {
        to++;
        const blank = state.bMarks[to] + state.tShift[to] >= state.eMarks[to];
        if (!blank && state.sCount[to] < indent) break;
        closes = close < state.eMarks[to];
      }
      reach = { close, endLine, from: startLine, to, closes };
      this.reaches.set(indent, reach);
    }
    return reach.closes ? reach.to : undefined;
  }
}

/** The search of each parser state, which lives as long as the parse. */
function searches(): (state: { src: string }) => Search {
  const known = new WeakMap<object, Search>();
  return (state) => {
    let search = known.get(state);
    if (!search) known.set(state, (search = new Search(state.src)));
    return search;
  };
}

/** The last line that is blank and ended, counted from 0, or -1. A quote's `>` alone is blank too. */
function lastBlankLine(source: string): number {
  const lines = source.split("\n");
  for (let line = lines.length - 2; line >= 0; line--) if (/^[ \t>]*$/.test(lines[line])) return line;
  return -1;
}

/** A last line without a word yet, which may still become the `-->` of a comment above it. */
const BARE_LAST_LINE = /\n[ \t>]*-?$/;

/** What a comment must reach to be still open where a stream stands, with no blank line in between. */
interface Written {
  blank: number;
  lastCharacter: number;
  lines: number;
}

function writtenSoFar(source: string): Written {
  const bare = source.search(BARE_LAST_LINE);
  const text = bare < 0 ? source : source.slice(0, bare);
  return { blank: lastBlankLine(source), lastCharacter: text.length - 1, lines: text.split("\n").length };
}

/** The content a stream stands in, while more of it may arrive. */
function lastInline(tokens: Token[], { blank, lines }: Written): Token[] | undefined {
  let last = tokens.length - 1;
  // A `-` alone on the last line reads as an empty list item, which starts after what is written.
  while (last >= 0 && (tokens[last].nesting === -1 || (tokens[last].map?.[0] ?? 0) >= lines)) last--;
  const token = tokens[last];
  if (token?.type !== "inline") return undefined;
  // The cells of a table carry no line of their own.
  while (last >= 0 && !tokens[last].map) last--;
  const map = tokens[last]?.map;
  return map && map[0] > blank && map[1] >= lines ? (token.children ?? undefined) : undefined;
}

/** Leaves comments out. `streaming` also hides one the source ends in, until a blank line or the end of its container. */
export function hideComments<T extends object>(tokenizer: T, streaming = false): T {
  const { parser } = tokenizer as { parser?: Parser };
  const searchOf = searches();
  let written: Written | undefined;
  let open: Token[] | undefined;

  const inline = (state: InlineState): boolean => {
    if (!state.src.startsWith(COMMENT_OPEN, state.pos)) return false;
    const close = searchOf(state).end(state.pos + SHORTEST_COMMENT);
    if (close < 0 && state.tokens !== open) return false;
    state.pos = close < 0 ? state.posMax : close + COMMENT_CLOSE.length;
    return true;
  };

  const block = (state: BlockState, startLine: number, endLine: number, silent: boolean): boolean => {
    let line = startLine;
    let start = state.bMarks[startLine] + state.tShift[startLine];
    if (!state.src.startsWith(COMMENT_OPEN, start)) return false;
    const search = searchOf(state);
    do {
      const close = search.end(start + SHORTEST_COMMENT);
      const openTo = close < 0 && written && line > written.blank ? written.lastCharacter : -1;
      const reach = Math.max(close, openTo);
      const closing = reach < 0 ? undefined : search.closingLine(state, line, endLine, reach);
      if (closing === undefined) break;
      if (openTo >= 0) {
        if (!silent) state.line = endLine;
        return true;
      }
      line = closing;
      start = close + COMMENT_CLOSE.length;
      while (start < state.eMarks[line] && /[ \t]/.test(state.src[start])) start++;
    } while (state.src.startsWith(COMMENT_OPEN, start));
    const textAfter = start < state.eMarks[line];
    // Text on the line of the comment belongs to a paragraph, where the inline rule leaves the comment out.
    if (line === startLine && textAfter) return false;
    if (silent) return true;
    state.line = textAfter ? line : line + 1;
    if (textAfter) {
      state.bMarks[line] = start;
      state.tShift[line] = 0;
      state.sCount[line] = state.blkIndent;
    }
    return true;
  };

  try {
    parser?.block.ruler.before("table", "comment", block, { alt: ["paragraph", "reference", "blockquote"] });
    parser?.inline.ruler.push("comment", inline);
    if (streaming) {
      parser?.core.ruler.before("block", "comment_lines", (state) => {
        written = writtenSoFar(state.src);
      });
      parser?.core.ruler.before("inline", "comment_open", (state) => {
        open = written && lastInline(state.tokens, written);
      });
    }
  } catch {
    // Not the parser shape these rules know: comments stay in the text.
  }
  return tokenizer;
}
