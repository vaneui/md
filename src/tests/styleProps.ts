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
