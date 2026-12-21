/**
 * Data that only looks like a Markdoc tag, made inert before React renders it. Internal: no entry
 * exports this module.
 *
 * Markdoc's React renderer takes any object whose `$$mdtype` is `"Tag"` for a tag (`Tag.isTag`): it
 * creates an element named by the object's `name`, with its `attributes` as props and its `children`
 * rendered the same way, and it does the same for such an object anywhere inside an attribute value.
 * The value of a variable reaches the transformed tree unchanged: `$markdoc.frontmatter` (YAML parsed
 * by `parseYamlFrontmatter`, or the `frontmatter` prop), a `config.variables` or preset value, a
 * partial's `variables`, what a function returns. So a frontmatter value
 * `{$$mdtype: Tag, name: script, children: ["alert(1)"]}` read with `{% $markdoc.frontmatter.x %}`
 * wrote `<script>alert(1)</script>` into the server HTML, with `untrustedPreset` and
 * `strictSanitizePolicy` too, a `dangerouslySetInnerHTML` or `on*` attribute reached the DOM, and a
 * bad `name` or `children` threw, so the whole document rendered nothing. Markdoc's own attribute
 * literals drop a `$$mdtype` key, so only data carries one.
 *
 * A real tag is an instance of a class: the `Tag` of Markdoc, of any copy of it (an app can load the
 * CommonJS and the ES module build, or two versions, so `instanceof` would refuse one of them), or of
 * a class an app derives from it. No YAML, JSON or Markdown value is one. Any other object Markdoc
 * would take for a tag is data, and stands as an empty map, which renders as nothing, like any other
 * map: as a child it is dropped (`isPlainData`), as an attribute of a built-in renderer it is dropped
 * (`writableProps`), and an app's own component gets a map, never an element.
 */

/** Nesting past which the quick check hands the value to the full walk, which keeps its own stack and finds cycles. */
const CHECK_DEPTH = 500;
/** Objects the quick check reads before it hands the value to the full walk, which reads an object reached twice once. */
const CHECK_BUDGET = 1_000_000;

/** What the walk returns for a value it has to walk into first. */
const PENDING: unique symbol = Symbol("pending");

/** An object being walked: its own enumerable keys (indexes for a list), and the values walked so far. */
interface Frame {
  readonly source: object;
  /** `undefined` for a list, walked by index. */
  readonly keys: readonly string[] | undefined;
  /** A real tag: only its `attributes` and `children` are walked, its `name` and the rest are kept as they are. */
  readonly tag: boolean;
  readonly values: unknown[];
  index: number;
  /** The value read under the key being walked. */
  current: unknown;
  changed: boolean;
}

/**
 * Whether `value`, which Markdoc takes for a tag, is a real one: an instance of a class, read from
 * the prototype's own `constructor` (a function whose own `prototype` is that prototype). A map, a map
 * without a prototype, or one whose prototype is another map (`__proto__` set by a copy that assigns
 * keys) is not, whatever keys it inherits.
 */
function isTagInstance(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) return false;
  const constructor: unknown = Object.getOwnPropertyDescriptor(proto, "constructor")?.value;
  return typeof constructor === "function" && Object.getOwnPropertyDescriptor(constructor, "prototype")?.value === proto;
}

/** A copy of an object a walk changed: the same prototype, the same keys, each defined as its own (a `__proto__` key stays a key). */
function copyOf(frame: Frame): object {
  if (frame.keys === undefined) return frame.values;
  const copy = Object.create(Object.getPrototypeOf(frame.source) as object | null) as object;
  frame.keys.forEach((key, index) => {
    Object.defineProperty(copy, key, { value: frame.values[index], writable: true, enumerable: true, configurable: true });
  });
  return copy;
}

/**
 * The transformed tree (or any value in it) with every object that only looks like a tag replaced
 * by an empty map, at any depth: among the children of a tag, in an attribute value, inside a list or
 * a map. Real tags are walked through their `attributes` and `children`; lists, maps and other
 * objects through their own enumerable keys, as Markdoc's renderer reads them; React's own objects
 * (an element, a component given as `tag`) and functions are left as they are. Data that holds
 * itself (a YAML alias, a hook that puts a tag inside itself) is cut where it comes back, as
 * `undefined`, so neither the renderer nor a `transform` hook walking the tree loops until the stack
 * overflows.
 *
 * A quick read-only check (`holdsTagShape`) comes first, and a tree it finds nothing in comes back
 * as it is: the full walk (`replaceTagShapes`) runs only for a tree that holds a tag shape, data
 * nested deeper than `CHECK_DEPTH` (data that holds itself always is) or more than `CHECK_BUDGET`
 * objects. The full walk keeps its own stack, so data nested thousands deep does not overflow it,
 * and it walks an object reached twice once. Nothing given is changed: an object with something to
 * replace is copied (with its prototype), and one without is kept as it is.
 */
export function withoutTagShapes<T>(root: T): T {
  return holdsTagShape(root, 0, { left: CHECK_BUDGET, proto: undefined }) ? replaceTagShapes(root) : root;
}

/**
 * Whether the full walk has anything to do: `value` holds an object that only looks like a tag, or
 * is nested deeper than `CHECK_DEPTH` (data that holds itself always is), or holds more objects than
 * the budget. Reads the value as the full walk does and changes nothing; most trees hold no tag
 * shape, and this check reads them several times faster than the full walk, which keeps a frame,
 * a stack entry and a map entry for every object.
 */
function holdsTagShape(value: unknown, depth: number, state: { left: number; proto: unknown }): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (depth > CHECK_DEPTH || --state.left < 0) return true;
  if (typeof (value as { $$typeof?: unknown }).$$typeof === "symbol") return false;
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
  const done = new Map<object, unknown>();
  const onPath = new Set<object>();
  const stack: Frame[] = [];

  const enter = (value: unknown): unknown => {
    if (typeof value !== "object" || value === null) return value;
    if (done.has(value)) return done.get(value);
    if (onPath.has(value)) return undefined;
    if (typeof (value as { $$typeof?: unknown }).$$typeof === "symbol") return value;
    const tag = (value as { $$mdtype?: unknown }).$$mdtype === "Tag";
    if (tag && !isTagInstance(value)) return {};
    onPath.add(value);
    stack.push({
      source: value,
      keys: Array.isArray(value) ? undefined : Object.keys(value),
      tag,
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

  const first = enter(root);
  if (first !== PENDING) return first as T;
  for (;;) {
    const frame = stack[stack.length - 1];
    const length = frame.keys === undefined ? (frame.source as unknown[]).length : frame.keys.length;
    if (frame.index < length) {
      const key = frame.keys === undefined ? frame.index : frame.keys[frame.index];
      frame.current = (frame.source as Record<PropertyKey, unknown>)[key];
      if (frame.tag && key !== "attributes" && key !== "children") {
        record(frame, frame.current);
        continue;
      }
      const walked = enter(frame.current);
      if (walked !== PENDING) record(frame, walked);
      continue;
    }
    stack.pop();
    onPath.delete(frame.source);
    const result = frame.changed ? copyOf(frame) : frame.source;
    done.set(frame.source, result);
    if (stack.length === 0) return result as T;
    record(stack[stack.length - 1], result);
  }
}
