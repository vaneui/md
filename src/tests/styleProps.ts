// Shared by the tests of a `style` that reaches a renderer from a `transform` hook or an app's own
// node: what React does with a `style` that is not a map, and how to see it in jsdom.
//
// React reads `style` as a map of CSS properties. It throws on a string or a number ("The `style`
// prop expects a mapping from style properties to values, not a string"), in a client render and in
// server rendering alike, so the whole document fails. A list is an object, so React takes its
// indexes for property names: the server markup gets `style="0:color: red"`, and a browser's client
// render runs `element.style[0] = "color: red"`, which throws "Failed to set an indexed property [0]
// on 'CSSStyleDeclaration'" because a browser's style declaration has no indexed setter, and the
// document renders nothing. jsdom accepts that assignment, so `browserStyleDeclarations` makes it
// throw here as it does in a browser.

import { visit, type MdTransform } from '../transform';

/** `style` values that are not a map of CSS properties. Each one is dropped, and the document renders. */
export const STYLES_NOT_A_MAP: ReadonlyArray<[string, unknown]> = [
  ['a string', 'color: red'],
  ['a number', 12],
  ['a list of declarations', ['color: red']],
  ['a list of maps (the form other React renderers take)', [{ color: 'red' }]],
];

// A map is not always one React can apply. Its client render reads a style map with
// `styles.hasOwnProperty(name)`, so a map with an own `hasOwnProperty` key throws "styles.hasOwnProperty
// is not a function" (jsdom throws too), and so does a map without `Object.prototype`. It sets a name
// made of digits as `element.style[0] = ...`, which a browser refuses (see `browserStyleDeclarations`).
// Server markup takes both: `has-own-property:1px` and `0:red`, which no browser reads. Markdown makes
// such maps: Markdoc reads `{% style={hasOwnProperty: 1} %}` and `{% style={0: "red"} %}` into them, and
// YAML reads `style: {hasOwnProperty: 1}` in a `vaneui` fence.

/** The declarations kept next to a key React cannot set: a plain name, a camelCase name and a custom property. */
export const KEPT_STYLE = { color: 'red', backgroundColor: 'blue', '--x': '1px' } as const;

/** `KEPT_STYLE` as an element's inline declarations read it (`declarationsOf`). */
export const KEPT_DECLARATIONS: Readonly<Record<string, string>> = { color: 'red', 'background-color': 'blue', '--x': '1px' };

/**
 * Maps of CSS properties with keys React's client render cannot set, next to `KEPT_STYLE`. Each such
 * key is dropped and the declarations next to it are kept, so the element gets `KEPT_DECLARATIONS`.
 */
export const MAPS_WITH_KEYS_REACT_CANNOT_SET: ReadonlyArray<[string, Record<string, unknown>]> = [
  ['an own hasOwnProperty key', { hasOwnProperty: 1, ...KEPT_STYLE }],
  ['names made of digits', { 0: 'red', 12: 'blue', ...KEPT_STYLE }],
  ['an own hasOwnProperty key and a name made of digits', { hasOwnProperty: 'none', 0: 'red', ...KEPT_STYLE }],
];

// A map React can set is not always one it can write either: React writes a declaration's value as
// text. A string goes as it is, a number with `px` where the property takes a length, and a boolean,
// `null` or `undefined` as nothing. Any other value is made text with `'' + value` in server markup
// and by assigning it to `element.style` in a client render, so (React 19.1, probed in Node and jsdom):
// - an object whose own `toString` is not a function (`{toString: 1}`, `{toString: null}`), one whose
//   `toString` throws, a list holding such an object, an object without a prototype and a symbol make
//   React throw ("Cannot convert object to primitive value", "Cannot convert a Symbol value to a
//   string") on the server and in a client render, so the whole document renders nothing;
// - any other object or list is written as its text: `--bad:[object Object]`, `--bad:red,blue`, a
//   date's long form, a function's source code (`--bad:() => 'red'`), which no browser reads;
// - NaN and Infinity are written as `NaNpx` and `Infinitypx`, with a React error in development
//   ("`NaN` is an invalid value for the `minWidth` css style property").
// Markdown makes some of them: Markdoc reads `{% style={color: {toString: 1}} %}` and
// `{% width={toString: 1} %}` on a table header cell, and YAML reads `style: {width: {toString: 1}}`
// or `.nan` in a `vaneui` fence. Through `<Md>`, Markdoc's React renderer copies an attribute's maps
// first, so an object without a prototype or a date reaches React as `{}` and is written
// `[object Object]`; `sanitizeSpecProps` hands it to React as it is. A bigint is left out: React
// writes its digits, as it does the same digits in a string, without an error.

/** A declaration's value React cannot write, with its text in a Markdoc attribute and in YAML when those can write it. */
export interface StyleValue {
  kind: string;
  value: unknown;
  /** The value as a Markdoc attribute writes it (`{% style={color: <markdoc>} %}`). */
  markdoc?: string;
  /** The value as YAML in a `vaneui` fence writes it (`style: {color: <yaml>}`). */
  yaml?: string;
}

/**
 * Declaration values React cannot write (see above). In a style map, each one is dropped with its
 * key and the map's other declarations are kept, so `withStyleValue(value)` gives an element
 * `KEPT_DECLARATIONS`.
 */
export const STYLE_VALUES_REACT_CANNOT_WRITE: ReadonlyArray<StyleValue> = [
  { kind: 'a map whose own toString is a number', value: { toString: 1 }, markdoc: '{toString: 1}', yaml: '{toString: 1}' },
  { kind: 'a map whose own toString is null', value: { toString: null }, markdoc: '{toString: null}', yaml: '{toString: null}' },
  { kind: 'a list holding such a map', value: [{ toString: 1 }], markdoc: '[{toString: 1}]', yaml: '[{toString: 1}]' },
  {
    kind: 'a map whose toString throws',
    value: {
      toString() {
        throw new Error('toString of a style value');
      },
    },
  },
  { kind: 'a map without a prototype', value: Object.create(null) },
  { kind: 'a symbol', value: Symbol('red') },
  { kind: 'a map', value: { a: 1 }, markdoc: '{a: 1}', yaml: '{a: 1}' },
  { kind: 'a list of strings', value: ['red', 'blue'], markdoc: '["red", "blue"]', yaml: '[red, blue]' },
  { kind: 'a date', value: new Date(0) },
  { kind: 'a function', value: () => 'red' },
  { kind: 'NaN', value: NaN, yaml: '.nan' },
  { kind: 'Infinity', value: Infinity, yaml: '.inf' },
  { kind: '-Infinity', value: -Infinity, yaml: '-.inf' },
];

/**
 * `KEPT_STYLE` with a value React cannot write, under a length property (`minWidth`, where React adds
 * `px` to a number) and a custom property (`--bad`, which keeps any text it is given, so a value
 * written as text shows in jsdom as it would in a browser).
 */
export const withStyleValue = (value: unknown): Record<string, unknown> => ({ minWidth: value, '--bad': value, ...KEPT_STYLE });

/** `withStyleValue` as a Markdoc attribute value (`{% style=... %}`), from the value's Markdoc text. */
export const markdocStyleWith = (value: string): string =>
  `{minWidth: ${value}, "--bad": ${value}, color: "red", backgroundColor: "blue", "--x": "1px"}`;

/** `withStyleValue` as a YAML flow map in a `vaneui` fence, from the value's YAML text. */
export const yamlStyleWith = (value: string): string =>
  `{minWidth: ${value}, "--bad": ${value}, color: red, backgroundColor: blue, "--x": 1px}`;

/** The declarations `withStyleValue` adds (`min-width`, `--bad`) in server markup's `style` attributes. */
export const unwrittenStyleDeclarations = (html: string): string[] =>
  [...html.matchAll(/\sstyle="([^"]*)"/g)].flatMap((match) =>
    match[1].split(';').filter((declaration) => /^\s*(min-width|--bad)\s*:/.test(declaration)),
  );

/**
 * A map of React's own value types: kept as it is. A string and a finite number are written (a number
 * with `px` on a length), and a boolean, `null` or `undefined` write nothing.
 */
export const STYLE_OF_REACT_VALUE_TYPES: Readonly<Record<string, unknown>> = {
  ...KEPT_STYLE,
  maxWidth: 12,
  opacity: 0.5,
  zIndex: -1,
  '--n': 0,
  display: null,
  visibility: false,
  textAlign: undefined,
};

/** `STYLE_OF_REACT_VALUE_TYPES` as an element's inline declarations read it (`declarationsOf`). */
export const DECLARATIONS_OF_REACT_VALUE_TYPES: Readonly<Record<string, string>> = {
  ...KEPT_DECLARATIONS,
  'max-width': '12px',
  opacity: '0.5',
  'z-index': '-1',
  '--n': '0',
};

/** A copy of a value in which every map, at any depth, has no prototype (as a custom parser may return). */
export const withoutPrototypes = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutPrototypes);
  if (typeof value !== 'object' || value === null) return value;
  const copy = Object.create(null) as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) copy[key] = withoutPrototypes(item);
  return copy;
};

/**
 * The property names of server markup's `style` attributes that come from a key React's client
 * render cannot set: `has-own-property` (an own `hasOwnProperty` key) and a name made of digits.
 */
export const unsettableStyleNames = (html: string): string[] =>
  [...html.matchAll(/\sstyle="([^"]*)"/g)].flatMap((match) =>
    match[1]
      .split(';')
      .map((declaration) => declaration.split(':')[0].trim())
      .filter((name) => name.toLowerCase() === 'has-own-property' || /^\d+$/.test(name)),
  );

/** A transform hook that gives every tag of the renderers named a `style`. */
export const styleHook =
  (style: unknown, names: string | readonly string[]): MdTransform =>
  (tree) => {
    const wanted = new Set(typeof names === 'string' ? [names] : names);
    visit(tree, (tag) => wanted.has(tag.name), (tag) => {
      tag.attributes.style = style;
    });
    return tree;
  };

/** Every `style` attribute of server markup that names a property by an index, as React writes a list (`0:color: red`). */
export const indexedStyles = (html: string): string[] =>
  [...html.matchAll(/\sstyle="([^"]*)"/g)]
    .map((match) => match[1])
    .filter((value) => value.split(';').some((declaration) => /^\s*\d+\s*:/.test(declaration)));

/** The inline declarations of an element, property name to value. */
export const declarationsOf = (element: Element): Record<string, string> => {
  const style = (element as HTMLElement).style;
  const declarations: Record<string, string> = {};
  for (let i = 0; i < style.length; i++) declarations[style.item(i)] = style.getPropertyValue(style.item(i));
  return declarations;
};

/**
 * Keys of an element's style declaration that hold no declaration: an index past its length, or one
 * whose entry is not a property name (`style[0] = "color: red"` in jsdom).
 */
export const indexedStyleKeys = (element: Element): string[] => {
  const style = (element as HTMLElement).style;
  return Object.keys(style).filter(
    (key) => /^\d+$/.test(key) && !(Number(key) < style.length && /^-{0,2}[a-z][a-z0-9-]*$/.test(String(style[Number(key)]))),
  );
};

/**
 * For the tests of the enclosing `describe`: `element.style` throws on an indexed assignment, as a
 * browser's `CSSStyleDeclaration` does, so a client render that writes a list as a style fails here
 * the way it fails in a browser instead of passing in jsdom.
 */
export function browserStyleDeclarations(): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style');
  if (!descriptor?.get) throw new Error('jsdom no longer defines HTMLElement.prototype.style: update browserStyleDeclarations');
  const getStyle = descriptor.get;
  const proxies = new WeakMap<CSSStyleDeclaration, CSSStyleDeclaration>();

  const browserLike = (style: CSSStyleDeclaration): CSSStyleDeclaration => {
    let proxy = proxies.get(style);
    if (!proxy) {
      proxy = new Proxy(style, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, key, value) {
          if (typeof key === 'string' && /^\d+$/.test(key)) {
            throw new TypeError(
              `Failed to set an indexed property [${key}] on 'CSSStyleDeclaration': Indexed property setter is not supported.`,
            );
          }
          return Reflect.set(target, key, value, target);
        },
      });
      proxies.set(style, proxy);
    }
    return proxy;
  };

  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'style', {
      ...descriptor,
      get(this: HTMLElement) {
        return browserLike(getStyle.call(this) as CSSStyleDeclaration);
      },
    });
  });
  afterEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'style', descriptor);
  });
}
