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
  tokenizer ??= guardBlockNesting(guardInlineNesting(new Markdoc.Tokenizer()));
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
