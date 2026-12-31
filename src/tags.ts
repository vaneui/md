import Markdoc, {
  type Config,
  type Node,
  type RenderableTreeNodes,
  type Schema,
  type Tag,
  type ValidationError,
} from "@markdoc/markdoc";
import type { MdPartial } from "./types";
import { CLOSE as TAG_CLOSE, findTagEnd, OPEN as TAG_OPEN, tokenize, type Token } from "./tokenizer";

// Markdown cannot read these keys, and the tag drops them from `variables`, so it cannot set them.

/** The chain of partials being rendered, outermost first. */
const PARTIAL_CHAIN = "$$vaneui:partialChain";
/** The partial budget of the transform, shared by every partial on every chain. */
const PARTIAL_BUDGET = "$$vaneui:partialBudget";
/** Set while link text is transformed, so a partial there cannot nest a second link. */
const IN_LINK = "$$vaneui:inLink";
/** The current partial's name, as Markdoc's built-in tag sets it. */
const PARTIAL_FILENAME = "$$partial:filename";
const RESERVED_VARIABLES: ReadonlySet<string> = new Set([PARTIAL_CHAIN, PARTIAL_BUDGET, IN_LINK, PARTIAL_FILENAME]);

/** Maximum partial nesting depth, matching the `vaneui` fence spec depth cap. */
const MAX_PARTIAL_DEPTH = 16;

/** Stops a partial that uses itself several times from fanning out within the depth cap. */
const MAX_PARTIALS = 1000;

/** Tags that are self-closing by definition, so the parse treats them that way. */
const SELF_CLOSING_TAGS: readonly string[] = ["include", "partial"];

/** Number of parsed Markdown-string partials kept across renders. */
const PARSE_CACHE_ENTRIES = 100;

/** In characters of name plus source: a parsed document takes many times its source in memory. */
const PARSE_CACHE_SIZE = 2_000_000;

/** A partial whose name and source are longer than this is parsed on every use, never cached. */
const PARSE_CACHE_ENTRY_SIZE = 250_000;

/** One partial on the render chain. */
interface PartialChainEntry {
  file: string;
  /** Every variable the partials on the chain have set so far, this one's last. */
  variables: Record<string, unknown>;
}

/** A GitBook-style `{% include "x.md" %}` is never closed, and Markdoc would nest the rest of the page in it. */
function selfCloseTags(tokens: Token[], names: ReadonlySet<string>): Token[] {
  let result: Token[] | undefined;
  tokens.forEach((token, index) => {
    if (token.children) token.children = selfCloseTags(token.children, names);
    const tag: unknown = token.meta?.tag;
    const named = typeof tag === "string" && names.has(tag);
    if (named && token.type === "tag_close") {
      result ??= tokens.slice(0, index);
      return;
    }
    if (named && token.type === "tag_open") {
      token.type = "tag";
      token.nesting = 0;
    }
    result?.push(token);
  });
  return result ?? tokens;
}

/** A closing token for the tag `open` leaves open, which gets the error Markdoc reports for it. */
function closingToken(open: Token): Token {
  const tag: unknown = open.meta?.tag;
  open.errors = [
    ...(open.errors ?? []),
    { id: "missing-closing", level: "critical", message: `Node '${String(tag)}' is missing closing` },
  ];
  // Built from the opening token, so it has the tokenizer's own token shape.
  const close: Token = Object.create(Object.getPrototypeOf(open) as object);
  return Object.assign(close, open, {
    type: "tag_close",
    nesting: -1,
    meta: { tag },
    attrs: null,
    map: null,
    children: null,
    content: "",
    errors: undefined,
  });
}

/** A tag left open in a paragraph or a list item ends there; Markdoc would swallow the blocks after it. */
function closeOpenTags(tokens: Token[], closeAtEnd: boolean): Token[] {
  const open: Token[] = [];
  let result: Token[] | undefined;
  const closeTags = (index: number) => {
    while (open.length > 0 && open[open.length - 1].type === "tag_open") {
      result ??= tokens.slice(0, index);
      result.push(closingToken(open.pop() as Token));
    }
  };
  tokens.forEach((token, index) => {
    if (token.children) token.children = closeOpenTags(token.children, true);
    if (token.type === "tag_close") {
      // Markdoc pairs a closing tag only with the innermost open tag of the same name.
      const last = open[open.length - 1];
      if (last?.type === "tag_open" && last.meta?.tag === token.meta?.tag) open.pop();
    } else if ((token.nesting ?? 0) < 0) {
      closeTags(index);
      open.pop();
    } else if ((token.nesting ?? 0) > 0) {
      open.push(token);
    }
    result?.push(token);
  });
  if (closeAtEnd) closeTags(tokens.length);
  return result ?? tokens;
}

export interface ParseMarkdownOptions {
  /** File name recorded in node locations (`Markdoc.parse`'s `file`). */
  file?: string;
  /** Tag names that never take children. Default: `include` and `partial`. */
  selfClosingTags?: readonly string[];
  /** `false` leaves `{% ... %}` in the text. Default: `true`. */
  tagSyntax?: boolean;
  /** Hides a comment the source ends in, which `MdStream` may still be receiving. */
  streaming?: boolean;
}

/** Markdoc drops the 0 an ordered list starts at, since it is falsy, so it goes through the parse as text. */
const ZERO = "0";

function keepZeroStart(tokens: Token[]): boolean {
  let found = false;
  for (const { type, attrs } of tokens) {
    const start = type === "ordered_list_open" ? attrs?.find(([name]) => name === "start") : undefined;
    if (!start || Number(start[1]) !== 0) continue;
    start[1] = ZERO;
    found = true;
  }
  return found;
}

/** The text after a fence's language, without the annotation: `title="x" {1,3}`. */
function fenceMeta(info: string, tagSyntax: boolean): string {
  const open = tagSyntax ? info.indexOf(TAG_OPEN) : -1;
  const end = open < 0 ? null : findTagEnd(info, open);
  const written = open < 0 ? info : info.slice(0, open) + (end === null ? "" : info.slice(end + TAG_CLOSE.length));
  return written.replace(/^[^ ]*/, "").trim();
}

/** Markdoc reads the language alone, so the rest of the info goes with the fence's annotation. */
function addFenceMeta(tokens: Token[], tagSyntax: boolean): void {
  for (const token of tokens) {
    if (token.type !== "fence" || !token.info) continue;
    const value = fenceMeta(token.info, tagSyntax);
    if (value === "") continue;
    const meta = { type: "attribute", name: "meta", value };
    token.meta = { ...token.meta, attributes: [meta, ...(token.meta?.attributes ?? [])] };
  }
}

/** `Markdoc.parse`, but `include` and `partial` take no children and an open tag ends with its container. */
export function parseMarkdown(source: string, options: ParseMarkdownOptions = {}): Node {
  const tokens = markdownTokens(source, options);
  addFenceMeta(tokens, options.tagSyntax !== false);
  const startsAtZero = keepZeroStart(tokens);
  const document = Markdoc.parse(tokens, options.file);
  if (startsAtZero) {
    for (const node of document.walk()) if (node.type === "list" && node.attributes.start === ZERO) node.attributes.start = 0;
  }
  return document;
}

/** The tokens `parseMarkdown` builds the document from: self-closing tags applied, open tags closed. */
export function markdownTokens(source: string, options: Omit<ParseMarkdownOptions, "file"> = {}): Token[] {
  const { selfClosingTags = SELF_CLOSING_TAGS, tagSyntax, streaming } = options;
  let tokens = tokenize(source, { tagSyntax, streaming });
  if (selfClosingTags.length > 0) tokens = selfCloseTags(tokens, new Set(selfClosingTags));
  return closeOpenTags(tokens, false);
}

/** `include` and `partial`, unless `config.tags` or a preset replaces them. */
export function selfClosingTagNames(tags: Record<string, unknown> | undefined): string[] {
  const names: string[] = [];
  if (tags?.include === includeTag) names.push("include");
  if (tags?.partial === partialTag) names.push("partial");
  return names;
}

interface CachedPartial {
  ast: Node;
  /** Name length plus source length, counted against `PARSE_CACHE_SIZE`. */
  size: number;
}

/** Least recently used first. Safe to share: Markdoc never modifies the document it transforms. */
const parseCache = new Map<string, CachedPartial>();
let parseCacheSize = 0;

function parsePartial(name: string, source: string, selfClosingTags: readonly string[]): Node {
  const size = name.length + source.length;
  if (size > PARSE_CACHE_ENTRY_SIZE) return parseMarkdown(source, { file: name, selfClosingTags });
  const key = JSON.stringify([name, source, [...selfClosingTags].sort()]);
  const cached = parseCache.get(key);
  if (cached) {
    parseCache.delete(key);
    parseCache.set(key, cached);
    return cached.ast;
  }
  const ast = parseMarkdown(source, { file: name, selfClosingTags });
  parseCache.set(key, { ast, size });
  parseCacheSize += size;
  // The new entry is last and fits on its own, so it is never evicted here.
  for (const [oldest, entry] of parseCache) {
    if (parseCache.size <= PARSE_CACHE_ENTRIES && parseCacheSize <= PARSE_CACHE_SIZE) break;
    parseCache.delete(oldest);
    parseCacheSize -= entry.size;
  }
  return ast;
}

function defineValue(target: object, key: string, value: unknown): void {
  // defineProperty, not assignment, so a name like `__proto__` stays a plain key.
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Parses a Markdown partial on first use, through a cache that renders share. */
export function preparePartials(
  partials: Record<string, MdPartial> | undefined,
  selfClosingTags: readonly string[] = SELF_CLOSING_TAGS,
): Record<string, MdPartial> | undefined {
  if (!partials) return undefined;
  const prepared: Record<string, MdPartial> = {};
  for (const [name, value] of Object.entries(partials)) {
    if (typeof value !== "string") {
      defineValue(prepared, name, value);
      continue;
    }
    Object.defineProperty(prepared, name, {
      enumerable: true,
      configurable: true,
      get() {
        const parsed = parsePartial(name, value, selfClosingTags);
        defineValue(prepared, name, parsed);
        return parsed;
      },
      set(next: unknown) {
        defineValue(prepared, name, next);
      },
    });
  }
  return prepared;
}

/** A block card is not valid HTML inside a paragraph, so an inline tag gets the inline error. */
function errorTag(message: string, inline: boolean): Tag {
  return new Markdoc.Tag(inline ? "MdErrorInline" : "MdError", {}, [message]);
}

/** Shows the parser's message where the tag syntax it cannot read stands. */
export function transformError(node: Node): Tag {
  const message = node.errors.find((error) => typeof error?.message === "string" && error.message !== "")?.message;
  return errorTag(message ? `Tag syntax error: ${message}` : "Tag syntax error", node.inline);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasPartial(partials: Record<string, unknown> | undefined, file: string): boolean {
  return !!partials && Object.prototype.hasOwnProperty.call(partials, file) && partials[file] != null;
}

/** Partial tags handled so far in one transform. */
class PartialBudget {
  used = 0;
  /** The limit error has been rendered; later partial tags render nothing. */
  reported = false;
}

/** `Markdoc.transform` makes a new `tags` object per call, so the budget lasts for one transform. */
const budgets = new WeakMap<object, PartialBudget>();

function budgetFor(config: Config): PartialBudget {
  const inherited: unknown = config.variables?.[PARTIAL_BUDGET];
  if (inherited instanceof PartialBudget) return inherited;
  const key: object = config.tags ?? config;
  let budget = budgets.get(key);
  if (!budget) budgets.set(key, (budget = new PartialBudget()));
  return budget;
}

/** The `variables` attribute without the keys the tag sets itself. */
function ownVariablesOf(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value)) return undefined;
  const keys = Object.keys(value);
  if (!keys.some((key) => RESERVED_VARIABLES.has(key))) return value;
  const own: Record<string, unknown> = {};
  for (const key of keys) if (!RESERVED_VARIABLES.has(key)) defineValue(own, key, value[key]);
  return own;
}

/** Arrays, and objects whose prototype is `Object.prototype` or `null`: compared by content. */
function isPlainData(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return true;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sameScalar(a: unknown, b: unknown): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

/** Whether two sets of variables have the same content. Iterative, so deep or cyclic data is safe. */
function sameVariables(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const compared = new Map<object, Set<object>>();
  const pending: [unknown, unknown][] = [[a, b]];
  for (let pair = pending.pop(); pair; pair = pending.pop()) {
    const [x, y] = pair;
    if (sameScalar(x, y)) continue;
    if (!isPlainData(x) || !isPlainData(y) || Array.isArray(x) !== Array.isArray(y)) return false;
    let partners = compared.get(x);
    if (partners?.has(y)) continue;
    if (!partners) compared.set(x, (partners = new Set()));
    partners.add(y);
    if (Array.isArray(x) && Array.isArray(y) && x.length !== y.length) return false;
    const keys = Object.keys(x);
    if (keys.length !== Object.keys(y).length) return false;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(y, key)) return false;
      const xValue = x[key];
      const yValue = y[key];
      if (sameScalar(xValue, yValue)) continue;
      if (!isPlainData(xValue) || !isPlainData(yValue)) return false;
      pending.push([xValue, yValue]);
    }
  }
  return true;
}

/** Whether this partial is already rendering with the same variables, which would never end. */
function repeats(item: unknown, next: PartialChainEntry): boolean {
  if (!isPlainObject(item) || item.file !== next.file || !isPlainObject(item.variables)) return false;
  try {
    return sameVariables(item.variables, next.variables);
  } catch {
    return false;
  }
}

/** `{% partial %}` used inline: paragraphs unwrap into their inline content. */
function inlineContent(parts: Node[]): Node[] | undefined {
  const content: Node[] = [];
  for (const part of parts) {
    for (const child of part.children) {
      if (child.type !== "paragraph") return undefined;
      if (content.length > 0) content.push(new Markdoc.Ast.Node("softbreak"));
      content.push(...child.children);
    }
  }
  return content;
}

function containsLink(nodes: Node[]): boolean {
  for (const node of nodes) {
    if (node.type === "link") return true;
    for (const child of node.walk()) if (child.type === "link") return true;
  }
  return false;
}

/** Marks the link text, so a partial inside it cannot nest a second link. */
export function transformLink(node: Node, config: Config): RenderableTreeNodes {
  // Markdoc also accepts a variables function, which cannot carry the flag.
  const variables: unknown = config.variables;
  const textConfig =
    typeof variables === "function" ? config : { ...config, variables: { ...config.variables, [IN_LINK]: true } };
  const children = node.transformChildren(textConfig);
  const render = node.findSchema(config)?.render;
  if (!render) return children;
  return new Markdoc.Tag(render, node.transformAttributes(config), children);
}

/** Reports a partial that is not in `config.partials` when a document is validated. */
class PartialFile {
  validate(file: unknown, config: Config): ValidationError[] {
    if (typeof file !== "string") {
      return [
        {
          id: "attribute-type-invalid",
          level: "error",
          message:
            "The partial tag's 'file' attribute must be a string naming a partial in `config.partials`, " +
            `got ${file === null ? "null" : typeof file}.`,
        },
      ];
    }
    if (hasPartial(config.partials, file)) return [];
    return [
      {
        id: "attribute-value-invalid",
        level: "error",
        message: `Partial \`${file}\` not found. The 'file' attribute must be set in \`config.partials\``,
      },
    ];
  }
}

/** `{% partial file="name" /%}`. A missing partial, a cycle or too much nesting renders an error in place. */
export const partialTag: Schema = {
  selfClosing: true,
  attributes: {
    file: { type: PartialFile, render: false, required: true },
    variables: { type: Object, render: false },
  },
  transform(node: Node, config: Config) {
    const { file, variables } = node.attributes;
    const inline = node.inline;

    const budget = budgetFor(config);
    if (budget.used >= MAX_PARTIALS) {
      if (budget.reported) return [];
      budget.reported = true;
      const subject = typeof file === "string" && file !== "" ? `Partial "${file}"` : "Partial tag";
      return errorTag(
        `${subject} exceeds the limit of ${MAX_PARTIALS} partial tags per render. ` +
          `It and any later partial tags are not rendered.`,
        inline,
      );
    }
    budget.used++;

    if (!("file" in node.attributes)) {
      return errorTag("Partial tag is missing its file attribute.", inline);
    }
    if (file == null || file === "") {
      return errorTag("Partial tag has an empty file name.", inline);
    }
    if (typeof file !== "string") {
      return errorTag(`Partial file name must be a string, got ${typeof file}.`, inline);
    }

    const storedChain: unknown = config.variables?.[PARTIAL_CHAIN];
    const parentChain: unknown[] = Array.isArray(storedChain) ? storedChain : [];
    const parent = parentChain[parentChain.length - 1];
    const ownVariables = ownVariablesOf(variables);
    const chainVariables = {
      ...(isPlainObject(parent) && isPlainObject(parent.variables) ? parent.variables : undefined),
      ...ownVariables,
    };
    const entry: PartialChainEntry = { file, variables: chainVariables };
    const chain = [...parentChain, entry];
    const names = () => chain.map((item) => (isPlainObject(item) ? String(item.file) : "?")).join(" -> ");
    if (parentChain.some((item) => repeats(item, entry))) {
      return errorTag(`Partial cycle: ${names()}`, inline);
    }
    if (chain.length > MAX_PARTIAL_DEPTH) {
      return errorTag(`Partial depth limit of ${MAX_PARTIAL_DEPTH} exceeded: ${names()}`, inline);
    }

    const partials: Record<string, MdPartial> | undefined = config.partials;
    if (!hasPartial(partials, file)) {
      return errorTag(`Partial "${file}" not found. Add it to config.partials.`, inline);
    }
    const value = partials![file];
    const partial =
      typeof value === "string" ? parsePartial(file, value, selfClosingTagNames(config.tags)) : value;

    const scopedConfig: Config = {
      ...config,
      variables: {
        ...config.variables,
        ...ownVariables,
        [PARTIAL_FILENAME]: file,
        [PARTIAL_CHAIN]: chain,
        [PARTIAL_BUDGET]: budget,
      },
    };
    const parts = (Array.isArray(partial) ? partial : [partial]).map((part) => part.resolve(scopedConfig));
    if (!inline) return parts.flatMap((part) => part.transformChildren(scopedConfig));

    const content = inlineContent(parts);
    if (!content) {
      return errorTag(`Partial "${file}" contains block content and cannot be used inline.`, true);
    }
    if (config.variables?.[IN_LINK] === true && containsLink(content)) {
      return errorTag(`Partial "${file}" contains a link and cannot be used inside link text.`, true);
    }
    return new Markdoc.Ast.Node("inline", {}, content).transformChildren(scopedConfig);
  },
};

/** `<Md>` never reads files, so an include that reaches it renders an error naming `resolveIncludes`. */
export const includeTag: Schema = {
  selfClosing: true,
  attributes: {
    primary: { type: String, render: false },
    file: { type: String, render: false },
  },
  transform(node: Node, config: Config) {
    const file = node.attributes.file ?? node.attributes.primary;
    const subject = typeof file === "string" && file !== "" ? `Include "${file}"` : "Include tag";
    const message =
      `${subject} was not resolved. Pass the source through resolveIncludes ` +
      `from @vaneui/md/include before rendering it. It expands include tags ` +
      `that sit alone on their line (indentation and blockquote markers are ` +
      `fine), outside code fences.`;
    return [errorTag(message, node.inline), ...node.transformChildren(config)];
  },
};
