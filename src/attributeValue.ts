import { ELEMENT_PROPS, isComponentTheme } from "./specComponent";

/** Markdoc passes an attribute as written, whatever its type, and React throws on some values or writes junk. */

/** React logs an error for a boolean on these. Both spellings: Markdoc's and React's. */
const TEXT_ATTRIBUTES: ReadonlySet<string> = new Set(["id", "colspan", "rowspan", "colSpan", "rowSpan"]);

/** React handles `children` and `ref`; each renderer reads `style` through `styleMap`. */
const NOT_ATTRIBUTES: ReadonlySet<string> = new Set(["children", "ref", "style"]);

/** React's own objects carry a symbol `$$typeof`, which no Markdown, JSON or YAML value can. */
function isReactObject(value: object): boolean {
  return typeof (value as { $$typeof?: unknown }).$$typeof === "symbol";
}

/** A string or a finite number; `undefined` for anything else, so the attribute is not written. */
export function attributeValue(value: unknown): string | number | undefined {
  if (typeof value === "string") return value;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** `attributeValue` as text: a string as it is, a finite number as its digits, anything else `undefined`. */
export function attributeText(value: unknown): string | undefined {
  const text = attributeValue(value);
  return text === undefined ? undefined : String(text);
}

/** The props without the values React cannot write. Returns the same object when nothing is dropped. */
export function writableProps(props: Record<string, unknown>): Record<string, unknown> {
  let kept: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(props)) {
    if (isWritable(key, value)) continue;
    kept ??= { ...props };
    delete kept[key];
  }
  return kept ?? props;
}

/** Whether React can render `value` as an element: a non-empty string, a function or a React object. */
function isElementType(value: unknown): boolean {
  if (typeof value === "string") return value !== "";
  if (typeof value === "function") return true;
  return typeof value === "object" && value !== null && typeof (value as { $$typeof?: unknown }).$$typeof === "symbol";
}

function isWritable(key: string, value: unknown): boolean {
  if (NOT_ATTRIBUTES.has(key)) return true;
  if (key === "theme") return isComponentTheme(value);
  if (key === "className" || key === "class") return typeof value === "string";
  if (ELEMENT_PROPS.has(key)) return isElementType(value);
  switch (typeof value) {
    case "symbol":
      return false;
    case "number":
      return Number.isFinite(value);
    case "boolean":
      return !TEXT_ATTRIBUTES.has(key);
    case "object":
      return value === null || isReactObject(value);
    default:
      return true;
  }
}
