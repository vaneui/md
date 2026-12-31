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
  /** The React key of the node, so an editor can move it without a remount. Also passed on as the `id` prop. */
  id?: string | number;
  text?: string;
  children?: ComponentSpec[] | string;
  [prop: string]: unknown;
}

export type ComponentRegistry = Record<string, React.ComponentType<any>>;

const SHORTHAND_KEY = /^\s*[A-Z]/;

// A fence's props come from untrusted YAML: an always-on floor drops what can run script or make React throw.

/** Elements a fence's `tag` or `as` may name: none runs script, submits data or loads anything by itself. */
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

/** Never honoured, whatever a policy's `allowedTags` lists. */
const NEVER_TAGS: ReadonlySet<string> = new Set([
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "link", "meta", "base", "template",
  "noscript", "slot", "portal", "fencedframe", "html", "head", "body", "title", "svg", "math",
]);

/** Props dropped in any spelling, compared by `normalizeName`. */
const NEVER_PROPS: ReadonlySet<string> = new Set(["dangerouslysetinnerhtml", "ref", "srcdoc", "httpequiv"]);

/** Attributes that pass in allow-list mode besides VaneUI's boolean props, `children`, `text` and `aria-*`. */
const KNOWN_ATTRIBUTES: readonly string[] = [
  "href", "src", "alt", "title", "value", "max",
  "colSpan", "rowSpan", "scope", "width", "height", "target", "rel", "start", "reversed", "lang", "dir",
  "external", "active", "polite", "loading",
];

/** `target` values that pass in allow-list mode: a named target could load the link into a frame of the host page. */
const SAFE_TARGETS: ReadonlySet<string> = new Set(["_blank", "_self", "_parent", "_top"]);

const ARIA_ATTRIBUTE = /^aria-[a-z]+$/;

/** URL-bearing attributes, by normalized name. */
const URL_PROPS: ReadonlySet<string> = new Set([
  "href", "src", "srcset", "imagesrcset", "poster", "action", "formaction", "xlinkhref", "ping", "cite", "background",
  "data", "codebase", "manifest", "longdesc", "lowsrc", "dynsrc",
]);

/** URL attributes that hold a list, and what separates its entries. */
const URL_LIST_SEPARATORS: ReadonlyMap<string, RegExp> = new Map([
  ["srcset", /,/],
  ["imagesrcset", /,/],
  ["ping", /[\t\n\f\r ]/],
]);

/** Browsers drop these before they read the scheme. Dropping more than they do cannot hide a scheme. */
const URL_IGNORED = /[\u0000- \u007f-\u009f\s\u200b-\u200d\u2060\ufeff]+/g;
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const IMAGE_DATA_URL = /^data:image\//i;
const SCRIPT_SCHEMES: ReadonlySet<string> = new Set(["javascript:", "vbscript:"]);

/** HTML attribute names are case-insensitive, so `srcDoc`, `srcdoc` and `src-doc` must compare equal. */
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

/** Reads a list as the string the attribute would get, so `[javascript:...]` cannot slip through. */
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

/** Whether React would throw on writing `value` as text. Never calls a function or a getter it holds. */
function throwsAsText(value: unknown, hint: "default" | "string" = "default", depth = 0, seen = new Set<object>()): boolean {
  if (typeof value === "symbol") return true;
  if (typeof value !== "object" || value === null || !(Array.isArray(value) || isPlainObject(value))) return false;
  if (seen.has(value)) return false;
  if (depth > MAX_TEXT_DEPTH) return true;
  seen.add(value);
  // The order JavaScript converts an object in; it throws when none gives a primitive.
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

/** Whether React can render `value` as a child. Reads property descriptors, so no getter runs. */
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

/** Whether `value` is or holds a class instance, such as the date of YAML's `!!timestamp`: React writes junk. */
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

/** Drops a `theme` that is no component theme, and a map in a prop the component renders as content. */
function applyLibraryRules(props: Record<string, unknown>, library: LibraryComponent): void {
  if (Object.prototype.hasOwnProperty.call(props, "theme") && !isComponentTheme(props.theme)) delete props.theme;
  for (const name of library.contentProps ?? []) {
    if (Object.prototype.hasOwnProperty.call(props, name) && !isNodeData(props[name])) delete props[name];
  }
}

/** `className` as text: a list is joined, anything but text is `undefined`. */
function classNameValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return undefined;
  return value.filter((item) => typeof item === "string" || typeof item === "number").join(" ");
}

/** Drops `opener`, which would let a page opened in a new tab navigate this one. */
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

/** The props of a fence component that may reach it: the always-on floor, then the optional `policy`. */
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

/** Whether a map's key names a component: `Card`, `Title xl`. No prop of a component starts with a capital. */
const isComponentKey = (key: string): boolean => SHORTHAND_KEY.test(key);

/** Content as text. YAML reads a bare `5` or `true` as a number or a boolean, which the author wrote as text. */
function contentText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return String(value);
  return undefined;
}

/** The nodes one item of a list stands for: a map holds one for each key that names a component. */
function expandItem(item: unknown): unknown[] {
  if (Array.isArray(item)) return item.flatMap(expandItem);
  // A class instance stays as it is: walked as a map, a date would become `{}`.
  if (!isPlainObject(item)) return [item];
  if ("component" in item) return [Object.fromEntries(expandProps(item))];
  const components = Object.entries(item).filter(([key]) => isComponentKey(key));
  return components.length > 0 ? components.map(([key, value]) => expandComponent(key, value)) : [item];
}

/** The children `value` stands for: a list of nodes for a list or a map. Anything else stays as it is. */
function expandContent(value: unknown): unknown {
  return Array.isArray(value) || isPlainObject(value) ? expandItem(value) : value;
}

/** The entries of a component's map. Only its content is expanded: a prop may hold data with capital keys. */
function expandProps(map: Record<string, unknown>): [string, unknown][] {
  const entries = Object.entries(map).map(([key, value]): [string, unknown] => [key, key === "children" ? expandContent(value) : value]);
  if (!entries.some(([key]) => isComponentKey(key))) return entries;
  const props: [string, unknown][] = [];
  const children: unknown[] = [];
  for (const [key, value] of entries) {
    if (isComponentKey(key)) children.push(expandComponent(key, value));
    else if (key === "children" || key === "text") children.push(...(Array.isArray(value) ? value : [value]));
    else props.push([key, value]);
  }
  return [...props, ["children", children]];
}

/** `Card primary: value` as a spec. */
function expandComponent(head: string, value: unknown): Record<string, unknown> {
  const [component, ...flags] = head.trim().split(/\s+/);
  const entries: [string, unknown][] = [["component", component], ...flags.map((flag): [string, unknown] => [flag, true])];
  if (isPlainObject(value) && !("component" in value)) {
    entries.push(...expandProps(value));
  } else {
    const content = expandContent(value);
    if (Array.isArray(content) || contentText(content) !== undefined) entries.push(["children", content]);
  }
  // Not by assignment, which would read a `__proto__` key as the prototype.
  return Object.fromEntries(entries);
}

/** `expandShorthand` with the numbers and booleans among the content as YAML read them. */
function expandSpec(node: unknown): unknown {
  if (Array.isArray(node)) return node.flatMap(expandItem);
  if (!isPlainObject(node)) return node;
  const nodes = expandItem(node);
  return nodes.length === 1 ? nodes[0] : nodes;
}

/** A node of an expanded spec, its content as text. */
function withTextContent(node: unknown): unknown {
  if (!isPlainObject(node)) return contentText(node) ?? node;
  if (!("component" in node)) return node;
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => {
      if (key !== "children" && key !== "text") return [key, value];
      return [key, Array.isArray(value) ? value.map(withTextContent) : contentText(value) ?? value];
    }),
  );
}

/** Turns shorthand (`Card primary: ...`) into component specs: a list of them for several components. */
export function expandShorthand(node: unknown): unknown {
  const spec = expandSpec(node);
  if (Array.isArray(spec)) return spec.map(withTextContent);
  return isPlainObject(spec) ? withTextContent(spec) : spec;
}

export interface RenderSpecOptions {
  /** React key for this node (usually the positional index from the parent). */
  key?: React.Key;
  /** Recursion depth. Do not set this yourself. */
  depth?: number;
  /** Optional policy on top of the always-on sanitize floor (see `SanitizePolicy`). */
  sanitize?: SanitizePolicy;
}

/** Renders a spec with the components of `registry`. A list, or a map of several components, gives a list. */
export function renderSpec(
  spec: unknown,
  registry: ComponentRegistry,
  options: RenderSpecOptions = {},
): React.ReactNode {
  const { key, sanitize } = options;
  const depth = options.depth ?? 0;
  if (depth > MAX_SPEC_DEPTH) return null;
  if (depth > 0) return renderNode(spec, registry, depth, key, sanitize);
  const expanded = expandSpec(spec);
  if (!Array.isArray(expanded)) return renderNode(expanded, registry, depth, key, sanitize);
  return expanded.map((root, index) => renderNode(root, registry, depth, index, sanitize));
}

function renderNode(
  spec: unknown,
  registry: ComponentRegistry,
  depth: number,
  key: React.Key | undefined,
  sanitize: SanitizePolicy | undefined,
): React.ReactNode {
  const ownText = contentText(spec);
  if (ownText !== undefined) return ownText;
  if (typeof spec !== "object" || spec === null || Array.isArray(spec)) return null;

  const obj = spec as ComponentSpec;
  if (typeof obj.component !== "string") return null;
  if (sanitize?.allowComponents && !sanitize.allowComponents.includes(obj.component)) {
    return null;
  }

  const Component = registeredComponent(registry, obj.component);
  if (!Component) return null;

  const { component: _ignored, text, children, ...props } = obj;
  void _ignored;
  const id = attributeValue(props.id);
  if (id === undefined) delete props.id;
  const safeProps = sanitizeSpecProps(props, sanitize);
  const library = libraryComponent(Component);
  if (library) applyLibraryRules(safeProps, library);

  // `Divider: true` only says that the divider is there.
  const isContent = (value: unknown) => !library?.withoutContent || (typeof value !== "boolean" && typeof value !== "number");
  let resolvedChildren: React.ReactNode;
  if (Array.isArray(children)) {
    resolvedChildren = children.filter(isContent).map((c, i) =>
      renderSpec(c, registry, { key: i, depth: depth + 1, sanitize }),
    );
  } else {
    resolvedChildren = [children, text].filter(isContent).map(contentText).find((shown) => shown !== undefined) ?? null;
  }

  // The node's own id, so an editor can move it without a remount.
  const reactKey = id !== undefined ? String(id) : key;
  return React.createElement(Component, { ...safeProps, key: reactKey }, resolvedChildren);
}

/** Collapses a component spec. Anything else among the children, such as text, stays as it is. */
function collapseNode(node: unknown): unknown {
  return isPlainObject(node) && typeof node.component === "string" ? collapseShorthand(node as ComponentSpec) : node;
}

/** Inverse of `expandShorthand`, so an editor can write a tree back as a `vaneui` fence. */
export function collapseShorthand(spec: ComponentSpec): Record<string, unknown> {
  const { component, id, text, children, ...props } = spec;

  const flags: string[] = [];
  const nonBool: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === true) flags.push(k);
    else nonBool[k] = v;
  }
  const head = [component, ...flags].join(" ");

  const content: unknown = children === undefined ? text : Array.isArray(children) ? children.map(collapseNode) : collapseNode(children);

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
