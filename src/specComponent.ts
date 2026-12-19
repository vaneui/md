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
