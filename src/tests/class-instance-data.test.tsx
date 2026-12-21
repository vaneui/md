import React from 'react';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { untrustedPreset, type MdPreset } from '../preset';
import { parseYamlFrontmatter } from '../yaml';
import type { MdProps } from '../types';
import { CLASS_INSTANCE_FENCE_PAYLOADS, TAG_SHAPE_PAYLOADS, fence } from './fencePayloads';
import { defaultRegistry } from '../registry';
import { runWithTimeout } from './runWithTimeout';
import { CONTENT_SITES, FORBIDDEN_SELECTOR, PARTIALS, clientHtml, failOnConsoleError, sameDom, serverHtml, sitesDocument } from './variableSites';

// Variable data reaches the document as it is given, and React renders text, numbers, lists and
// its own elements as a child, and throws on any other object: "Objects are not valid as a React
// child". `parseYamlFrontmatter` turns YAML's explicit tags into class instances (`!!timestamp` a
// Date, `!!set` a Set, `!!omap` a Map), and the `frontmatter` prop, `config.variables` and a preset's
// `variables` take any value an app gives. So `{% $markdoc.frontmatter.x %}` with
// `x: !!timestamp 2001-12-14` stopped the whole document, with `untrustedPreset` too, and so did a
// `Date`, a `RegExp`, an `Error`, a `URL`, a boxed `Number`, an instance of an app's own class, or a
// `Set` or `Map` holding a map; a `Promise` suspended the render, which the server cannot finish and a
// client render never shows. React iterates a Set or a Map, so a member shaped like a Markdoc tag
// reaches it as a member, not as a tag. A function or a symbol made React log an error.
//
// Such a value renders as nothing or as text (which one is not pinned), at every site the Markdown
// reads it as content, also inside a list or a map; the rest of the document renders, nothing is
// thrown or logged, and no `[object ...]` text appears. A Set or Map member shaped like a tag renders
// no forbidden element. Through `<Md>`, the client `Md` and `MdStream` (also streamed), in client
// and server markup, with the default config and `untrustedPreset`.
//
// The same YAML tags reach a `vaneui` fence's props (`CLASS_INSTANCE_FENCE_PAYLOADS`): at the floor a
// Date or a Map `title` was written as `title="[object Object]"`, and a Buffer as a component's
// value was read as props named `0`, `1`, ..., which React logged as invalid attribute names.

/** An app's own class: an instance of it is no plain data. */
class Point {
  constructor(
    public x = 1,
    public y = 2,
  ) {}
}

/** Values only JavaScript can give (the `frontmatter` prop, `config.variables`, a preset), each made fresh per render. */
const JS_VALUES: Array<[name: string, value: () => unknown]> = [
  ['a Date', () => new Date(0)],
  ['a Set holding a map', () => new Set([{ b: 1 }])],
  ['a Map holding a map', () => new Map([['k', { c: 1 }]])],
  ['a Map whose key is a map', () => new Map([[{ c: 1 }, 'v']])],
  ['a RegExp', () => /pattern/g],
  ['an Error', () => new Error('boom')],
  ['a URL', () => new URL('https://example.com/path')],
  ['a WeakMap', () => new WeakMap()],
  ['an ArrayBuffer', () => new ArrayBuffer(2)],
  ["an instance of the app's own class", () => new Point()],
  ['a boxed Number', () => new Number(7)],
  ['a boxed Boolean', () => new Boolean(true)],
  // A pending one: React suspends on a promise child and, once it settles, logs from outside the
  // test, which would stop the whole run before the change.
  ['a Promise', () => new Promise(() => undefined)],
  ['a function', () => () => 'called'],
  ['a symbol', () => Symbol('s')],
  ['a boxed String (passes before the change)', () => new String('boxed')],
  ['a Set of text (passes before the change)', () => new Set(['one', 'two'])],
];

/** Values YAML gives through `parseYamlFrontmatter`'s explicit tags. */
const YAML_VALUES: Array<[name: string, yaml: string]> = [
  ['!!timestamp (a Date)', '!!timestamp 2001-12-14'],
  ['!!timestamp with a time (a Date)', '!!timestamp 2001-12-14t21:59:43.10-05:00'],
  ['!!set holding a map (a Set)', '!!set {? {b: 1}}'],
  ['!!omap holding a map (a Map)', '!!omap [{k: {c: 1}}]'],
  ['!!binary (a Buffer, passes before the change)', '!!binary aGVsbG8='],
];

/** How a value is held: as it is, or inside a list or a map (as the tag-shape tests do), and how the Markdown reads it. */
const WRAPPINGS: Array<[name: string, wrap: (value: unknown) => unknown, wrapYaml: (yaml: string) => string, read: string]> = [
  ['as it is', (value) => value, (yaml) => yaml, ''],
  ['in a list, after a string', (value) => ['before', value], (yaml) => `[before, ${yaml}]`, ''],
  ['in a list in a list', (value) => [[value], 'after'], (yaml) => `[[${yaml}], after]`, ''],
  ['a map value, read by its key', (value) => ({ inner: value }), (yaml) => `{inner: ${yaml}}`, '.inner'],
  ['in a list in a map value, read by its key', (value) => ({ inner: ['before', value] }), (yaml) => `{inner: [before, ${yaml}]}`, '.inner'],
];

/** Where a value comes from: the variable the Markdown reads, and the props that put the value there. */
const SOURCES: Array<[name: string, variable: string, props: (value: unknown) => Partial<MdProps>]> = [
  ['the frontmatter prop', '$markdoc.frontmatter.x', (value) => ({ frontmatter: { x: value } })],
  ['a config.variables value', '$x', (value) => ({ config: { variables: { x: value } } })],
  ["a preset's variables", '$x', (value) => ({ presets: [{ variables: { x: value } } as MdPreset] })],
];

const LEVELS: Array<[name: string, props: Partial<MdProps>]> = [
  ['the default config', {}],
  ['untrustedPreset', { presets: [untrustedPreset] }],
];

/** The props of the sites document reading `variable`, with `own` props at a level of trust. */
const propsOf = (own: Partial<MdProps>, level: Partial<MdProps>, variable: string, frontmatter = ''): MdProps => ({
  ...level,
  ...own,
  presets: [...(level.presets ?? []), ...(own.presets ?? [])],
  config: { ...own.config, partials: PARTIALS },
  content: frontmatter + sitesDocument(variable, CONTENT_SITES),
});

/** The words of every site, which render whatever the value is. */
const SITE_WORDS = CONTENT_SITES.flatMap((site) => site.words);

/** Client and server markup of `element()`: inert, with every site's words and "The end." (`element` makes the values fresh for each render). */
const expectRendered = (element: () => React.ReactElement, renders: Array<'client' | 'server'> = ['client', 'server']): void => {
  for (const kind of renders) {
    const host = document.createElement('div');
    host.innerHTML = kind === 'client' ? clientHtml(element()) : serverHtml(element());
    for (const word of SITE_WORDS) expect([word, host.textContent?.includes(word)]).toEqual([word, true]);
  }
};

const RENDERERS: Array<[name: string, renderMd: (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

describe('variable data that is a class instance, read at every site', () => {
  failOnConsoleError();

  describe.each(LEVELS)('with %s', (_levelName, level) => {
    describe.each(RENDERERS)('%s', (_rendererName, renderMd) => {
      test.each(YAML_VALUES)('a YAML frontmatter, %s: the document renders; no error, no [object text (client and server markup)', (_name, yaml) => {
        const frontmatter = `---\nx: ${yaml}\n---\n\n`;
        expectRendered(() => renderMd(propsOf({ parseFrontmatter: parseYamlFrontmatter }, level, '$markdoc.frontmatter.x', frontmatter)));
      });

      describe.each(SOURCES)('%s', (_sourceName, variable, sourceProps) => {
        test.each(JS_VALUES)('%s: the document renders; no error, no [object text (client and server markup)', (_name, value) => {
          expectRendered(() => renderMd(propsOf(sourceProps(value()), level, variable)));
        });
      });
    });
  });

  describe.each(WRAPPINGS.slice(1))('%s (untrustedPreset; server markup of <Md>, client MdStream)', (_wrapping, wrap, wrapYaml, read) => {
    const level = { presets: [untrustedPreset] };

    test.each(YAML_VALUES)('a YAML frontmatter, %s: the document renders; no error, no [object text', (_name, yaml) => {
      const props = () => propsOf({ parseFrontmatter: parseYamlFrontmatter }, level, `$markdoc.frontmatter.x${read}`, `---\nx: ${wrapYaml(yaml)}\n---\n\n`);
      expectRendered(() => <Md {...props()} />, ['server']);
      expectRendered(() => <MdStream {...props()} />, ['client']);
    });

    test.each(JS_VALUES)('config.variables, %s: the document renders; no error, no [object text', (_name, value) => {
      const props = () => propsOf({ config: { variables: { x: wrap(value()) } } }, level, `$x${read}`);
      expectRendered(() => <Md {...props()} />, ['server']);
      expectRendered(() => <MdStream {...props()} />, ['client']);
    });
  });

  test('the frontmatter prop holding a Date, read in a sentence: the sentence and the rest render (client and server markup)', () => {
    const content = 'Published {% $markdoc.frontmatter.date %} by the team.\n\n# {% $markdoc.frontmatter.title %}\n\nThe end.';
    for (const [, renderMd] of RENDERERS) {
      const props: MdProps = { content, frontmatter: { date: new Date(0), title: 'Release notes' } };
      for (const html of [clientHtml(renderMd(props)), serverHtml(renderMd(props))]) {
        const host = document.createElement('div');
        host.innerHTML = html;
        expect(host.querySelector('p')?.textContent).toMatch(/^Published .*by the team\.$/);
        expect(host.querySelector('h1')).toHaveTextContent('Release notes');
      }
    }
  });
});

describe('a Set or Map member shaped like a Markdoc tag', () => {
  failOnConsoleError();

  const content = (variable: string) => `Before {% ${variable} %} after.\n\n{% ${variable} %}\n\n# Heading {% ${variable} %}\n\nThe end.`;
  const valueOf = (yaml: string): unknown => parseYamlFrontmatter(`x: ${yaml}`).x;

  /** Each way a Set or a Map holds the shape. */
  const HOLDERS: Array<[name: string, hold: (shape: unknown) => unknown]> = [
    ['a Set member', (shape) => new Set([shape])],
    ['a Set member, after text', (shape) => new Set(['text', shape])],
    ['a Map value', (shape) => new Map([['k', shape]])],
    ['a Map key', (shape) => new Map([[shape, 'v']])],
    ['a Set in a list', (shape) => ['before', new Set([shape])]],
  ];

  describe.each(HOLDERS)('%s', (_holder, hold) => {
    test.each(TAG_SHAPE_PAYLOADS.map((payload) => [payload.name, payload.yaml] as const))(
      '%s: no forbidden element or attribute, and the document renders (config.variables, untrustedPreset, client and server markup of <Md>, MdStream)',
      (_name, yaml) => {
        const props = (): MdProps => ({ presets: [untrustedPreset], config: { variables: { x: hold(valueOf(yaml)) } }, content: content('$x') });
        clientHtml(<Md {...props()} />);
        serverHtml(<Md {...props()} />);
        clientHtml(<MdStream {...props()} />);
        serverHtml(<ClientMd {...props()} />);
      },
    );
  });

  test.each([
    ['!!set', '!!set {? {$$mdtype: Tag, name: script, children: [x]}}'],
    ['!!omap', '!!omap [{k: {$$mdtype: Tag, name: script, children: [x]}}]'],
    ['!!set holding a div with dangerouslySetInnerHTML', '!!set {? {$$mdtype: Tag, name: div, attributes: {dangerouslySetInnerHTML: {__html: "<img src=x onerror=alert(1)>"}}}}'],
  ])('%s in a YAML frontmatter: no <script>, and the document renders (untrustedPreset and the default config)', (_name, yaml) => {
    for (const level of [{ presets: [untrustedPreset] }, {}]) {
      const props: MdProps = { ...level, parseFrontmatter: parseYamlFrontmatter, content: `---\nx: ${yaml}\n---\n\n${content('$markdoc.frontmatter.x')}` };
      for (const [, renderMd] of RENDERERS) {
        clientHtml(renderMd(props));
        expect(serverHtml(renderMd(props))).not.toMatch(/<script|<img|onerror/i);
      }
    }
  });
});

describe('variable data that is a class instance, streamed one character at a time', () => {
  failOnConsoleError();

  // A function or a symbol is left out: React's client renderer logs its error once per component,
  // so after the tests above a client render alone shows nothing; the tests above check the server
  // markup too, which logs it every time.
  const STREAMED = JS_VALUES.filter(([name]) =>
    ['a Date', 'a Set holding a map', 'a Map holding a map', "an instance of the app's own class", 'a Promise'].includes(name),
  );
  const content = 'Before {% $x %} after.\n\n# Heading {% $x %}\n\n- Item {% $x %}\n- Second item\n\n| A |\n|---|\n| Cell {% $x %} |\n\nThe end.';

  test('the streamed values are in the list', () => {
    expect(STREAMED).toHaveLength(5);
  });

  test.each(STREAMED)('%s (config.variables, untrustedPreset): every step renders with no error and no [object text, and it ends equal to <Md>', (_name, value) => {
    const x = value();
    const props: MdProps = { presets: [untrustedPreset], config: { variables: { x } }, content };
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const found: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end += 1) {
      runWithTimeout(() => act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />)), 10000);
      for (const element of container.querySelectorAll(FORBIDDEN_SELECTOR)) found.push([end, element.outerHTML.slice(0, 60)]);
      if (/\[object /.test(container.innerHTML)) found.push([end, container.innerHTML.slice(0, 120)]);
    }
    expect(found).toEqual([]);
    expect(container.textContent).toContain('The end.');
    const reference = render(<Md {...props} />);
    expect(sameDom(container, reference.container)).toBe(true);
  });
});

// The same YAML tags in a `vaneui` fence: a fence prop is the value YAML gives too.

describe("YAML's explicit tags in a vaneui fence", () => {
  failOnConsoleError();

  const FENCE_LEVELS: Array<[name: string, props: Partial<MdProps>]> = [
    ['the floor (no policy)', {}],
    ['untrustedPreset', { presets: [untrustedPreset] }],
  ];
  const props = (level: Partial<MdProps>, yaml: string): MdProps => ({
    ...level,
    parseFrontmatter: parseYamlFrontmatter,
    components: defaultRegistry,
    content: `${fence(yaml)}\n\nThe end.`,
  });

  describe.each(FENCE_LEVELS)('%s', (_levelName, level) => {
    test.each(CLASS_INSTANCE_FENCE_PAYLOADS.map((payload) => [payload.name, payload.yaml] as const))(
      '%s: renders with no error and no [object text (client and server markup of <Md>, MdStream, the client <Md>)',
      (_name, yaml) => {
        clientHtml(<Md {...props(level, yaml)} />);
        serverHtml(<Md {...props(level, yaml)} />);
        clientHtml(<MdStream {...props(level, yaml)} />);
        serverHtml(<ClientMd {...props(level, yaml)} />);
      },
    );
  });

  test.each(
    CLASS_INSTANCE_FENCE_PAYLOADS.filter((payload) => ['a Date as a title', 'a Buffer as the value of a Text', 'a Set holding a map as children'].includes(payload.name)).map(
      (payload) => [payload.name, payload.yaml] as const,
    ),
  )('%s, streamed one character at a time: every step renders with no error and no [object text, and it ends equal to <Md>', (_name, yaml) => {
    const all = props({}, yaml);
    const { container, rerender } = render(<MdStream {...all} content="" />);
    const found: Array<[number, string]> = [];
    for (let end = 1; end <= all.content.length; end += 1) {
      runWithTimeout(() => act(() => rerender(<MdStream {...all} content={all.content.slice(0, end)} />)), 10000);
      for (const element of container.querySelectorAll(FORBIDDEN_SELECTOR)) found.push([end, element.outerHTML.slice(0, 60)]);
      if (/\[object /.test(container.innerHTML)) found.push([end, container.innerHTML.slice(0, 120)]);
    }
    expect(found).toEqual([]);
    const reference = render(<Md {...all} />);
    expect(sameDom(container, reference.container)).toBe(true);
  });
});
