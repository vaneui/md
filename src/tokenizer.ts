import Markdoc from "@markdoc/markdoc";

type Tokenizer = InstanceType<typeof Markdoc.Tokenizer>;

/** A Markdown token as the Markdoc tokenizer returns it. */
export type Token = ReturnType<Tokenizer["tokenize"]>[number];

/** The parts of the Markdown tokenizer's inline state that the guard reads. */
interface InlineState {
  src: string;
  pos: number;
  level: number;
  md?: { options?: { maxNesting?: number } };
}

type InlineRule = (state: InlineState, silent: boolean) => boolean;

interface NamedRule {
  name?: unknown;
  fn?: unknown;
}

interface InlineRuler {
  __rules__?: NamedRule[];
  at?(name: string, fn: InlineRule): void;
}

/** The name Markdoc registers its inline tag rule under. */
const TAG_RULE = "containers";

/** The tokenizer's default nesting limit, used when the options do not carry one. */
const DEFAULT_MAX_NESTING = 100;

/** `{% /name %}`: a closing tag, which lowers the nesting level. */
const CLOSING_TAG = /\{%\s*\//y;

/**
 * Keeps unclosed inline tags from reaching the tokenizer's nesting limit.
 *
 * Every opening tag in a paragraph (`{% a %}`) raises the inline nesting
 * level, and nothing lowers it until the tag is closed. Markdoc releases
 * before 0.5.11 carry a tokenizer whose inline loop never ends once the level
 * reaches the limit (100) with text still to read, so about a hundred unclosed
 * tags in one paragraph hung the parse. The dependency range starts at a fixed
 * release; this guard covers an install that still resolves an older one, and
 * makes every release behave the same.
 *
 * The tag rule is wrapped so that it declines one level below the limit. From
 * there on tag syntax in that run of inline content is left as text, except
 * closing tags, which only lower the level. The rest of the document, and the
 * other inline rules in that run, keep working.
 *
 * The wrapper reaches into the tokenizer's Markdown parser, which Markdoc does
 * not document. If a release changes that shape the tokenizer is returned
 * unguarded; such a release is newer than the fix.
 */
export function guardInlineNesting<T extends object>(tokenizer: T): T {
  try {
    const ruler = (tokenizer as { parser?: { inline?: { ruler?: InlineRuler } } }).parser?.inline?.ruler;
    const original = ruler?.__rules__?.find((rule) => rule?.name === TAG_RULE)?.fn;
    if (!ruler || typeof ruler.at !== "function" || typeof original !== "function") return tokenizer;
    const tagRule = original as InlineRule;
    ruler.at(TAG_RULE, (state, silent) => {
      const limit = state.md?.options?.maxNesting ?? DEFAULT_MAX_NESTING;
      // A silent call only measures the tag, and the parser raises the level by one around it.
      const level = silent ? state.level - 1 : state.level;
      if (level >= limit - 1) {
        CLOSING_TAG.lastIndex = state.pos;
        if (!CLOSING_TAG.test(state.src)) return false;
      }
      return tagRule(state, silent);
    });
  } catch {
    // Not the parser shape this guard knows: leave the tokenizer as it is.
  }
  return tokenizer;
}

/** The parts of the Markdown tokenizer's block state that the block guard reads and restores. */
interface BlockState {
  level: number;
  line: number;
  tokens: Array<{ type?: unknown; nesting?: unknown }>;
  md?: { options?: { maxNesting?: number } };
}

type BlockRule = (state: BlockState, startLine: number, endLine: number, silent: boolean) => boolean;

interface BlockRuler {
  __rules__?: Array<NamedRule & { alt?: unknown }>;
  at?(name: string, fn: BlockRule, options?: { alt?: string[] }): void;
}

/** The name Markdoc registers its block tag rule (a tag alone on its lines) under. */
const BLOCK_TAG_RULE = "annotations";

/**
 * Keeps unclosed block tags from reaching the tokenizer's nesting limit.
 *
 * Every opening tag alone on its line (`{% a %}`) raises the block nesting
 * level until it is closed. Once the level reaches the limit (100), the
 * Markdown tokenizer skips every line that is left, so a hundred unclosed
 * block tags dropped the rest of the document without an error.
 *
 * The block tag rule is wrapped so that it does not open a tag that would
 * reach the limit: the line is read as a paragraph instead, where it is an
 * inline tag that ends with the paragraph. Up to 99 open tags parse as before.
 * As with `guardInlineNesting`, a tokenizer of another shape is returned
 * unguarded.
 */
export function guardBlockNesting<T extends object>(tokenizer: T): T {
  try {
    const ruler = (tokenizer as { parser?: { block?: { ruler?: BlockRuler } } }).parser?.block?.ruler;
    const rule = ruler?.__rules__?.find((entry) => entry?.name === BLOCK_TAG_RULE);
    const original = rule?.fn;
    if (!ruler || typeof ruler.at !== "function" || typeof original !== "function") return tokenizer;
    const tagRule = original as BlockRule;
    const alt = Array.isArray(rule?.alt) ? (rule.alt as string[]) : [];
    // `at` replaces the rule's `alt` list too: keep it, so a tag still ends a paragraph or a quote.
    ruler.at(BLOCK_TAG_RULE, (state, startLine, endLine, silent) => {
      const line = state.line;
      const count = state.tokens.length;
      const matched = tagRule(state, startLine, endLine, silent);
      if (!matched || silent) return matched;
      const limit = state.md?.options?.maxNesting ?? DEFAULT_MAX_NESTING;
      const pushed = state.tokens[state.tokens.length - 1];
      if (state.level >= limit && state.tokens.length === count + 1 && pushed?.nesting === 1) {
        // Undo the opening tag: the Markdown state pushed one token and raised the level by one.
        state.tokens.pop();
        state.level -= 1;
        state.line = line;
        return false;
      }
      return matched;
    }, { alt });
  } catch {
    // Not the parser shape this guard knows: leave the tokenizer as it is.
  }
  return tokenizer;
}

/** The deepest nesting of lists, maps and function calls one tag may hold. */
export const MAX_VALUE_DEPTH = DEFAULT_MAX_NESTING;

/** The message of the syntax error a tag nested deeper than `MAX_VALUE_DEPTH` renders. */
export const VALUE_DEPTH_MESSAGE = `Values nested more than ${MAX_VALUE_DEPTH} levels deep`;

const OPEN = "{%";
const CLOSE = "%}";

// Character codes the scans below compare.
const QUOTE = 34; // "
const BACKSLASH = 92; // \
const PERCENT = 37; // %

/** `[`, `{` or `(`: a list, a map or a function call opens. */
const opensValue = (code: number) => code === 91 || code === 123 || code === 40;
/** `]`, `}` or `)`: a list, a map or a function call closes. */
const closesValue = (code: number) => code === 93 || code === 125 || code === 41;

/**
 * How many characters the searches below read one at a time before they hand
 * the rest to the engine's string search: a stop that close (a string next to
 * a string) costs less read by hand than a call to the engine.
 */
const NEAR = 16;

/**
 * Where the tag that opens at `start` ends: the index of its `%}`, as Markdoc's
 * `findTagEnd` finds it (the first `%}` outside a `"` string, a backslash in a
 * string escaping the character after it), or null for a tag that never ends.
 *
 * Markdoc steps through the source one character at a time and calls a
 * function at each; this goes from one `"`, `\` or `%}` to the next, with the
 * engine's own string search past the first few characters, each search
 * bounded by the next stop, so it reads the same characters in a fraction of
 * the time and stays linear in the tag's length. The inline guard runs it on
 * every opener it meets and the block guard on a line it is asked to make a
 * token for, so for an opener that never closes or closes far down, which
 * Markdoc scans to the end each time, it is what the guards add to that scan.
 */
function findTagEnd(source: string, start: number): number | null {
  // The first `%}` at or after `pos`.
  let close = source.indexOf(CLOSE, start);
  let pos = start;
  while (close >= 0) {
    // Outside a string the tag ends at that `%}`, unless a `"` before it opens a string.
    const quote = firstBefore(source, '"', pos, close);
    if (quote < 0) return close;
    // A string that never ends holds every later `%}`.
    pos = afterString(source, quote + 1);
    if (pos < 0) return null;
    if (close < pos) close = source.indexOf(CLOSE, pos);
  }
  return null;
}

/** The index of the first `char` in `source` from `from` up to `to`, or -1. */
function firstBefore(source: string, char: string, from: number, to: number): number {
  const code = char.charCodeAt(0);
  const near = from + NEAR < to ? from + NEAR : to;
  for (let pos = from; pos < near; pos++) if (source.charCodeAt(pos) === code) return pos;
  if (near >= to) return -1;
  // The search runs on the slice up to `to`, so it stops there.
  const at = source.slice(near, to).indexOf(char);
  return at < 0 ? -1 : near + at;
}

/**
 * Where the string that `pos` is in (just after its opening `"`) ends: the
 * index after the first `"` that no backslash escapes, or -1 for a string
 * that never ends.
 */
function afterString(source: string, pos: number): number {
  // The first `"` at or after `pos` once searched (-1 for none), -2 before.
  let quote = -2;
  for (;;) {
    const near = pos + NEAR < source.length ? pos + NEAR : source.length;
    for (; pos < near; pos++) {
      const code = source.charCodeAt(pos);
      if (code === QUOTE) return pos + 1;
      // The backslash escapes the character after it, whatever it is.
      if (code === BACKSLASH) pos++;
    }
    if (pos >= source.length) return -1;
    if (quote < pos && quote !== -1) quote = source.indexOf('"', pos);
    if (quote < 0) return -1;
    const escape = firstBefore(source, "\\", pos, quote);
    if (escape < 0) return quote + 1;
    pos = escape + 2;
  }
}

/**
 * Whether the lists, maps and function calls in `source` from `from` to `to`
 * (a tag's inner text, which holds no `%}` outside a string) nest more than
 * `MAX_VALUE_DEPTH` deep outside strings. It stops at the first level past
 * that, so a tag that ends far down and nests too deep near its start is read
 * only up to there.
 */
function nestsTooDeep(source: string, from: number, to: number): boolean {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let pos = from; pos < to; pos++) {
    const code = source.charCodeAt(pos);
    if (inString) {
      if (escaped) escaped = false;
      else if (code === BACKSLASH) escaped = true;
      else if (code === QUOTE) inString = false;
      continue;
    }
    if (code === QUOTE) inString = true;
    else if (opensValue(code)) {
      if (++depth > MAX_VALUE_DEPTH) return true;
    } else if (closesValue(code) && depth > 0) depth -= 1;
  }
  return false;
}

/**
 * Where the tag that opens at each of `openers` (positions of `{%` in
 * `source`, ascending) ends, as Markdoc's `findTagEnd` finds it from there, or
 * null. One pass from the end of `source` carries where a scan would stop
 * from each state it can be in at a position (outside a string, inside one,
 * just after a backslash inside one), so the cost is linear in `source`
 * however many openers never close, where a scan from each opener would run to
 * the end of the source once for each of them.
 */
function tagEnds(source: string, openers: readonly number[]): Array<number | null> {
  const ends: Array<number | null> = new Array(openers.length).fill(null);
  // Where a scan stops that is at the position after `pos` in each state, -1 for never; each step moves them to `pos`.
  let normal = -1;
  let string = -1;
  let escape = -1;
  let next = openers.length - 1;
  for (let pos = source.length - 1; pos >= 0 && next >= 0; pos--) {
    const code = source.charCodeAt(pos);
    const fromNormal = code === QUOTE ? string : code === PERCENT && source.startsWith(CLOSE, pos) ? pos : normal;
    const fromString = code === QUOTE ? normal : code === BACKSLASH ? escape : string;
    escape = string;
    string = fromString;
    normal = fromNormal;
    if (openers[next] === pos) {
      ends[next] = normal < 0 ? null : normal;
      next -= 1;
    }
  }
  return ends;
}

/** The parts of the Markdown tokenizer's inline and block state the value guard writes to. */
interface PushState {
  push(type: string, tag: string, nesting: number): { meta?: unknown; map?: unknown };
}

interface ValueInlineState extends InlineState, PushState {}

interface ValueBlockState extends BlockState, PushState {
  src: string;
  bMarks: number[];
  eMarks: number[];
  tShift: number[];
}

/** A fence token as Markdoc's core rule reads and writes it. */
interface FenceToken {
  type?: unknown;
  map?: unknown;
  info?: unknown;
  content?: unknown;
  children?: unknown;
  errors?: Array<{ id: string; level: string; message: string }>;
}

type CoreRule = (state: { tokens: FenceToken[] }) => unknown;

interface CoreRuler {
  __rules__?: NamedRule[];
  at?(name: string, fn: CoreRule): void;
}

/** The name Markdoc registers its core rule (tags in fence info and fence content) under. */
const FENCE_TAG_RULE = "annotations";

/** An error token's metadata, as Markdoc's tag rules write it. */
const errorMeta = (location: unknown) => ({ error: { message: VALUE_DEPTH_MESSAGE, location } });

/**
 * Keeps tags whose values nest deeper than `MAX_VALUE_DEPTH` from reaching
 * Markdoc's tag parser.
 *
 * Markdoc parses a tag's attribute values and function arguments, and
 * resolves them during the transform, by recursion: a list nested 2,000 deep
 * in an annotation, a partial's `variables` or a condition overflowed the call
 * stack in the transform, and 10,000 levels already in the parse, so the whole
 * document threw. Such a tag becomes the same error token that tag syntax the
 * parser cannot read becomes, and renders as a tag syntax error in its place
 * (inline or on its own line); everything around it parses as before. Tags
 * inside a code block are read the same way: one nested too deep becomes an
 * error child of the fence, and a fence's own annotation nested too deep is
 * left out and reported in the fence's errors, as a fence annotation the
 * parser cannot read is.
 *
 * The depth is counted in the tag's text, outside strings, before anything
 * parses it, so a tag at most `MAX_VALUE_DEPTH` deep parses exactly as before.
 * What the guard adds stays small next to Markdoc's own search for a tag's end,
 * which runs once per rule that meets an opener and grows with the square of
 * the source when many openers never close or close far down: an opener that
 * never ends is declined here (the block rule after one native search, the
 * inline rule after `findTagEnd`), as Markdoc's rule declines it after its
 * search, so Markdoc does not search a second time; the block rule asks
 * Markdoc's rule at most once for a line it declines, and only the call that
 * makes a token counts the depth; and the ends of the tags in a fence's
 * content come from one pass over it. As with the other guards, a tokenizer
 * of another shape is returned unguarded.
 */
export function guardValueNesting<T extends object>(tokenizer: T): T {
  const parser = (tokenizer as { parser?: { inline?: { ruler?: InlineRuler }; block?: { ruler?: BlockRuler }; core?: { ruler?: CoreRuler } } }).parser;
  try {
    const ruler = parser?.inline?.ruler;
    const original = ruler?.__rules__?.find((rule) => rule?.name === TAG_RULE)?.fn;
    if (ruler && typeof ruler.at === "function" && typeof original === "function") {
      const tagRule = original as InlineRule;
      ruler.at(TAG_RULE, (state, silent) => {
        if (state.src.startsWith(OPEN, state.pos)) {
          const end = findTagEnd(state.src, state.pos);
          // Markdoc's rule looks for the end from the same place, the same way, and declines a tag
          // that never ends: decline it here, so an unclosed opener is not scanned a second time.
          if (end === null) return false;
          if (nestsTooDeep(state.src, state.pos + OPEN.length, end)) {
            if (!silent) (state as ValueInlineState).push("error", "", 0).meta = errorMeta(null);
            state.pos = end + CLOSE.length;
            return true;
          }
        }
        return tagRule(state, silent);
      });
    }
  } catch {
    // Not the parser shape this guard knows: leave the rule as it is.
  }
  try {
    const ruler = parser?.block?.ruler;
    const rule = ruler?.__rules__?.find((entry) => entry?.name === BLOCK_TAG_RULE);
    const original = rule?.fn;
    if (ruler && typeof ruler.at === "function" && typeof original === "function") {
      const tagRule = original as BlockRule;
      const alt = Array.isArray(rule?.alt) ? (rule.alt as string[]) : [];
      ruler.at(BLOCK_TAG_RULE, (blockState, startLine, endLine, silent) => {
        const state = blockState as ValueBlockState;
        const start = state.bMarks[startLine] + state.tShift[startLine];
        if (state.src.startsWith(OPEN, start)) {
          // As in the inline rule: Markdoc's rule searches for the tag's end and declines a tag that
          // never ends. With no `%}` after the opener, decline it after one native search.
          if (!state.src.includes(CLOSE, start)) return false;
          // Asked without making a token, Markdoc's rule parses nothing, and it gives a tag nested too
          // deep the answer this guard would: only the call that makes a token needs the depth.
          if (!silent) {
            // A tag that ends on its own line (searched on the line alone) is short: its depth is
            // counted first, and Markdoc is asked whether it reads the line as a block tag only when
            // that matters. A tag that runs past its line, or never ends, Markdoc searches to its end
            // anyway: it is asked first (without making a token, and never again after a no, which holds
            // for the call that makes one too), so that on lines that each open a variable (`{% $a`)
            // with a `%}` far down, which it declines, no second pass over the rest of the source is
            // added for each line. A line it reads as a block tag takes the lines up to the tag's end.
            const onLine = findTagEnd(state.src.slice(0, state.eMarks[startLine]), start);
            if (onLine === null && !tagRule(state, startLine, endLine, true)) return false;
            const end = onLine ?? findTagEnd(state.src, start);
            if (end !== null && nestsTooDeep(state.src, start + OPEN.length, end)) {
              if (onLine !== null && !tagRule(state, startLine, endLine, true)) return false;
              const lines = state.src.slice(start, end + CLOSE.length).split("\n").length;
              const token = state.push("error", "", 0);
              token.meta = errorMeta({ start: { offset: start + OPEN.length }, end: { offset: end } });
              token.map = [startLine, startLine + lines];
              state.line += lines;
              return true;
            }
          }
        }
        return tagRule(state, startLine, endLine, silent);
      }, { alt });
    }
  } catch {
    // Not the parser shape this guard knows: leave the rule as it is.
  }
  try {
    const ruler = parser?.core?.ruler;
    const original = ruler?.__rules__?.find((rule) => rule?.name === FENCE_TAG_RULE)?.fn;
    if (ruler && typeof ruler.at === "function" && typeof original === "function") {
      const fenceRule = original as CoreRule;
      ruler.at(FENCE_TAG_RULE, (state) => {
        const restore: Array<() => void> = [];
        for (const token of state.tokens) {
          if (token.type === "fence" && token.map) restore.push(...hideDeepFenceTags(token));
        }
        try {
          return fenceRule(state);
        } finally {
          for (const undo of restore) undo();
        }
      });
    }
  } catch {
    // Not the parser shape this guard knows: leave the rule as it is.
  }
  return tokenizer;
}

/**
 * Hides the tags of a fence that nest too deep from Markdoc's core rule, and
 * returns what puts them back once it has run. An annotation in the fence's
 * info is cut from the info (and reported in the fence's errors); a tag in
 * its content is blanked, which Markdoc reads as an error child, which then
 * takes the nesting message and the tag's own text.
 */
function hideDeepFenceTags(token: FenceToken): Array<() => void> {
  const undo: Array<() => void> = [];
  const info = token.info;
  if (typeof info === "string") {
    const at = info.indexOf(OPEN);
    if (at >= 0) {
      // Markdoc reads the annotation up to its end, or to the end of the info when it has none.
      const end = findTagEnd(info, at);
      if (nestsTooDeep(info, at + OPEN.length, end ?? info.length)) {
        token.info = info.slice(0, at);
        undo.push(() => {
          token.info = info;
          (token.errors ??= []).push({ id: "fence-tag-error", level: "error", message: `Syntax error in fence tag: ${VALUE_DEPTH_MESSAGE}` });
        });
      }
    }
  }
  const content = token.content;
  // Without a `%}` no tag in the content ends, and Markdoc reads none.
  if (typeof content !== "string" || !content.includes(OPEN) || !content.includes(CLOSE)) return undo;
  const openers: number[] = [];
  for (let at = content.indexOf(OPEN); at >= 0; at = content.indexOf(OPEN, at + 1)) openers.push(at);
  const ends = tagEnds(content, openers);
  const deep: Array<{ start: number; end: number }> = [];
  // The tags Markdoc's `parseTags` finds in the content, found the same way: from an opener that
  // never ends it goes on three characters later, from a tag after its `%}`.
  let next = 0;
  openers.forEach((start, index) => {
    if (start < next) return;
    const end = ends[index];
    if (end === null) {
      next = start + OPEN.length + 1;
      return;
    }
    if (nestsTooDeep(content, start + OPEN.length, end)) deep.push({ start, end });
    next = end + CLOSE.length;
  });
  if (deep.length === 0) return undo;
  let blanked = "";
  let from = 0;
  for (const { start, end } of deep) {
    const inner = content.slice(start + OPEN.length, end);
    blanked += content.slice(from, start + OPEN.length) + inner.replace(/[^\n]/g, " ");
    from = end;
  }
  token.content = blanked + content.slice(from);
  undo.push(() => {
    token.content = content;
    if (!Array.isArray(token.children)) return;
    const byStart = new Map(deep.map((tag) => [tag.start, tag]));
    for (const child of token.children as Array<{ type?: unknown; start?: unknown; end?: unknown; info?: unknown; meta?: unknown }>) {
      const match = byStart.get(child.start as number);
      if (!match || child.type !== "error") continue;
      child.info = content.slice(match.start, match.end + CLOSE.length);
      const location = (child.meta as { error?: { location?: unknown } } | undefined)?.error?.location ?? null;
      child.meta = errorMeta(location);
    }
  });
  return undo;
}

/** Emphasis tokens: `*em*`, `**strong**` and `~~s~~`. */
const EMPHASIS = /^(?:em|strong|s)_(?:open|close)$/;

/** Emphasis nested deeper than this is left as the characters that wrote it. */
const MAX_EMPHASIS_DEPTH = DEFAULT_MAX_NESTING;

/**
 * Leaves emphasis nested deeper than `MAX_EMPHASIS_DEPTH` as text.
 *
 * The Markdown tokenizer caps the nesting of inline tags and links, but not of
 * emphasis, which it pairs after the fact: `**` repeated 2,000 times around a
 * word (8KB) nested 2,000 elements, and parsing or transforming that overflowed
 * the call stack. Past the cap, an opening token and its closing token become
 * text tokens holding their markup (`**`, `_`, `~~`), so the characters show
 * as written and everything around them renders as before. Emphasis tokens
 * always come in matching pairs, so a stack of them finds each closing token.
 * Returns `tokens` itself; the inline tokens' children are changed in place.
 */
export function limitEmphasisNesting(tokens: Token[]): Token[] {
  for (const token of tokens) {
    if (Array.isArray(token.children)) limitEmphasisNesting(token.children);
  }
  // Only inline content holds emphasis, and only its own children list.
  const open: boolean[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (!EMPHASIS.test(token.type)) continue;
    if (token.nesting === 1) {
      const flatten = depth >= MAX_EMPHASIS_DEPTH;
      open.push(flatten);
      if (flatten) toText(token);
      else depth += 1;
    } else if (token.nesting === -1) {
      if (open.pop()) toText(token);
      else depth -= 1;
    }
  }
  return tokens;
}

/** Turns an emphasis token into a text token that holds its markup. */
function toText(token: Token): void {
  Object.assign(token, { type: "text", tag: "", nesting: 0, content: token.markup ?? "" });
}

/**
 * The rules Markdoc adds to the Markdown parser for `{% %}` syntax: block tags
 * plus fence annotations and tags inside fences (`annotations`, a block rule
 * and a core rule), and inline tags, variables and annotations (`containers`).
 */
const TAG_RULES = ["annotations", TAG_RULE];

/** Token types that only tag syntax produces. */
const TAG_TOKEN = /^(?:tag|tag_open|tag_close|annotation|error)$/;

const hasTagTokens = (tokens: Token[]): boolean =>
  tokens.some((token) => TAG_TOKEN.test(token.type) || (Array.isArray(token.children) && hasTagTokens(token.children)));

/**
 * Turns `{% %}` syntax off in a tokenizer, so it reads plain Markdown and
 * leaves `{% ... %}` in the text. Returns false when the tokenizer does not
 * have the shape this relies on (the Markdown parser's `disable`) or still
 * produces tag tokens afterwards.
 */
function disableTagSyntax(tokenizer: Tokenizer): boolean {
  try {
    const parser = (tokenizer as unknown as { parser?: { disable?(names: string[], ignoreInvalid: boolean): unknown } }).parser;
    if (!parser || typeof parser.disable !== "function") return false;
    parser.disable(TAG_RULES, true);
    return !hasTagTokens(tokenizer.tokenize('{% a %}\n\ntext {% $b %} {% c d= %}\n\n```js {% e=1 %}\n{% f %}\n```\n'));
  } catch {
    return false;
  }
}

export interface TokenizeOptions {
  /** `false` reads `{% ... %}` as plain text: no tags, variables, functions or annotations. Default `true`. */
  tagSyntax?: boolean;
}

let tokenizer: Tokenizer | undefined;
let plainTokenizer: Tokenizer | undefined;

/**
 * Tokenizes Markdown with the package's shared, guarded Markdoc tokenizer (one
 * with tag syntax, one without), with emphasis past the depth cap left as text.
 */
export function tokenize(source: string, options: TokenizeOptions = {}): Token[] {
  return limitEmphasisNesting(tokenizeRaw(source, options));
}

function tokenizeRaw(source: string, options: TokenizeOptions): Token[] {
  tokenizer ??= guardBlockNesting(guardInlineNesting(guardValueNesting(new Markdoc.Tokenizer())));
  if (options.tagSyntax !== false) return tokenizer.tokenize(source);
  if (!plainTokenizer) {
    const plain = new Markdoc.Tokenizer();
    if (disableTagSyntax(plain)) {
      plainTokenizer = plain;
    } else {
      // eslint-disable-next-line no-console
      console.warn("[@vaneui/md] tagSyntax: false is not supported by the installed @markdoc/markdoc; tags stay on.");
      plainTokenizer = tokenizer;
    }
  }
  return plainTokenizer.tokenize(source);
}
