import type React from "react";

/**
 * A `style` as React reads it: a map of CSS properties, as an object literal, JSON, YAML or a
 * Markdoc attribute (`{% style={color: "red"} %}`) gives it. Anything else comes back
 * `undefined`, so a renderer drops it. A `transform` hook or an app's own node can give a
 * renderer any value: React throws on a string or a number, so the whole document fails to
 * render, and it takes a list's indexes for property names, which writes `0:color: red` into
 * server markup and throws in a browser's client render (a browser's style declaration has no
 * indexed setter). A class instance (a date, a Markdoc tag) and an object without
 * `Object.prototype` are dropped too: React's client render calls `style.hasOwnProperty`.
 */
export function styleMap(style: unknown): React.CSSProperties | undefined {
  if (typeof style !== "object" || style === null) return undefined;
  return Object.getPrototypeOf(style) === Object.prototype ? (style as React.CSSProperties) : undefined;
}
