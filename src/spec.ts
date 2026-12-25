import React from "react";
import { ComponentKeys } from "@vaneui/ui";
import type { SanitizePolicy } from "./sanitize";
import {
  ELEMENT_PROPS, isComponentTheme, libraryComponent, MAX_SPEC_DEPTH, propertyOf, registeredComponent, type LibraryComponent,
} from "./specComponent";
import { styleMap } from "./styleMap";
import { attributeValue } from "./attributeValue";

export interface ComponentSpec {
  component: string;
  /**
   * Stable node identity. When present it's used as the React key (so an
   * editor can reorder/add/remove nodes without remounting subtrees), and it
   * is ALSO passed through to the component as an `id` prop. Only a string or
   * a finite number counts: any other value (a map, a list, a boolean) is
   * dropped, and the node is keyed by its position.
   */
  id?: string | number;
  text?: string;
  children?: ComponentSpec[] | string;
  [prop: string]: unknown;
}

export type ComponentRegistry = Record<string, React.ComponentType<any>>;

const SHORTHAND_HEAD = /^[A-Z]/;

// Props on a vaneui-fence component come from author-supplied YAML. Two levels
// decide what reaches the component:
//
// 1. The always-on floor. Nothing a fence can express may run script or inject
//    markup: `tag` and `as`, its new name, are honoured only for an allow-list
//    of inert elements; `dangerouslySetInnerHTML`, `ref`, `srcDoc`,
//    `httpEquiv` and every `on*` prop are dropped in any spelling; URL-bearing
//    props must not carry a script-executing protocol, read the way a browser
//    reads the URL; `rel` loses the `opener` keyword, which would hand a page
//    opened in a new tab this window; a value that cannot be turned into text
//    (a map whose `toString` is not a function, or a list holding one) is
//    dropped, since React throws on it, and so is a class instance YAML gives
//    for an explicit tag (a date, a set, a map, binary data) or a list holding
//    one, which React writes as junk text. Every other prop passes, plain maps
//    and lists included, because an app's own registry components take props this
//    package cannot know. On the `@vaneui/ui` components of `defaultRegistry`
//    (`libraryComponent`), `renderSpec` also drops a `theme` (the component
//    would render through it in place of its own theme) and a content prop
//    (`ListItem` `icon`, `Blockquote` `cite`) holding a value that is no React
//    node, since React throws on both.
// 2. Allow-list mode (`SanitizePolicy.knownPropsOnly`, on in
//    `strictSanitizePolicy`) for untrusted content: only known props pass.

/**
 * Element names the `tag` prop, and `as`, its new name (`ELEMENT_PROPS`), may
 * take: text, heading, list, sectioning, table and phrasing elements, none of
 * which runs script, loads a resource by itself or submits data. A policy's
 * `allowedTags` replaces this list.
 */
const SAFE_TAGS: ReadonlySet<string> = new Set([
  // Sectioning and grouping
  "div", "p", "section", "article", "aside", "header", "footer", "main", "nav", "address", "hgroup", "search",
  "blockquote", "figure", "figcaption", "pre", "hr", "details", "summary",
  // Headings
  "h1", "h2", "h3", "h4", "h5", "h6",
  // Lists
  "ul", "ol", "li", "dl", "dt", "dd", "menu",
  // Tables
  "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td",
  // Phrasing
  "a", "abbr", "b", "bdi", "bdo", "br", "cite", "code", "data", "del", "dfn", "em", "i", "ins", "kbd", "mark", "q",
  "rp", "rt", "ruby", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr",
  // Images
  "img", "picture",
]);

/**
 * Elements that run script, embed another document, add styles or change how
 * the page loads and resolves URLs. Never honoured as a `tag` or `as`,
 * whatever a policy's `allowedTags` lists.
 */
const NEVER_TAGS: ReadonlySet<string> = new Set([
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "link", "meta", "base", "template",
  "noscript", "slot", "portal", "fencedframe", "html", "head", "body", "title", "svg", "math",
]);

/** Props dropped in any spelling, compared by `normalizeName`. */
const NEVER_PROPS: ReadonlySet<string> = new Set(["dangerouslysetinnerhtml", "ref", "srcdoc", "httpequiv"]);

/**
 * Attributes that pass in allow-list mode besides the `@vaneui/ui` boolean
 * props, `children`, `text` and `aria-*`: the content attributes the default
 * registry components take, a few inert layout and text attributes, and the
 * functional booleans of `Link`, `NavLink`, `Alert` and `Button`.
 */
const KNOWN_ATTRIBUTES: readonly string[] = [
  "href", "src", "alt", "title", "value", "max",
  "colSpan", "rowSpan", "scope", "width", "height", "target", "rel", "start", "reversed", "lang", "dir",
  "external", "active", "polite", "loading",
];

/** `target` values that pass in allow-list mode: a named target could load the link into a frame of the host page. */
const SAFE_TARGETS: ReadonlySet<string> = new Set(["_blank", "_self", "_parent", "_top"]);

const ARIA_ATTRIBUTE = /^aria-[a-z]+$/;

/**
 * URL-bearing attributes, by normalized name (so `formAction`, `formaction`
 * and `xlink:href` all match).
 */
const URL_PROPS: ReadonlySet<string> = new Set([
  "href", "src", "srcset", "imagesrcset", "poster", "action", "formaction", "xlinkhref", "ping", "cite", "background",
  "data", "codebase", "manifest", "longdesc", "lowsrc", "dynsrc",
]);

/** URL attributes that hold a list, and what separates its entries. The value is checked as a whole and entry by entry. */
const URL_LIST_SEPARATORS: ReadonlyMap<string, RegExp> = new Map([
  ["srcset", /,/],
  ["imagesrcset", /,/],
  ["ping", /[\t\n\f\r ]/],
]);

/**
 * Characters a browser removes from a URL before it reads the scheme (leading
 * control characters and spaces, tabs and newlines anywhere), plus the other
 * control, whitespace and zero-width characters. Removing more than a browser
 * does can only make a harmless URL look like it has a scheme, never hide one.
 */
const URL_IGNORED = /[\u0000- \u007f-\u009f\s\u200b-\u200d\u2060\ufeff]+/g;
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const IMAGE_DATA_URL = /^data:image\//i;
const SCRIPT_SCHEMES: ReadonlySet<string> = new Set(["javascript:", "vbscript:"]);

/**
 * Lower case, letters and digits only, so `srcDoc`, `srcdoc`, `SRCDOC` and
 * `http-equiv` compare equal to the React prop name. HTML attribute names are
 * case-insensitive, and React passes an unknown lower-case name through.
 */
const normalizeName = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A prop the floor always drops. `on*` follows React, which treats any such name as an event handler slot. */
function isNeverProp(key: string): boolean {
  if (key === "__proto__") return true;
  const name = normalizeName(key);
  return NEVER_PROPS.has(name) || (name.length > 2 && name.startsWith("on"));
}

/** The element name a `tag` or `as` value may render as (lower case), or `undefined` when it must be dropped. */
function safeTag(value: unknown, policy?: SanitizePolicy): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.toLowerCase();
  if (NEVER_TAGS.has(name)) return undefined;
  const allowed = policy?.allowedTags ? policy.allowedTags.includes(name) : SAFE_TAGS.has(name);
  return allowed ? name : undefined;
}

/** Whether a policy's list of prop names covers `key`. `tag` and `as` are one prop: either name covers both. */
function isListed(names: readonly string[] | undefined, key: string): boolean {
  if (!names) return false;
  return ELEMENT_PROPS.has(key) ? names.some((name) => ELEMENT_PROPS.has(name)) : names.includes(key);
}

let knownProps: ReadonlySet<string> | undefined;

/** Prop names that pass in allow-list mode, built on first use. */
function knownPropNames(): ReadonlySet<string> {
  if (!knownProps) {
    const names = new Set<string>(["children", "text", ...KNOWN_ATTRIBUTES]);
    for (const group of Object.values(ComponentKeys) as readonly (readonly string[])[]) {
      for (const key of group) names.add(key);
    }
    knownProps = names;
  }
  return knownProps;
}

/** Allow-list mode: whether a prop other than `tag` and `as` passes. */
function isKnownProp(key: string, value: unknown, policy: SanitizePolicy): boolean {
  if (policy.allowedProps?.includes(key)) return true;
  if (key === "children" || key === "text") return true;
  if (!knownPropNames().has(key) && !ARIA_ATTRIBUTE.test(key)) return false;
  // Attribute values are text, numbers or booleans; React would stringify anything else.
  if (typeof value === "function" || (typeof value === "object" && value !== null)) return false;
  if (key === "target") return SAFE_TARGETS.has(String(value).toLowerCase());
  return true;
}

/** One URL: no script-executing scheme, no `data:` other than an image, and a scheme the policy allows. */
function isSafeUrl(url: string, policy?: SanitizePolicy): boolean {
  const compact = url.replace(URL_IGNORED, "");
  const match = URL_SCHEME.exec(compact);
  // Scheme-less (relative) URLs are always allowed.
  if (!match) return true;
  const scheme = `${match[1].toLowerCase()}:`;
  if (SCRIPT_SCHEMES.has(scheme)) return false;
  if (scheme === "data:" && !IMAGE_DATA_URL.test(compact)) return false;
  // With a policy, a scheme must be listed.
  return !policy?.allowedProtocols || policy.allowedProtocols.includes(scheme);
}

/**
 * Whether the value of a URL-bearing prop may pass. Numbers, booleans and
 * `null` are not URLs. An array or object is read as the string an attribute
 * would get, so `[javascript:...]` cannot slip through as a list.
 */
function isSafeUrlValue(name: string, value: unknown, policy?: SanitizePolicy): boolean {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (typeof value === "object" && value !== null) {
    try {
      text = String(value);
    } catch {
      return false;
    }
  } else {
    return true;
  }
  if (!isSafeUrl(text, policy)) return false;
  const separator = URL_LIST_SEPARATORS.get(name);
  return !separator || text.split(separator).every((url) => isSafeUrl(url, policy));
}

/** A plain object, as a YAML map parses: not an array, a date or a class instance. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** How deep the floor follows lists inside lists. A deeper list is dropped: turning it into text runs out of stack. */
const MAX_TEXT_DEPTH = 100;

/**
 * Whether turning `value` into text would throw, the way React writes an attribute (`'' + value`)
 * and a list writes its items: a symbol, a map whose `toString` (and `valueOf`) is not a function
 * (`{toString: 1}`, `{toString: null}`), a map without a prototype, and a list holding one of
 * these. React threw "Cannot convert object to primitive value" on such a prop, on the server and
 * in a client render, so the whole document rendered nothing. Plain data (the maps and lists a
 * YAML parser gives) is read from its properties without calling any function it holds: the
 * built-in conversions of maps and lists are known, and a function of the value's own, a getter or
 * a class instance is not called and counts as text. A list nested deeper than `MAX_TEXT_DEPTH`
 * counts as throwing; a list that holds itself does not (it is written as empty text).
 */
function throwsAsText(value: unknown, hint: "default" | "string" = "default", depth = 0, seen = new Set<object>()): boolean {
  if (typeof value === "symbol") return true;
  if (typeof value !== "object" || value === null || !(Array.isArray(value) || isPlainObject(value))) return false;
  if (seen.has(value)) return false;
  if (depth > MAX_TEXT_DEPTH) return true;
  seen.add(value);
  // JavaScript tries `Symbol.toPrimitive`, then `valueOf` and `toString` (`toString` first for a
  // list's items), and throws when none of them is a function that gives a primitive.
  const exotic = propertyOf(value, Symbol.toPrimitive);
  if (exotic !== undefined && !("value" in exotic)) return false;
  if (exotic?.value != null) return typeof exotic.value !== "function";
  for (const name of hint === "string" ? ["toString", "valueOf"] : ["valueOf", "toString"]) {
    const method = propertyOf(value, name);
    if (method === undefined) continue;
    if (!("value" in method)) return false;
    if (typeof method.value !== "function" || method.value === Object.prototype.valueOf) continue;
    if (method.value !== Array.prototype.toString || !Array.isArray(value)) return false;
    // A list's text joins the text of its items.
    const join = propertyOf(value, "join");
    if (join === undefined || !("value" in join) || join.value !== Array.prototype.join) return false;
    for (const key of Object.keys(value)) {
      if (!/^(?:0|[1-9]\d*)$/.test(key)) continue;
      const item = Object.getOwnPropertyDescriptor(value, key);
      if (item && "value" in item && item.value != null && throwsAsText(item.value, "string", depth + 1, seen)) return true;
    }
    return false;
  }
  return true;
}

/**
 * Whether React can render `value` as a child: text, a number, a boolean, `null`, `undefined`, a
 * React element (an object that carries React's symbol `$$typeof`), or a list of these at any
 * depth up to `MAX_TEXT_DEPTH`. A map (an empty one too), a list holding one, a function, a symbol
 * and a list that holds itself are not: React threw "Objects are not valid as a React child" on a
 * map. Read like `throwsAsText`, from property descriptors, without running a getter (an item
 * behind one is left to React).
 */
function isNodeData(value: unknown, depth = 0, path = new Set<object>()): boolean {
  if (value === null || value === undefined) return true;
  const type = typeof value;
  if (type === "string" || type === "number" || type === "boolean" || type === "bigint") return true;
  if (type !== "object") return false;
  const object = value as object;
  if (!Array.isArray(object)) {
    const marker = propertyOf(object, "$$typeof");
    return marker !== undefined && "value" in marker && typeof marker.value === "symbol";
  }
  if (depth > MAX_TEXT_DEPTH || path.has(object)) return false;
  path.add(object);
  for (const key of Object.keys(object)) {
    if (!/^(?:0|[1-9]\d*)$/.test(key)) continue;
    const item = Object.getOwnPropertyDescriptor(object, key);
    if (item && "value" in item && !isNodeData(item.value, depth + 1, path)) return false;
  }
  path.delete(object);
  return true;
}

/**
 * Whether `value` is a class instance, or a list holding one at any depth up to `MAX_TEXT_DEPTH`:
 * an object that is no list, no plain map and none of React's own objects (which carry a symbol
 * `$$typeof`). `parseYamlFrontmatter` gives one for YAML's explicit tags: `!!timestamp` a date,
 * `!!set` a set, `!!omap` a map, `!!binary` binary data. React writes an attribute as text, which
 * for these is junk (`[object Map]`), bytes as a list of numbers, or a date in the time zone and
 * language of the machine that renders it, so server and client markup differ. Read like
 * `throwsAsText`, from property descriptors, without running a getter.
 */
function holdsInstance(value: unknown, depth = 0, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (!Array.isArray(value)) {
    if (isPlainObject(value)) return false;
    const marker = propertyOf(value, "$$typeof");
    return !(marker !== undefined && "value" in marker && typeof marker.value === "symbol");
  }
  if (depth > MAX_TEXT_DEPTH || seen.has(value)) return false;
  seen.add(value);
  for (const key of Object.keys(value)) {
    if (!/^(?:0|[1-9]\d*)$/.test(key)) continue;
    const item = Object.getOwnPropertyDescriptor(value, key);
    if (item && "value" in item && holdsInstance(item.value, depth + 1, seen)) return true;
  }
  return false;
}

/**
 * The rules for a `@vaneui/ui` component the package hands to fences (`libraryComponent`), on the
 * props that passed the floor; changes `props` in place:
 * - `theme` is dropped unless it is a component theme (`isComponentTheme`), which no YAML value is.
 *   The component renders through the theme it is given in place of its own, and threw
 *   `theme.getComponentConfig is not a function` on any other value, which stopped the document.
 * - A prop it renders as content (`contentProps`: a `ListItem`'s `icon`, a `Blockquote`'s `cite`)
 *   is dropped when it holds a value that is no React node (`isNodeData`): a map, or a list holding
 *   one. Text and numbers stay.
 *
 * An app's own registry component is not a library component and gets these props as they passed.
 */
function applyLibraryRules(props: Record<string, unknown>, library: LibraryComponent): void {
  if (Object.prototype.hasOwnProperty.call(props, "theme") && !isComponentTheme(props.theme)) delete props.theme;
  for (const name of library.contentProps) {
    if (Object.prototype.hasOwnProperty.call(props, name) && !isNodeData(props[name])) delete props[name];
  }
}

/**
 * `className` as the text components read: a string as it is, a list joined
 * by spaces (its strings and numbers), anything else `undefined`.
 */
function classNameValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return undefined;
  return value.filter((item) => typeof item === "string" || typeof item === "number").join(" ");
}

/**
 * A `rel` value without the `opener` keyword, or `undefined` when nothing is left. `opener` gives
 * a page opened with `target="_blank"` a handle on this window (`window.opener`), which it can
 * send to another address (reverse tabnabbing); browsers drop that handle unless the link asks
 * for it. A list or an object is read as the text the attribute would get. Keywords are split on
 * any whitespace and compared in any case, so no spelling keeps it.
 */
function relValue(value: unknown): unknown {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (typeof value === "object" && value !== null) {
    try {
      text = String(value);
    } catch {
      return undefined;
    }
  } else {
    return value;
  }
  const kept = text.split(/\s+/).filter((keyword) => keyword !== "" && keyword.toLowerCase() !== "opener");
  return kept.length > 0 ? kept.join(" ") : undefined;
}

/**
 * The props of a `vaneui`-fence component that may reach it. Applies the
 * always-on floor, then the optional `policy` (see `SanitizePolicy`). Returns
 * a new object. `tag` and `as`, its new name in `@vaneui/ui`, are two names of
 * one prop: each is checked on its own against the same list of elements and
 * comes back under the name it was given, as a lower-case element name, or is
 * dropped. A value that cannot be turned into text (a map whose `toString` is
 * not a function, or a list holding one) is dropped, and so is a class instance
 * (a date, a set, a map, binary data, as YAML's explicit tags give them) or a
 * list holding one, which React would write as junk text; plain maps and lists
 * pass. `style` passes only as a plain object and `className` only as text (a
 * list is joined), since React throws on any other `style` and the components
 * split `className`. A `style` comes back as a new map without the declarations React cannot set or
 * write (`styleMap`): an own `hasOwnProperty` key, a name made of digits, and a
 * value that is not a string, a finite number, a boolean, `null` or `undefined`.
 */
export function sanitizeSpecProps(
  props: Record<string, unknown>,
  policy?: SanitizePolicy,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  const allowListMode = policy?.knownPropsOnly === true;
  for (const [key, value] of Object.entries(props)) {
    if (isNeverProp(key)) continue;
    if (isListed(policy?.blockedProps, key)) continue;
    if (ELEMENT_PROPS.has(key)) {
      if (allowListMode && !policy.allowedTags && !isListed(policy.allowedProps, key)) continue;
      const element = safeTag(value, policy);
      if (element !== undefined) safe[key] = element;
      continue;
    }
    if (allowListMode && !isKnownProp(key, value, policy)) continue;
    // `style` and `className` are read below, never turned into text as they are.
    if (key !== "style" && key !== "className" && (throwsAsText(value) || holdsInstance(value))) continue;
    const name = normalizeName(key);
    if (URL_PROPS.has(name) && !isSafeUrlValue(name, value, policy)) continue;
    if (key === "style") {
      if (!isPlainObject(value)) continue;
      const style = styleMap(value);
      if (style !== undefined) safe.style = style;
      continue;
    }
    if (name === "rel") {
      const rel = relValue(value);
      if (rel !== undefined) safe[key] = rel;
      continue;
    }
    if (key === "className") {
      const className = classNameValue(value);
      if (className !== undefined) safe.className = className;
      continue;
    }
    safe[key] = value;
  }
  return safe;
}

export function expandShorthand(node: unknown): unknown {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(expandShorthand);
  // A class instance (a date, a set, a map, binary data, as YAML's explicit tags give them) stays as
  // it is: walked as a map of its own keys, a date became `{}` (written as `[object Object]`) and
  // binary data a map of props named `0`, `1`, ...
  if (!isPlainObject(node)) return node;

  const obj = node as Record<string, unknown>;
  const entries = Object.entries(obj);

  if ("component" in obj) {
    return Object.fromEntries(entries.map(([k, v]) => [k, expandShorthand(v)]));
  }

  if (entries.length === 1) {
    const [key, value] = entries[0];
    const tokens = key.trim().split(/\s+/);
    if (tokens.length > 0 && SHORTHAND_HEAD.test(tokens[0])) {
      const [component, ...flags] = tokens;
      const spec: Record<string, unknown> = { component };
      for (const flag of flags) spec[flag] = true;

      if (value == null) {
        // No content
      } else if (typeof value === "string") {
        spec.children = value;
      } else if (Array.isArray(value)) {
        spec.children = value.map(expandShorthand);
      } else if (isPlainObject(value)) {
        Object.assign(spec, expandShorthand(value));
      }
      // Any other value (a number, a boolean, a class instance) gives no content.
      return spec;
    }
  }

  return Object.fromEntries(entries.map(([k, v]) => [k, expandShorthand(v)]));
}

export interface RenderSpecOptions {
  /** React key for this node (usually the positional index from the parent). */
  key?: React.Key;
  /** Recursion depth. Do not set this yourself. */
  depth?: number;
  /** Optional policy on top of the always-on sanitize floor (see `SanitizePolicy`). */
  sanitize?: SanitizePolicy;
}

export function renderSpec(
  spec: unknown,
  registry: ComponentRegistry,
  options: RenderSpecOptions = {},
): React.ReactNode {
  const { key, sanitize } = options;
  const depth = options.depth ?? 0;
  if (depth > MAX_SPEC_DEPTH) return null;
  if (depth === 0) spec = expandShorthand(spec);
  if (spec == null) return null;
  if (typeof spec === "string") return spec;
  if (typeof spec !== "object" || Array.isArray(spec)) return null;

  const obj = spec as ComponentSpec;
  if (typeof obj.component !== "string") return null;
  if (sanitize?.allowComponents && !sanitize.allowComponents.includes(obj.component)) {
    return null;
  }

  const Component = registeredComponent(registry, obj.component);
  if (!Component) return null;

  const { component: _ignored, text, children, ...props } = obj;
  void _ignored;
  // Only a string or a finite number is an id: anything else is neither the key nor passed on. A
  // map whose `toString` is not a function made the key throw, so the fence rendered as an error
  // card, and other maps and lists gave sibling nodes the same key (`[object Object]`).
  const id = attributeValue(props.id);
  if (id === undefined) delete props.id;
  const safeProps = sanitizeSpecProps(props, sanitize);
  const library = libraryComponent(Component);
  if (library) applyLibraryRules(safeProps, library);

  let resolvedChildren: React.ReactNode = null;
  if (Array.isArray(children)) {
    resolvedChildren = children.map((c, i) =>
      renderSpec(c, registry, { key: i, depth: depth + 1, sanitize }),
    );
  } else if (typeof children === "string") {
    resolvedChildren = children;
  } else if (typeof text === "string") {
    resolvedChildren = text;
  }

  // Prefer the spec's own stable id as the React key; fall back to the
  // positional key supplied by the parent. `id` stays in `props`, so the
  // rendered component still receives it unless the policy drops it.
  const reactKey = id !== undefined ? String(id) : key;
  return React.createElement(Component, { ...safeProps, key: reactKey }, resolvedChildren);
}

/**
 * Inverse of `expandShorthand`: turn a verbose `ComponentSpec` back into the
 * compact shorthand YAML shape, so an editor can serialize an edited tree to
 * a `vaneui` fence. `expandShorthand(collapseShorthand(spec))` reproduces the
 * spec.
 *
 * - Boolean-`true` props fold into the key (`Card` + `primary` → `"Card primary"`).
 * - Non-boolean props (and a stable `id`) force the map value form.
 * - Content is emitted as the shorthand string / list value, which expands
 *   back to `children`. A leaf with no content becomes a `null` value.
 */
export function collapseShorthand(spec: ComponentSpec): Record<string, unknown> {
  const { component, id, text, children, ...props } = spec;

  const flags: string[] = [];
  const nonBool: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === true) flags.push(k);
    else nonBool[k] = v;
  }
  const head = [component, ...flags].join(" ");

  const collapsedChildren = Array.isArray(children)
    ? children.map((c) => collapseShorthand(c as ComponentSpec))
    : children;
  const content =
    collapsedChildren !== undefined
      ? collapsedChildren
      : typeof text === "string"
        ? text
        : undefined;

  // No non-boolean props and no id → pure shorthand (bare value).
  if (Object.keys(nonBool).length === 0 && id == null) {
    return { [head]: content ?? null };
  }

  // Otherwise the map value form carries props + id + children.
  const value: Record<string, unknown> = { ...nonBool };
  if (id != null) value.id = id;
  if (content !== undefined) value.children = content;
  return { [head]: value };
}
