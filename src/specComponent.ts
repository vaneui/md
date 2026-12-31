import type React from "react";

/** How deep a fence's spec nests before the rest is dropped. */
export const MAX_SPEC_DEPTH = 16;

/** Only the registry's own entries count: every object inherits `constructor` and `toString`. */
export function registeredComponent(registry: Readonly<Record<string, unknown>>, name: string): React.ElementType | undefined {
  if (!Object.prototype.hasOwnProperty.call(registry, name)) return undefined;
  const value: unknown = registry[name];
  const renderable =
    typeof value === "function" || (typeof value === "object" && value !== null) || (typeof value === "string" && value !== "");
  return renderable ? (value as React.ElementType) : undefined;
}

/** `as` is the new name of `tag` in @vaneui/ui, so every check covers both. */
export const ELEMENT_PROPS: ReadonlySet<string> = new Set(["tag", "as"]);

/** A property as JavaScript finds it on `target` or its prototypes, read without running a getter. */
export function propertyOf(target: object, key: PropertyKey): PropertyDescriptor | undefined {
  for (let owner: object | null = target; owner !== null; owner = Object.getPrototypeOf(owner) as object | null) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (descriptor) return descriptor;
  }
  return undefined;
}

/** A component renders through its `theme` prop and throws on one without `getComponentConfig`. */
export function isComponentTheme(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const method = propertyOf(value, "getComponentConfig");
  return method !== undefined && "value" in method && typeof method.value === "function";
}

/** What the package knows of a `@vaneui/ui` component it hands to `vaneui` fences. */
export interface LibraryComponent {
  /** Props the component renders as children, such as a `ListItem`'s `icon`. */
  readonly contentProps?: readonly string[];
  /** Its look is complete without content, so `Divider: true` only says that it is there. */
  readonly withoutContent?: boolean;
}

const LIBRARY: unique symbol = Symbol.for("@vaneui/md/libraryComponents");

/** A global symbol, since the registry is bundled apart from the entries that render fences. */
function libraryComponents(): WeakMap<object, LibraryComponent> {
  const holder = globalThis as unknown as { [LIBRARY]?: WeakMap<object, LibraryComponent> };
  return (holder[LIBRARY] ??= new WeakMap());
}

/** Records `components` as library components, with what `details` says about some. Internal. */
export function markLibraryComponents(
  components: Iterable<unknown>,
  details: ReadonlyMap<unknown, LibraryComponent> = new Map(),
): void {
  const library = libraryComponents();
  for (const component of components) {
    if ((typeof component !== "function" && typeof component !== "object") || component === null) continue;
    library.set(component, details.get(component) ?? {});
  }
}

/** What the package knows of `component`, when it is a library component. Internal. */
export function libraryComponent(component: unknown): LibraryComponent | undefined {
  if ((typeof component !== "function" && typeof component !== "object") || component === null) return undefined;
  return libraryComponents().get(component);
}
