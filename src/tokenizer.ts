import Markdoc from "@markdoc/markdoc";
import { hideComments } from "./comments";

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

/** Markdoc before 0.5.11 loops forever at 100 open inline tags, so the rule declines the last one. */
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

/** At 100 open block tags the tokenizer drops the rest of the document, so the last one is read as inline. */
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

export const OPEN = "{%";
export const CLOSE = "%}";

// Character codes the scans below compare.
const QUOTE = 34; // "
const BACKSLASH = 92; // \
const PERCENT = 37; // %

/** `[`, `{` or `(`: a list, a map or a function call opens. */
const opensValue = (code: number) => code === 91 || code === 123 || code === 40;
/** `]`, `}` or `)`: a list, a map or a function call closes. */
const closesValue = (code: number) => code === 93 || code === 125 || code === 41;

/** Reading a few characters by hand costs less than a call to the engine's search. */
const NEAR = 16;

/** Finds a tag's end where Markdoc does, but jumps between `"`, `\` and `%}`, which is much faster. */
export function findTagEnd(source: string, start: number): number | null {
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

/** The index after the string's closing `"`, or -1. */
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

/** Stops at the first level past the limit, so a long tag is not read to its end. */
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

/** One pass from the end gives every opener its tag's end, so many open tags still cost linear time. */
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

/** Markdoc reads values by recursion, so a tag nested too deep becomes a syntax error instead. */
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
          // Markdoc would scan to the end again and decline the tag too.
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
          // Without a `%}` ahead Markdoc declines the line too, after a slower search.
          if (!state.src.includes(CLOSE, start)) return false;
          // A silent call parses nothing, so only the call that makes a token needs the depth.
          if (!silent) {
            // Markdoc searches a tag that runs past its line anyway, so it is asked first, and only once.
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

/** Hides a fence's too deep tags from Markdoc's rule. Returns what puts them back. */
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
  // Goes on as Markdoc does: three characters after an open tag, or after a tag's `%}`.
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

/** The tokenizer does not cap emphasis, and thousands of levels overflow the stack, so the rest stays text. */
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

/** The rules Markdoc adds to its Markdown parser for `{% %}` syntax. */
const TAG_RULES = ["annotations", TAG_RULE];

/** Token types that only tag syntax produces. */
const TAG_TOKEN = /^(?:tag|tag_open|tag_close|annotation|error)$/;

const hasTagTokens = (tokens: Token[]): boolean =>
  tokens.some((token) => TAG_TOKEN.test(token.type) || (Array.isArray(token.children) && hasTagTokens(token.children)));

/** False when this release of Markdoc does not allow it. */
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
  /** Whether more of the source may follow: an HTML comment it ends in is hidden while it is written. */
  streaming?: boolean;
}

/** One tokenizer for each pair of options, made on first use. */
const tokenizers = new Map<string, Tokenizer>();

/** Every parse goes through here: Markdoc's own tokenizer has no nesting guards. */
export function tokenize(source: string, options: TokenizeOptions = {}): Token[] {
  return limitEmphasisNesting(tokenizerFor(options).tokenize(withoutByteOrderMark(source)));
}

/** A byte order mark would make the first line a paragraph, whatever it is. */
export function withoutByteOrderMark(source: string): string {
  return source.startsWith("\uFEFF") ? source.slice(1) : source;
}

function tokenizerFor({ tagSyntax = true, streaming = false }: TokenizeOptions): Tokenizer {
  const key = `${tagSyntax} ${streaming}`;
  let tokenizer = tokenizers.get(key);
  if (!tokenizer) {
    tokenizer = tagSyntax
      ? hideComments(guardBlockNesting(guardInlineNesting(guardValueNesting(new Markdoc.Tokenizer()))), streaming)
      : plainTokenizer(streaming);
    tokenizers.set(key, tokenizer);
  }
  return tokenizer;
}

/** A tokenizer that reads tag syntax as text, or the usual one when Markdoc does not allow it. */
function plainTokenizer(streaming: boolean): Tokenizer {
  const plain = new Markdoc.Tokenizer();
  if (disableTagSyntax(plain)) return hideComments(plain, streaming);
  // eslint-disable-next-line no-console
  console.warn("[@vaneui/md] tagSyntax: false is not supported by the installed @markdoc/markdoc; tags stay on.");
  return tokenizerFor({ streaming });
}
