import { COMMENT_CLOSE, COMMENT_OPEN, SHORTEST_COMMENT } from "./comments";

/** Finds fenced code and comments line by line, as Markdoc reads them. docs/includes.md says where the two differ. */

const TAB_STOP = 4;

/** Markdoc stops parsing at 100 nesting levels; deeper markers read as text here. */
const MAX_CONTAINERS = 100;

interface Container {
  /** A blockquote; otherwise a list item. */
  quote: boolean;
  /** List item: columns from its parent's content start to its own. */
  width: number;
  /** List item whose first line had no content: a blank line ends it. */
  empty: boolean;
}

/** A fenced code block that has not been closed yet. */
export interface OpenFence {
  char: string;
  length: number;
  /** Columns before the fence, from the innermost blockquote's content. Code lines lose up to this many. */
  indent: number;
  /** Text that puts a closing fence in the same containers, e.g. "  " in a list item. */
  closePrefix: string;
}

function isSpaceOrTab(char: string | undefined): boolean {
  return char === " " || char === "\t";
}

/** The first index from `index` on that holds no space or tab. */
function afterSpaces(text: string, index: number): number {
  while (isSpaceOrTab(text[index])) index++;
  return index;
}

/** Column after `char` when it starts at `column`. */
function advance(column: number, char: string): number {
  return char === "\t" ? column + TAB_STOP - (column % TAB_STOP) : column + 1;
}

/** `text.slice(0, end)` with its tabs replaced by spaces, counted in columns. */
export function expandTabs(text: string, end: number): string {
  const head = text.slice(0, end);
  if (head.indexOf("\t") === -1) return head;
  let result = "";
  let column = 0;
  for (const char of head) {
    const next = advance(column, char);
    result += char === "\t" ? " ".repeat(next - column) : char;
    column = next;
  }
  return result;
}

/** A fence opener at `index`: 3+ backticks or tildes; a backtick fence's info string has no backticks. */
function fenceAt(text: string, index: number): { char: string; length: number } | null {
  const char = text[index];
  if (char !== "`" && char !== "~") return null;
  let end = index;
  while (text[end] === char) end++;
  if (end - index < 3) return null;
  if (char === "`" && text.indexOf("`", end) !== -1) return null;
  return { char, length: end - index };
}

/** A closing fence at `index`: the fence character at least as many times, then only spaces or tabs. */
function closesFence(text: string, index: number, fence: OpenFence): boolean {
  let end = index;
  while (text[end] === fence.char) end++;
  if (end - index < fence.length) return false;
  while (isSpaceOrTab(text[end])) end++;
  return end === text.length;
}

/** A thematic break at `index`: 3+ of the same `*`, `-` or `_`, with only spaces or tabs between. */
function isThematicBreak(text: string, index: number): boolean {
  const char = text[index];
  if (char !== "*" && char !== "-" && char !== "_") return false;
  let count = 0;
  for (let i = index; i < text.length; i++) {
    if (text[i] === char) count++;
    else if (!isSpaceOrTab(text[i])) return false;
  }
  return count >= 3;
}

/** An ATX heading at `index`: 1 to 6 `#`, then a space, a tab or the end of the line. */
function isHeading(text: string, index: number): boolean {
  let end = index;
  while (text[end] === "#") end++;
  return end > index && end - index <= 6 && (end === text.length || isSpaceOrTab(text[end]));
}

/** A Markdoc tag alone on its line. A variable (`{% $x %}`) is inline content, not a tag line. */
function isTagLine(text: string, index: number): boolean {
  if (!text.startsWith("{%", index)) return false;
  let quoted = false;
  let end = -1;
  for (let i = index + 2; i < text.length - 1; i++) {
    const char = text[i];
    if (quoted) {
      if (char === "\\") i++;
      else if (char === '"') quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === "%" && text[i + 1] === "}") {
      end = i;
      break;
    }
  }
  if (end === -1 || text.slice(end + 2).trim() !== "") return false;
  return text.slice(index + 2, end).trim()[0] !== "$";
}

/** `interrupts`: only a bullet or the number 1 may start a list in the middle of a paragraph. */
function listMarkerAt(text: string, index: number): { end: number; interrupts: boolean } | null {
  const char = text[index];
  let end: number;
  let interrupts = true;
  if (char === "-" || char === "*" || char === "+") {
    end = index + 1;
  } else {
    end = index;
    while (end - index < 9 && text[end] >= "0" && text[end] <= "9") end++;
    if (end === index || (text[end] !== "." && text[end] !== ")")) return null;
    interrupts = Number(text.slice(index, end)) === 1;
    end++;
  }
  if (end < text.length && !isSpaceOrTab(text[end])) return null;
  return { end, interrupts };
}

/** `text` up to `index` as spaces, but for its `>` markers, so a closing fence can follow it. */
function closePrefixOf(text: string, index: number): string {
  let prefix = "";
  let column = 0;
  for (let i = 0; i < index; i++) {
    const char = text[i];
    const next = advance(column, char);
    if (char === ">") prefix += isSpaceOrTab(text[i + 1]) || i + 1 === index ? ">" : "> ";
    else prefix += " ".repeat(next - column);
    column = next;
  }
  return prefix;
}

/** Reads a file one line at a time. `inFence` and `inComment` tell what the last line was. */
export class BlockScanner {
  fence: OpenFence | null = null;
  inFence = false;
  inComment = false;

  private containers: Container[] = [];
  /** Index in `lines` of the line being scanned, and of the line the open comment ends on. */
  private line = -1;
  private commentEnd = -1;
  /** For each line, the first one from there on that holds a `-->`. Made for the first comment that needs it. */
  private closers: number[] | undefined;
  /** A line outside the containers of the comments that end on the line `end`, so each line is read once. */
  private outside = { end: -1, containers: "", line: -1 };
  /** The innermost container's last block is a paragraph that a line may continue lazily. */
  private paragraph = false;

  // The line being scanned, and how far it has been consumed.
  private text = "";
  /** Index of the next character. */
  private pos = 0;
  /** Column consumed so far; past `charColumn` inside a tab that is partly consumed. */
  private column = 0;
  /** Column where `text[pos]` starts. */
  private charColumn = 0;
  /** Column where the innermost matched blockquote's content starts. */
  private quoteStart = 0;
  /** Index of the character there. */
  private quoteIndex = 0;
  /** That character's own column: smaller than `quoteStart` when `>` took its space from a tab. */
  private quoteCharColumn = 0;
  // The whitespace run around `pos`: `wsFrom` to `wsEnd`, which starts at column `wsColumn`.
  private wsFrom = -1;
  private wsEnd = 0;
  private wsColumn = 0;
  /** A thematic break of `breakChar` cannot start before `breakFail` on this line. */
  private breakChar = "";
  private breakFail = 0;

  /** `lines` holds the whole file, since a `<!--` is a comment only when a `-->` follows it. */
  constructor(private readonly lines: readonly string[]) {}

  /** Reads the next line. Returns where its own text starts: tabs before it can be expanded without changing its meaning. */
  scan(): number {
    const text = this.lines[++this.line];
    const containers = this.containers;

    // 1. Continue the open containers.
    const matched = this.continueContainers(text);
    const allMatched = matched === containers.length;

    // 2. A line outside a container of an open fence ends the fence: code has no lazy continuation lines.
    if (this.fence) {
      if (allMatched) {
        this.inFence = true;
        this.whitespace();
        if (closesFence(text, this.wsEnd, this.fence)) {
          // Indented 4+ columns, a closing fence is code, so its tabs count as indentation.
          if (this.wsColumn - this.column < 4) this.fence = null;
          return this.wsEnd;
        }
        return this.codeStart(this.fence.indent);
      }
      this.fence = null;
    }
    this.inFence = false;

    this.inComment = this.line <= this.commentEnd;
    let ownStart: number | undefined;
    if (this.inComment) {
      this.whitespace();
      if (this.line < this.commentEnd) return this.wsEnd;
      ownStart = this.wsEnd;
      const rest = afterSpaces(text, text.indexOf(COMMENT_CLOSE) + COMMENT_CLOSE.length);
      const end = this.commentFrom(rest, containers);
      if (end !== undefined) this.commentEnd = end;
      if (end !== undefined || rest === text.length) return ownStart;
      // Text after the comment starts a block of its own, as if nothing stood before it.
      this.inComment = false;
      this.pos = rest;
      this.charColumn = this.column;
      this.wsFrom = -1;
    }

    // 3. Containers the line does not continue close, unless it continues a paragraph lazily.
    if (!allMatched) {
      if (this.paragraph && !this.endsLazyParagraph(matched)) return this.wsEnd;
      containers.length = matched;
      this.paragraph = false;
    }

    // 4. New containers.
    while (containers.length < MAX_CONTAINERS) {
      this.whitespace();
      const index = this.wsEnd;
      if (index === text.length || this.wsColumn - this.column >= 4) break;
      if (text[index] === ">") {
        this.passQuoteMarker();
        containers.push({ quote: true, width: 0, empty: false });
        this.paragraph = false;
        continue;
      }
      const marker = listMarkerAt(text, index);
      if (!marker || this.isBreakAfterMarkers(index)) break;
      let contentEnd = marker.end;
      while (isSpaceOrTab(text[contentEnd])) contentEnd++;
      const empty = contentEnd === text.length;
      // A list may interrupt a paragraph only with a bullet or the number 1, and not empty.
      if (this.paragraph && (empty || !marker.interrupts)) break;
      const markerColumn = this.wsColumn + (marker.end - index);
      let contentColumn = markerColumn;
      for (let i = marker.end; i < contentEnd; i++) contentColumn = advance(contentColumn, text[i]);
      // One space after the marker when there is no content or 5+ columns of it (the rest is indentation).
      const spaces = empty || contentColumn - markerColumn > 4 ? 1 : contentColumn - markerColumn;
      containers.push({ quote: false, width: markerColumn - this.column + spaces, empty });
      this.paragraph = false;
      this.pos = marker.end;
      this.column = this.charColumn = markerColumn;
      if (empty) break;
      this.consume(spaces);
    }

    // 5. The leaf block.
    this.whitespace();
    const index = this.wsEnd;
    if (index === text.length) {
      this.paragraph = false;
      return index;
    }
    const indent = this.wsColumn - this.column;
    if (indent < 4) {
      const fence = fenceAt(text, index);
      if (fence) {
        this.fence = { ...fence, indent: this.wsColumn - this.quoteStart, closePrefix: closePrefixOf(text, ownStart ?? index) };
        this.paragraph = false;
        return index;
      }
      if (isThematicBreak(text, index) || isHeading(text, index)) {
        this.paragraph = false;
        return index;
      }
    }
    // A paragraph takes in a line indented 4+ columns as text, even a tag or a comment.
    if (!(this.paragraph && indent >= 4)) {
      const commentEnd = this.commentFrom(index, containers);
      if (commentEnd !== undefined) {
        this.commentEnd = commentEnd;
        this.inComment = true;
      }
      if (this.inComment || isTagLine(text, index)) {
        this.paragraph = false;
        return index;
      }
    }
    this.paragraph = true;
    return index;
  }

  /** Moves past the markers of the open containers. Returns how many of them the line continues. */
  private continueContainers(text: string): number {
    this.text = text;
    this.pos = this.column = this.charColumn = 0;
    this.quoteStart = this.quoteIndex = this.quoteCharColumn = 0;
    this.wsFrom = -1;
    this.breakFail = 0;
    let matched = 0;
    for (; matched < this.containers.length; matched++) {
      const container = this.containers[matched];
      this.whitespace();
      const blank = this.wsEnd === text.length;
      if (container.quote) {
        // Like markdown-it, a blockquote continues at a `>` indented any amount.
        if (blank || text[this.wsEnd] !== ">") break;
        this.passQuoteMarker();
      } else if (blank) {
        if (container.empty) break;
      } else {
        container.empty = false;
        if (this.wsColumn - this.column < container.width) break;
        this.consume(container.width);
      }
    }
    return matched;
  }

  /** The line on which the comments from `index` on end, or `undefined` when text follows them or none starts there. */
  private commentFrom(index: number, containers: readonly Container[]): number | undefined {
    const { text } = this;
    let at = index;
    while (text.startsWith(COMMENT_OPEN, at)) {
      const close = text.indexOf(COMMENT_CLOSE, at + SHORTEST_COMMENT);
      if (close < 0) return this.closingLine(containers);
      at = afterSpaces(text, close + COMMENT_CLOSE.length);
    }
    return at > index && at === text.length ? this.line : undefined;
  }

  /** The next line with a `-->`, unless a line before it is outside `containers`. */
  private closingLine(containers: readonly Container[]): number | undefined {
    const { lines } = this;
    if (!this.closers) {
      this.closers = new Array<number>(lines.length + 1).fill(lines.length);
      for (let i = lines.length - 1; i >= 0; i--) this.closers[i] = lines[i].includes(COMMENT_CLOSE) ? i : this.closers[i + 1];
    }
    const end = this.closers[this.line + 1];
    if (end === lines.length) return undefined;
    if (containers.length === 0) return end;
    const key = containers.map((container) => (container.quote ? ">" : container.width)).join();
    const { outside } = this;
    if (outside.end === end && outside.containers === key && outside.line > this.line) return undefined;
    const ahead = new BlockScanner([]);
    ahead.containers = containers.map((container) => ({ ...container, empty: false }));
    for (let line = this.line + 1; line <= end; line++) {
      if (ahead.continueContainers(lines[line]) === containers.length) continue;
      this.outside = { end, containers: key, line };
      return undefined;
    }
    return end;
  }

  /** As in markdown-it, the first blockquote from `first` on decides: does this line end the lazy paragraph? */
  private endsLazyParagraph(first: number): boolean {
    this.whitespace();
    const text = this.text;
    const index = this.wsEnd;
    const containers = this.containers;
    if (index === text.length || isTagLine(text, index)) return true;
    if (this.commentFrom(index, containers.slice(0, first)) !== undefined) return true;
    let decider = first;
    while (decider < containers.length && !containers[decider].quote) decider++;
    // It disregards a block indented 4+ columns, unless a further blockquote decides again.
    let again = false;
    for (let i = decider + 1; i < containers.length && !again; i++) again = containers[i].quote;
    const indented = !again && this.wsColumn - this.column >= 4;
    if (indented && decider === first) return false;
    return (
      text[index] === ">" ||
      fenceAt(text, index) !== null ||
      isThematicBreak(text, index) ||
      isHeading(text, index) ||
      // After one list item it disregards only an indented list.
      (!(indented && decider - first === 1) && listMarkerAt(text, index) !== null)
    );
  }

  /** Remembers a failed scan, so the markers after it on `- - - x` do not scan the line again. */
  private isBreakAfterMarkers(index: number): boolean {
    const text = this.text;
    const char = text[index];
    if (char === this.breakChar && index < this.breakFail) return false;
    if (char !== "*" && char !== "-") return false;
    let count = 0;
    for (let i = index; i < text.length; i++) {
      if (text[i] === char) count++;
      else if (!isSpaceOrTab(text[i])) {
        this.breakChar = char;
        this.breakFail = i;
        return false;
      }
    }
    return count >= 3;
  }

  /** Find the end of the whitespace run at `pos` (cached while `pos` stays inside it). */
  private whitespace(): void {
    if (this.wsFrom !== -1 && this.wsFrom <= this.pos && this.pos <= this.wsEnd) return;
    let index = this.pos;
    let column = this.charColumn;
    while (index < this.text.length && isSpaceOrTab(this.text[index])) {
      column = advance(column, this.text[index]);
      index++;
    }
    this.wsFrom = this.pos;
    this.wsEnd = index;
    this.wsColumn = column;
  }

  /** Consume up to `columns` columns of whitespace; a tab may be consumed in part. */
  private consume(columns: number): void {
    const text = this.text;
    while (columns > 0 && isSpaceOrTab(text[this.pos])) {
      const end = advance(this.charColumn, text[this.pos]);
      if (end - this.column > columns) {
        this.column += columns;
        return;
      }
      columns -= end - this.column;
      this.column = this.charColumn = end;
      this.pos++;
    }
  }

  /** Move past the `>` at the end of the current whitespace run, and the one optional space after it. */
  private passQuoteMarker(): void {
    this.pos = this.wsEnd + 1;
    this.column = this.charColumn = this.wsColumn + 1;
    if (isSpaceOrTab(this.text[this.pos])) this.consume(1);
    this.quoteStart = this.column;
    this.quoteIndex = this.pos;
    this.quoteCharColumn = this.charColumn;
  }

  /** A tab that reaches past the fence's indentation leaves the columns it reaches past as spaces. */
  private codeStart(indent: number): number {
    const text = this.text;
    let index = this.quoteIndex;
    let column = this.quoteStart;
    let charColumn = this.quoteCharColumn;
    while (column - this.quoteStart < indent && isSpaceOrTab(text[index])) {
      column = charColumn = advance(charColumn, text[index]);
      index++;
    }
    return index;
  }
}
