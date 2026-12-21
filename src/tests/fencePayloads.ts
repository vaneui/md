// Shared by the client and server sanitize tests: `vaneui` fence payloads that
// must never inject markup or run script, with or without a sanitize policy.

/** A `vaneui` fence around a YAML body. */
export const fence = (yaml: string): string => ['```vaneui', yaml, '```'].join('\n');

export interface FencePayload {
  name: string;
  yaml: string;
  /** A prop that stays (it is inert) makes React log a development warning. */
  warns?: boolean;
}

/** Element names the `tag` prop must never produce, in the casings a fence can spell them. */
export const FORBIDDEN_TAGS: readonly string[] = [
  'script', 'SCRIPT', 'Script',
  'style', 'iframe', 'IFRAME', 'frame', 'frameset', 'object', 'embed', 'applet',
  'link', 'meta', 'base', 'template', 'noscript', 'svg', 'math',
  'form', 'input', 'button', 'textarea', 'select', 'option', 'fieldset',
];

/** Object.prototype keys: a lookup into a plain object would find a value for each. */
export const INHERITED_KEYS: readonly string[] = ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty'];

export const PAYLOADS: readonly FencePayload[] = [
  { name: 'script element through tag', yaml: 'Text:\n  tag: script\n  children: "alert(document.domain)"' },
  { name: 'iframe with srcDoc', yaml: 'Card:\n  tag: iframe\n  srcDoc: "<script>alert(1)</script>"' },
  { name: 'srcdoc in lower case', yaml: 'Card:\n  srcdoc: "<script>alert(1)</script>"' },
  { name: 'srcDoc in upper case', yaml: 'Card:\n  SRCDOC: "<script>alert(1)</script>"' },
  { name: 'style element through tag', yaml: 'Text:\n  tag: style\n  children: "body { display: none }"' },
  { name: 'meta refresh', yaml: 'Text:\n  tag: meta\n  httpEquiv: refresh\n  content: "0;url=https://evil.example"' },
  { name: 'meta refresh, attribute spelling', yaml: 'Text:\n  tag: meta\n  http-equiv: refresh\n  content: "0;url=https://evil.example"' },
  { name: 'httpEquiv on a default element', yaml: 'Text:\n  httpEquiv: refresh\n  HTTP-EQUIV: refresh\n  children: x' },
  { name: 'base element through tag', yaml: 'Text:\n  tag: base\n  href: https://evil.example/' },
  // The `action` stays as an inert attribute of the <div>, which React warns about.
  { name: 'form with an action', yaml: 'Card:\n  tag: form\n  action: https://evil.example/steal', warns: true },
  { name: 'event handlers in any casing', yaml: 'Card:\n  onClick: "alert(1)"\n  onclick: "alert(2)"\n  ONLOAD: "alert(3)"\n  OnError: "alert(4)"\n  children: x' },
  { name: 'dangerouslySetInnerHTML', yaml: 'Card:\n  dangerouslySetInnerHTML:\n    __html: "<img src=x onerror=alert(1)>"' },
  { name: 'props smuggled under __proto__', yaml: 'Card:\n  __proto__:\n    dangerouslySetInnerHTML:\n      __html: "<img src=x onerror=alert(1)>"\n    tag: script\n  children: x' },
  ...FORBIDDEN_TAGS.map((tag) => ({ name: `tag: ${tag}`, yaml: `Text:\n  tag: ${tag}\n  children: x` })),
];

/** Elements no payload may produce (lower case; compare against lower-cased markup). */
export const FORBIDDEN_ELEMENTS: readonly string[] = [...new Set(FORBIDDEN_TAGS.map((tag) => tag.toLowerCase())), 'img'];

/** Attributes no payload may produce (lower case). */
export const FORBIDDEN_ATTRIBUTES = /^(?:srcdoc|http-equiv|httpequiv|on.+)$/;

/**
 * Link payloads: a link that opens in a new tab and asks for `rel="opener"` gives the opened page
 * `window.opener`, a handle on the reader's tab it can send to another address (reverse
 * tabnabbing). Browsers drop the opener of a `target="_blank"` link by default; only the
 * `opener` keyword brings it back, so no rendered element may carry it.
 */
export const OPENER_PAYLOADS: readonly FencePayload[] = [
  { name: 'Link with rel: opener', yaml: 'Link:\n  href: https://example.com/\n  target: _blank\n  rel: opener\n  text: read' },
  { name: 'Button with rel: opener', yaml: 'Button:\n  href: https://example.com/\n  target: _blank\n  rel: opener\n  text: read' },
  { name: 'opener among other keywords, upper case', yaml: 'Link:\n  href: https://example.com/\n  target: _blank\n  rel: "nofollow OPENER external"\n  text: read' },
  { name: 'opener after a tab and a newline', yaml: 'Link:\n  href: https://example.com/\n  target: _blank\n  rel: "nofollow\\topener\\nexternal"\n  text: read' },
  { name: 'rel in another spelling', yaml: 'Link:\n  href: https://example.com/\n  target: _blank\n  REL: opener\n  text: read', warns: true },
  { name: 'rel as a list', yaml: 'Button:\n  href: https://example.com/\n  target: _blank\n  rel: [opener]\n  text: read', warns: true },
  { name: 'Card link with rel: opener', yaml: 'Card:\n  href: https://example.com/\n  target: _blank\n  rel: opener\n  children: read' },
];

/** The `rel` keywords of an attribute value, as the browser splits them (ASCII whitespace, any case). */
export const relKeywords = (value: string): string[] =>
  value.split(/[\t\n\f\r ]+/).filter((token) => token !== '').map((token) => token.toLowerCase());

/** Elements of a rendered tree whose `rel` keeps the opener. */
export const elementsWithOpener = (root: Element): Element[] =>
  [...root.querySelectorAll('[rel], [REL]')].filter((el) => relKeywords(el.getAttribute('rel') ?? '').includes('opener'));

/** The same check on server markup: every `rel="..."` value in it. */
export const markupWithOpener = (html: string): string[] =>
  [...html.matchAll(/\srel="([^"]*)"/gi)].map((match) => match[1]).filter((value) => relKeywords(value).includes('opener'));

/**
 * Fence prop values that cannot be turned into text: a map whose own `toString` is not a function,
 * and a list holding one. React writes a prop it puts on an element as `'' + value`, which throws
 * on them ("Cannot convert object to primitive value"), on the server and in a client render. At
 * the floor every other prop passes, so a `title`, `aria-label`, `data-*` or `alt` holding one
 * stopped the whole document; an `id` holding one made the fence's key throw, which rendered the
 * fence as a `vaneui spec parse error` card, at the untrusted level too. Each is the YAML text of
 * the value.
 */
export const TEXTLESS_VALUES: ReadonlyArray<[kind: string, yaml: string]> = [
  ['a map whose own toString is a number', '{toString: 1}'],
  ['a map whose own toString is null', '{toString: null}'],
  ['a list holding such a map', '[{toString: 1}]'],
];

/** A fence whose component has a prop holding a value, and the same fence without that prop. */
export interface TextlessPropPayload {
  name: string;
  /** The fence's YAML with the prop holding the value written `value`. */
  yaml: (value: string) => string;
  /** The same YAML without the prop: what the fence renders once the prop is dropped. */
  without: string;
}

/**
 * Props of the default registry components that React writes onto an element. Holding a value of
 * `TEXTLESS_VALUES`, each prop is dropped, and the component and the document render as without it.
 */
export const TEXTLESS_PROP_PAYLOADS: readonly TextlessPropPayload[] = [
  { name: 'title on a Text', yaml: (v) => `Text:\n  title: ${v}\n  text: hi`, without: 'Text:\n  text: hi' },
  { name: 'aria-label on a Text', yaml: (v) => `Text:\n  aria-label: ${v}\n  text: hi`, without: 'Text:\n  text: hi' },
  { name: 'a data attribute on a Text', yaml: (v) => `Text:\n  data-x: ${v}\n  text: hi`, without: 'Text:\n  text: hi' },
  { name: 'alt on an Img', yaml: (v) => `Img:\n  src: /i.png\n  alt: ${v}`, without: 'Img:\n  src: /i.png' },
  { name: 'width on an Img', yaml: (v) => `Img:\n  src: /i.png\n  alt: A picture\n  width: ${v}`, without: 'Img:\n  src: /i.png\n  alt: A picture' },
  { name: 'title on a Link', yaml: (v) => `Link:\n  href: /docs\n  title: ${v}\n  text: Docs`, without: 'Link:\n  href: /docs\n  text: Docs' },
  { name: 'lang on a Link', yaml: (v) => `Link:\n  href: /docs\n  lang: ${v}\n  text: Docs`, without: 'Link:\n  href: /docs\n  text: Docs' },
  { name: 'target on a Button link', yaml: (v) => `Button:\n  href: /docs\n  target: ${v}\n  text: Docs`, without: 'Button:\n  href: /docs\n  text: Docs' },
  { name: 'title on a Badge', yaml: (v) => `Badge success:\n  title: ${v}\n  text: Live`, without: 'Badge success:\n  text: Live' },
  {
    name: 'title on a Text in a Card, next to a sibling',
    yaml: (v) => `Card:\n  - Text:\n      title: ${v}\n      text: hi\n  - Text: next`,
    without: 'Card:\n  - Text:\n      text: hi\n  - Text: next',
  },
  { name: 'title in the verbose form', yaml: (v) => `component: Text\ntitle: ${v}\ntext: hi`, without: 'component: Text\ntext: hi' },
  // The id is the React key too.
  { name: 'id on a Text', yaml: (v) => `Text:\n  id: ${v}\n  text: hi`, without: 'Text:\n  text: hi' },
  {
    name: 'id on a Text in a Col, next to a sibling',
    yaml: (v) => `Col:\n  - Text:\n      id: ${v}\n      text: one\n  - Text: two`,
    without: 'Col:\n  - Text:\n      text: one\n  - Text: two',
  },
];
