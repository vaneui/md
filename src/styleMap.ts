import type React from "react";

/** A copy of a style map without what React cannot apply, or `undefined` when `style` is not a map. */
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
