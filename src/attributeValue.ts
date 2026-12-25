import { ELEMENT_PROPS, isComponentTheme } from "./specComponent";

/**
 * Attribute values a built-in renderer puts on its element, as React can write them. `<Md>` passes
 * a built-in renderer's props through `writableProps` (`reactWith` in `components/md.tsx`), and the
 * renderers check the attributes they read themselves (`attributeValue`, `attributeText`), also
 * when they are rendered outside `<Md>`. Internal: no entry exports this module.
 *
 * Markdoc passes a tag attribute's value as it is written, whatever the schema's `type` says
 * (`Markdoc.validate` reports a wrong type, rendering does not check it), so plain Markdown can give
 * a renderer any value: `# Heading {% id={toString: 1} %}`, `| c {% colspan=[1, 2] %} |`, or a
 * frontmatter variable that holds a YAML map, a list, `.nan` or `.inf`. A `transform` hook or an app's
 * own node can give any attribute any value too. React writes an attribute's value as text
 * (`'' + value`):
 * - a map whose `toString` is not a function (`{toString: 1}`, `{toString: null}`), or a list
 *   holding one, made React throw "Cannot convert object to primitive value" on the server and in a
 *   client render, so the whole document rendered nothing;
 * - any other map or list was written as junk (`id="[object Object]"`, `id="1,2"`), NaN as `NaN`
 *   (with a React error) and Infinity as `Infinity`;
 * - a boolean on an attribute that takes text (`id`, `colSpan`, `rowSpan`) is not written, and React
 *   logs an error for it.
 */

/**
 * Attributes that take text, on which a boolean is dropped, by the name Markdoc gives them
 * (`colspan`) and the one React reads (`colSpan`). A boolean anywhere else is kept: the renderers'
 * VaneUI elements read their boolean props (`secondary`, `fontBold`) from the same props, and the
 * renderers check the text attributes they read themselves (`href`, `title`, `src`, `alt`).
 */
const TEXT_ATTRIBUTES: ReadonlySet<string> = new Set(["id", "colspan", "rowspan", "colSpan", "rowSpan"]);

/**
 * Props that are no attributes, left as they are: React renders `children` and attaches a `ref` (a
 * `useRef` object is a plain map), and each renderer reads `style` through `styleMap`, which keeps
 * the declarations React can write.
 */
const NOT_ATTRIBUTES: ReadonlySet<string> = new Set(["children", "ref", "style"]);

/**
 * One of React's own objects (an element, a component such as a `forwardRef` given as `tag`), which
 * carry a symbol `$$typeof` no Markdown, JSON or YAML value can.
 */
function isReactObject(value: object): boolean {
  return typeof (value as { $$typeof?: unknown }).$$typeof === "symbol";
}

/**
 * The value of an attribute that takes text, as React writes it: a string, or a finite number.
 * Anything else (a map, a list, a boolean, NaN, Infinity, `null`) is `undefined`, so the attribute is
 * not written.
 */
export function attributeValue(value: unknown): string | number | undefined {
  if (typeof value === "string") return value;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** `attributeValue` as text: a string as it is, a finite number as its digits, anything else `undefined`. */
export function attributeText(value: unknown): string | undefined {
  const text = attributeValue(value);
  return text === undefined ? undefined : String(text);
}

/**
 * The props a renderer spreads onto its element, without the values React cannot write: a map, a
 * list, a class instance (a date, a set, a map, a URL: React writes it as junk text, or a date in the
 * time zone of the machine that renders it), a symbol, NaN or Infinity under any name, and a boolean
 * on an attribute that takes text (`TEXT_ATTRIBUTES`). Strings, finite numbers, the other booleans
 * (VaneUI props), `null`, `undefined`, functions and React's own objects pass as they are, and so do
 * `children`, `ref` and `style` (`NOT_ATTRIBUTES`). A `theme` that is not a component theme
 * (`isComponentTheme`) is dropped too, whatever its value: every renderer's element is a
 * `@vaneui/ui` component, which renders through the theme it is given in place of its own, and a
 * `transform` hook that set `theme: "dark"` made it throw `theme.getComponentConfig is not a
 * function`, so the document rendered nothing. `className` and `class` are kept only as strings,
 * and `tag`, with `as`, its new name (`ELEMENT_PROPS`), only when it names an element
 * (`isElementType`): the `@vaneui/ui` element splits its `className` into classes and renders its
 * `tag`, or its `as` where it knows that name, so a number or a boolean a hook set there threw
 * `className.split is not a function` or "Element type is invalid", and one that names nothing
 * (`null`, `undefined`, `""`) replaced the element a renderer chose itself (the `p` of a paragraph).
 * Returns the same object when nothing is dropped, a copy otherwise; the props given are never
 * changed.
 */
export function writableProps(props: Record<string, unknown>): Record<string, unknown> {
  let kept: Record<string, unknown> | undefined;
  for (const [key, value] of Object.entries(props)) {
    if (isWritable(key, value)) continue;
    kept ??= { ...props };
    delete kept[key];
  }
  return kept ?? props;
}

/**
 * Whether `value` names an element React can render as a renderer's `tag` or `as`: a non-empty
 * string (an element name), a function (a component) or one of React's own objects (`forwardRef`,
 * `memo`), which carry a symbol `$$typeof` no Markdown can write.
 */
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
