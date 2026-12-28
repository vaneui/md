import React from "react";

/** Markdoc renders any object with `$$mdtype: "Tag"` as an element, so frontmatter could inject a `<script>`. */

/** Nesting past which the quick check hands the value to the full walk, which keeps its own stack and finds cycles. */
const CHECK_DEPTH = 500;
/** Objects the quick check reads before it hands the value to the full walk. */
const CHECK_BUDGET = 1_000_000;

/** What the walk returns for a value it has to walk into first. */
const PENDING: unique symbol = Symbol("pending");

/** The `$$typeof` of a React element: React 19's, and the one of React 18 and before (any copy of React). */
const ELEMENT_TYPES: ReadonlySet<symbol> = new Set([Symbol.for("react.transitional.element"), Symbol.for("react.element")]);

/** A React element, as the walk reads it. */
export interface ElementLike {
  readonly $$typeof: symbol;
  readonly type: unknown;
  readonly key: string | null;
  readonly props: Record<string, unknown>;
}

/** A symbol marks an element, and no YAML, JSON or Markdown value carries one. */
export function isReactElement(value: object): value is ElementLike {
  const marker: unknown = (value as { $$typeof?: unknown }).$$typeof;
  return typeof marker === "symbol" && ELEMENT_TYPES.has(marker);
}

/** Leaves out `ref`: it holds a DOM node or an instance, never rendered data. */
export function elementPropKeys(element: ElementLike): string[] {
  return Object.keys(element.props).filter((key) => key !== "ref");
}

/** An object being walked: its own enumerable keys (indexes for a list), and the values walked so far. */
interface Frame {
  readonly source: object;
  /** `undefined` for a list, walked by index. */
  readonly keys: readonly string[] | undefined;
  /** A real tag: only its `attributes` and `children` are walked, its `name` and the rest are kept as they are. */
  readonly tag: boolean;
  /** A React element: its props are walked (`elementPropKeys`), read from `props`. */
  readonly element: boolean;
  /** Whether the values walked here sit in the props of a React element, where a tag shape stands as `null`. */
  readonly inElement: boolean;
  readonly values: unknown[];
  index: number;
  /** The value read under the key being walked. */
  current: unknown;
  changed: boolean;
}

/** A real tag is an instance of a class. `instanceof` would refuse the tags of a second copy of Markdoc. */
function isTagInstance(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) return false;
  const constructor: unknown = Object.getOwnPropertyDescriptor(proto, "constructor")?.value;
  return typeof constructor === "function" && Object.getOwnPropertyDescriptor(constructor, "prototype")?.value === proto;
}

/** Passes changed children one by one, as JSX does, so React asks for no keys. */
function rebuildElement(frame: Frame): object {
  const element = frame.source as ElementLike;
  const config: Record<string, unknown> = {};
  let children: unknown[] | undefined;
  frame.keys!.forEach((key, index) => {
    const value = frame.values[index];
    if (Object.is(value, element.props[key])) return;
    if (key === "children" && Array.isArray(value) && value.length > 1) children = value;
    else config[key] = value;
  });
  const clone = React.cloneElement as (element: unknown, config: Record<string, unknown>, ...children: unknown[]) => object;
  return children === undefined ? clone(element, config) : clone(element, config, ...children);
}

/** Keeps the prototype, and defines each key, so `__proto__` stays a key. */
function copyOf(frame: Frame): object {
  if (frame.keys === undefined) return frame.values;
  if (frame.element) return rebuildElement(frame);
  const copy = Object.create(Object.getPrototypeOf(frame.source) as object | null) as object;
  frame.keys.forEach((key, index) => {
    Object.defineProperty(copy, key, { value: frame.values[index], writable: true, enumerable: true, configurable: true });
  });
  return copy;
}

/** Replaces every object that only looks like a tag, at any depth. Returns `root` when it finds none. */
export function withoutTagShapes<T>(root: T): T {
  return holdsTagShape(root, 0, { left: CHECK_BUDGET, proto: undefined }) ? replaceTagShapes(root) : root;
}

/** A quick read-only check, true also for data too deep or too large for it to read. */
function holdsTagShape(value: unknown, depth: number, state: { left: number; proto: unknown }): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (depth > CHECK_DEPTH || --state.left < 0) return true;
  if (typeof (value as { $$typeof?: unknown }).$$typeof === "symbol") {
    if (!isReactElement(value)) return false;
    for (const key of elementPropKeys(value)) if (holdsTagShape(value.props[key], depth + 1, state)) return true;
    return false;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) if (holdsTagShape(value[index], depth + 1, state)) return true;
    return false;
  }
  if ((value as { $$mdtype?: unknown }).$$mdtype === "Tag") {
    // The prototype of the last real tag, so a tree of tags from one class checks it once.
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== state.proto) {
      if (!isTagInstance(value)) return true;
      state.proto = proto;
    }
    const tag = value as { attributes?: unknown; children?: unknown };
    return holdsTagShape(tag.attributes, depth + 1, state) || holdsTagShape(tag.children, depth + 1, state);
  }
  for (const key of Object.keys(value)) {
    if (holdsTagShape((value as Record<string, unknown>)[key], depth + 1, state)) return true;
  }
  return false;
}

/** `withoutTagShapes`, without the quick check: walks every object once, on a stack of its own. */
function replaceTagShapes<T>(root: T): T {
  // The result differs inside a React element's props, so each place keeps its own.
  const done: [Map<object, unknown>, Map<object, unknown>] = [new Map(), new Map()];
  const onPath = new Set<object>();
  const stack: Frame[] = [];

  const enter = (value: unknown, inElement: boolean): unknown => {
    if (typeof value !== "object" || value === null) return value;
    const results = done[inElement ? 1 : 0];
    if (results.has(value)) return results.get(value);
    if (onPath.has(value)) return undefined;
    const element = typeof (value as { $$typeof?: unknown }).$$typeof === "symbol";
    if (element && !isReactElement(value)) return value;
    const tag = !element && (value as { $$mdtype?: unknown }).$$mdtype === "Tag";
    if (tag && !isTagInstance(value)) return inElement ? null : {};
    onPath.add(value);
    stack.push({
      source: value,
      keys: element ? elementPropKeys(value as ElementLike) : Array.isArray(value) ? undefined : Object.keys(value),
      tag,
      element,
      // A real tag inside an element is rendered by the renderer, which drops data among its children.
      inElement: element || (inElement && !tag),
      values: [],
      index: 0,
      current: undefined,
      changed: false,
    });
    return PENDING;
  };

  const record = (frame: Frame, walked: unknown) => {
    frame.values.push(walked);
    if (!Object.is(walked, frame.current)) frame.changed = true;
    frame.index += 1;
  };

  const first = enter(root, false);
  if (first !== PENDING) return first as T;
  for (;;) {
    const frame = stack[stack.length - 1];
    const length = frame.keys === undefined ? (frame.source as unknown[]).length : frame.keys.length;
    if (frame.index < length) {
      const key = frame.keys === undefined ? frame.index : frame.keys[frame.index];
      const source = frame.element ? (frame.source as ElementLike).props : frame.source;
      frame.current = (source as Record<PropertyKey, unknown>)[key];
      if (frame.tag && key !== "attributes" && key !== "children") {
        record(frame, frame.current);
        continue;
      }
      const walked = enter(frame.current, frame.inElement);
      if (walked !== PENDING) record(frame, walked);
      continue;
    }
    stack.pop();
    onPath.delete(frame.source);
    const result = frame.changed ? copyOf(frame) : frame.source;
    const parent = stack[stack.length - 1];
    done[parent?.inElement ? 1 : 0].set(frame.source, result);
    if (parent === undefined) return result as T;
    record(parent, result);
  }
}
