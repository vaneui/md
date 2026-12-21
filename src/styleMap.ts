import type React from "react";

/**
 * A `style` as React can apply it: a new map of CSS properties, built from the map an object
 * literal, JSON, YAML or a Markdoc attribute (`{% style={color: "red"} %}`) gives, which is never
 * changed. Anything that is not such a map comes back `undefined`, so a renderer drops it. A
 * `transform` hook or an app's own node can give a renderer any value: React throws on a string
 * or a number, so the whole document fails to render, and it takes a list's indexes for property
 * names, which writes `0:color: red` into server markup and throws in a browser's client render (a
 * browser's style declaration has no indexed setter). A class instance (a date, a Markdoc tag) is
 * dropped too. A map without a prototype is read like any other map: React's client render calls
 * `style.hasOwnProperty`, so the copy it gets has `Object.prototype`.
 *
 * Inside the map, a declaration React cannot apply is dropped and the others are kept:
 * - a key React cannot set: an own `hasOwnProperty` key (it hides the method React's client render
 *   calls, which throws) and a name made of digits (`0`, `12`: React sets it as
 *   `element.style[0] = ...`, which a browser refuses, and server markup gets `0:red`);
 * - a value React cannot write. React writes a string as it is, a number as it is (with `px` where
 *   the property takes a length), and a boolean, `null` or `undefined` as nothing. It makes text of
 *   anything else: an object whose `toString` is not a function (`{toString: 1}`) or throws, and a
 *   symbol, made it throw on the server and in a client render; any other object, a list or a
 *   function was written as junk (`[object Object]`, `red,blue`, the function's source), and NaN and
 *   Infinity as `NaNpx` and `Infinitypx`. Only a string, a finite number, a boolean, `null` and
 *   `undefined` are kept.
 *
 * The copy is built with `Object.fromEntries`, which defines each key as its own property, so a
 * `__proto__` key stays a key and cannot set the copy's prototype.
 */
export function styleMap(style: unknown): React.CSSProperties | undefined {
  if (typeof style !== "object" || style === null) return undefined;
  const proto: unknown = Object.getPrototypeOf(style);
  if (proto !== Object.prototype && proto !== null) return undefined;
  const kept: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(style)) {
    if (key === "hasOwnProperty" || /^\d+$/.test(key)) continue;
    if (!isWritableStyleValue(value)) continue;
    kept.push([key, value]);
  }
  return Object.fromEntries(kept) as React.CSSProperties;
}

/** A declaration value React writes without an error or junk: a string, a finite number, a boolean, `null`, `undefined`. */
function isWritableStyleValue(value: unknown): boolean {
  switch (typeof value) {
    case "string":
    case "boolean":
    case "undefined":
      return true;
    case "number":
      return Number.isFinite(value);
    default:
      return value === null;
  }
}
