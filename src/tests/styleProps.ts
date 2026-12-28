// jsdom accepts an indexed style that a browser refuses, so `browserStyleDeclarations` makes it throw.

import { visit, type MdTransform } from '../transform';

/** `style` values that are not a map of CSS properties. Each one is dropped, and the document renders. */
export const STYLES_NOT_A_MAP: ReadonlyArray<[string, unknown]> = [
  ['a string', 'color: red'],
  ['a number', 12],
  ['a list of declarations', ['color: red']],
  ['a list of maps (the form other React renderers take)', [{ color: 'red' }]],
];

// React calls `style.hasOwnProperty`, and a browser refuses a name made of digits.

/** The declarations kept next to a key React cannot set: a plain name, a camelCase name and a custom property. */
export const KEPT_STYLE = { color: 'red', backgroundColor: 'blue', '--x': '1px' } as const;

/** `KEPT_STYLE` as an element's inline declarations read it (`declarationsOf`). */
export const KEPT_DECLARATIONS: Readonly<Record<string, string>> = { color: 'red', 'background-color': 'blue', '--x': '1px' };

/** Each such key is dropped, and the declarations next to it stay. */
export const MAPS_WITH_KEYS_REACT_CANNOT_SET: ReadonlyArray<[string, Record<string, unknown>]> = [
  ['an own hasOwnProperty key', { hasOwnProperty: 1, ...KEPT_STYLE }],
  ['names made of digits', { 0: 'red', 12: 'blue', ...KEPT_STYLE }],
  ['an own hasOwnProperty key and a name made of digits', { hasOwnProperty: 'none', 0: 'red', ...KEPT_STYLE }],
];

// React writes a value as text: it throws on some of these and writes the others as junk.

export interface StyleValue {
  kind: string;
  value: unknown;
  /** The value as a Markdoc attribute writes it (`{% style={color: <markdoc>} %}`). */
  markdoc?: string;
  /** The value as YAML in a `vaneui` fence writes it (`style: {color: <yaml>}`). */
  yaml?: string;
}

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

/** `minWidth` takes `px` for a number; `--bad` keeps any text, so junk shows in jsdom too. */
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

/** As React writes a list: `0:color: red`. */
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

/** An index past the end, or one whose entry is not a property name. */
export const indexedStyleKeys = (element: Element): string[] => {
  const style = (element as HTMLElement).style;
  return Object.keys(style).filter(
    (key) => /^\d+$/.test(key) && !(Number(key) < style.length && /^-{0,2}[a-z][a-z0-9-]*$/.test(String(style[Number(key)]))),
  );
};

/** A browser throws on an indexed style and jsdom does not. */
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
