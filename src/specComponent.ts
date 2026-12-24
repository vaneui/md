import type React from "react";

/**
 * How deep a `vaneui` fence spec nests before the rest is dropped. Shared by `renderSpec` and the
 * internal `specError`, so both walk the same tree. Internal: no entry exports it.
 */
export const MAX_SPEC_DEPTH = 16;

/**
 * The component a registry holds under `name`, or `undefined`. Only the
 * registry's own entries count: a name from a fence can be `constructor`,
 * `toString` or `__proto__`, which every plain object inherits, and those are
 * not components. Internal: no entry exports it.
 */
export function registeredComponent(registry: Readonly<Record<string, unknown>>, name: string): React.ElementType | undefined {
  if (!Object.prototype.hasOwnProperty.call(registry, name)) return undefined;
  const value: unknown = registry[name];
  const renderable =
    typeof value === "function" || (typeof value === "object" && value !== null) || (typeof value === "string" && value !== "");
  return renderable ? (value as React.ElementType) : undefined;
}

/**
 * The names of the prop that says which element a `@vaneui/ui` component renders: `tag`, and `as`,
 * its new name. They are one prop: a `vaneui` fence (`sanitizeSpecProps`) and a built-in renderer
 * (`writableProps`) check both the same way, each under the name it was given, since a component
 * that knows `as` renders it before `tag`. A release of `@vaneui/ui` that does not know `as` writes
 * it as an attribute. The renderers set `tag`, which every supported release knows. Internal: no
 * entry exports it.
 */
export const ELEMENT_PROPS: ReadonlySet<string> = new Set(["tag", "as"]);

/** A property as JavaScript finds it on `target` or its prototypes, read without running a getter. */
export function propertyOf(target: object, key: PropertyKey): PropertyDescriptor | undefined {
  for (let owner: object | null = target; owner !== null; owner = Object.getPrototypeOf(owner) as object | null) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor) return descriptor;
  }
  return undefined;
}

/**
 * Whether `value` is a `@vaneui/ui` component theme: an object with a `getComponentConfig` method,
 * read without running a getter. Every `@vaneui/ui` component renders through the theme it is
 * given as its `theme` prop, in place of the one from its `ThemeProvider`, and calls that method on
 * it; any other value (`"dark"`, `1`, `null`, a map) made it throw
 * `theme.getComponentConfig is not a function`, and the whole document rendered nothing. No YAML or
 * Markdown value is a component theme.
 */
export function isComponentTheme(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const method = propertyOf(value, "getComponentConfig");
  return method !== undefined && "value" in method && typeof method.value === "function";
}

/** What the package knows of a `@vaneui/ui` component it hands to `vaneui` fences. */
export interface LibraryComponent {
  /**
   * The props the component renders as content (a child node), not only as an attribute:
   * `ListItem` draws its `icon` in front of its text, `Blockquote` writes its `cite` under the quote.
   */
  readonly contentProps: readonly string[];
}

const LIBRARY: unique symbol = Symbol.for("@vaneui/md/libraryComponents");

/**
 * The library components, by identity. `@vaneui/md/registry` records the `@vaneui/ui` components of
 * `defaultRegistry` when it loads (`markLibraryComponents`), and `renderSpec` looks a fence's
 * component up here, so the rules hold for such a component under any registry name and in any
 * registry built from it, and never for an app's own component, also one registered under the name
 * of a library component. The map sits under a global symbol, like `FENCE_CHECK`: the registry is
 * bundled apart from the entries that render fences, each with its own copy of this module, while
 * the components are the one copy of `@vaneui/ui` they all import.
 */
function libraryComponents(): WeakMap<object, LibraryComponent> {
  const holder = globalThis as unknown as { [LIBRARY]?: WeakMap<object, LibraryComponent> };
  return (holder[LIBRARY] ??= new WeakMap());
}

/** Records `components` as library components, with the content props `contentProps` lists for some. Internal. */
export function markLibraryComponents(
  components: Iterable<unknown>,
  contentProps: ReadonlyMap<unknown, readonly string[]> = new Map(),
): void {
  const library = libraryComponents();
  for (const component of components) {
    if ((typeof component !== "function" && typeof component !== "object") || component === null) continue;
    library.set(component, { contentProps: contentProps.get(component) ?? [] });
  }
}

/** What the package knows of `component`, when it is a library component. Internal. */
export function libraryComponent(component: unknown): LibraryComponent | undefined {
  if ((typeof component !== "function" && typeof component !== "object") || component === null) return undefined;
  return libraryComponents().get(component);
}
