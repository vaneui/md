import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import Markdoc from '@markdoc/markdoc';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { headingAnchors, rewriteLinks, visit, type MdTransform } from '../transform';
import { untrustedPreset, type MdPreset } from '../preset';
import { strictSanitizePolicy } from '../sanitize';
import { parseYamlFrontmatter } from '../yaml';
import type { MdProps } from '../types';
import { FORBIDDEN_ATTRIBUTES, FORBIDDEN_ELEMENTS, PLAIN_DATA_YAML, TAG_SHAPE_PAYLOADS } from './fencePayloads';
import { runWithTimeout } from './runWithTimeout';

// Markdoc's React renderer takes any object whose `$$mdtype` is "Tag" for a tag, and the value of
// a variable reaches it unchanged (see `TAG_SHAPE_PAYLOADS` in fencePayloads.ts). Data that only
// looks like a tag is plain data: it renders as nothing, like any other map, wherever the Markdown
// reads it (inline, on its own line, in a heading, a list item, a table cell, link text, bold text,
// a quote, a condition, a function's result, an attribute value, a partial's `variables`), from
// wherever it comes (a YAML frontmatter, the `frontmatter` prop, `config.variables`, a preset's
// `variables`), also inside a list or a map, at every level of trust, through `<Md>`, the client
// `Md` and `MdStream`, in client and server markup. No forbidden element or attribute appears, and
// the rest of the document renders. Each check compares the document with the same document in
// which the payload is ordinary plain data (`PLAIN_DATA_YAML`).
//
// Real tags keep rendering: `Markdoc.Tag` instances that the package, a tag's or node's own
// `transform`, or a `transform` hook builds, also with another copy of Markdoc (an app and the
// package can load two: the CommonJS and the ES module build, or two versions).

/** Fails the test on a `console.error`, which is how React reports an element or a value it cannot render. */
const failOnConsoleError = (): void => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => spy.mockRestore());
};

/** Ids from `useId` differ between two roots. */
const normalize = (html: string): string => html.replace(/«r[0-9a-z]+»/g, '«id»').replace(/_r_[0-9a-z]+_/g, '_id_');

const FORBIDDEN_SELECTOR = FORBIDDEN_ELEMENTS.join(',');

/**
 * Whether two rendered documents are the same DOM: the same elements, text and attribute values,
 * ids from `useId` aside, in any attribute order (an element MdStream keeps from an earlier step
 * gets an attribute added later at the end of its list).
 */
const sameDom = (received: HTMLElement, expected: HTMLElement): boolean => {
  const normalized = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) element.setAttribute(attribute.name, normalize(attribute.value));
    }
    return copy;
  };
  return normalized(received).isEqualNode(normalized(expected));
};

/** What must never appear in a rendered tree: a forbidden element, a forbidden attribute, junk text. */
const expectInert = (root: Element): void => {
  expect([...root.querySelectorAll(FORBIDDEN_SELECTOR)].map((element) => element.outerHTML.slice(0, 80))).toEqual([]);
  const attributes = [...root.querySelectorAll('*')].flatMap((element) =>
    [...element.attributes].map((attribute) => attribute.name.toLowerCase()).filter((name) => FORBIDDEN_ATTRIBUTES.test(name)),
  );
  expect(attributes).toEqual([]);
  expect(root.innerHTML.match(/.{0,60}(?:\[object |evil\.example|javascript:).{0,20}/g) ?? []).toEqual([]);
};

/** The client render's markup, inert, with the document's last words in it. */
const clientHtml = (element: React.ReactElement): string =>
  runWithTimeout(() => {
    const { container, unmount } = render(element);
    expectInert(container);
    expect(container.textContent).toContain('The end.');
    const html = normalize(container.innerHTML);
    unmount();
    return html;
  }, 10000);

/** Server markup, inert, with the document's last words in it. */
const serverHtml = (element: React.ReactElement): string =>
  runWithTimeout(() => {
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(element);
    }).not.toThrow();
    const host = document.createElement('div');
    host.innerHTML = html;
    expectInert(host);
    expect(html).toContain('The end.');
    return normalize(html);
  }, 10000);

type Renderer = [name: string, renderMd: (props: MdProps) => React.ReactElement];

const CLIENT_RENDERERS: Renderer[] = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const SERVER_RENDERERS: Renderer[] = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

/** The levels of trust: the README's untrusted setup is `untrustedPreset` with `parseYamlFrontmatter`. */
const LEVELS: Array<[name: string, props: Partial<MdProps>]> = [
  ['the default config', {}],
  ['untrustedPreset', { presets: [untrustedPreset] }],
  ['sanitize: strictSanitizePolicy', { sanitize: strictSanitizePolicy }],
];

/** The partials the documents use: each shows the value it is given. */
const PARTIALS = {
  block: 'Partial {% $value %} body.',
  inline: 'inline {% $value %} text',
};

/** Every place the Markdown reads the variable `v`, then a last paragraph. */
const sitesDocument = (v: string): string =>
  [
    `Before {% ${v} %} after.`,
    `{% ${v} %}`,
    `# Heading {% ${v} %}`,
    `## Anchor {% id=${v} %}`,
    `- Item {% ${v} %}\n- Second item`,
    `| Head | Other |\n|---|---|\n| Cell {% ${v} %} | d |`,
    `A [link {% ${v} %}](/x) here.`,
    `Some **bold {% ${v} %}** text.`,
    `> Quote {% ${v} %}`,
    `{% if true %}\nIn a condition: {% ${v} %}\n{% /if %}`,
    `Through a function: {% default(${v}, "none") %}`,
    '```js {% content=' + v + ' %}\nfence body\n```',
    `{% partial file="block" variables={value: ${v}} /%}`,
    `Inline partial: {% partial file="inline" variables={value: ${v}} /%} here.`,
    'The end.',
  ].join('\n\n');

/** A value's YAML text as JavaScript, as `parseYamlFrontmatter` reads it (aliases make the same object). */
const valueOf = (yaml: string): unknown => parseYamlFrontmatter(`x: ${yaml}`).x;

/** Where the value comes from: the variable the Markdown reads, and the props that put the value there. */
interface Source {
  name: string;
  variable: string;
  /** The document's frontmatter, for the YAML source. */
  frontmatter?: (yaml: string) => string;
  props: (value: unknown) => Partial<MdProps>;
}

const YAML_SOURCE: Source = {
  name: 'a YAML frontmatter',
  variable: '$markdoc.frontmatter.x',
  frontmatter: (yaml) => `---\nx: ${yaml}\n---\n\n`,
  props: () => ({ parseFrontmatter: parseYamlFrontmatter }),
};

const SOURCES: Source[] = [
  YAML_SOURCE,
  { name: 'the frontmatter prop', variable: '$markdoc.frontmatter.x', props: (value) => ({ frontmatter: { x: value } }) },
  { name: 'a config.variables value', variable: '$x', props: (value) => ({ config: { variables: { x: value } } }) },
  { name: "a preset's variables", variable: '$x', props: (value) => ({ presets: [{ variables: { x: value } } as MdPreset] }) },
];

/** The props of a document whose variable holds the value written `yaml`, at a level of trust. */
const propsOf = (source: Source, level: Partial<MdProps>, yaml: string, body: (v: string) => string = sitesDocument): MdProps => {
  const own = source.props(source.frontmatter ? undefined : valueOf(yaml));
  return {
    ...level,
    ...own,
    presets: [...(level.presets ?? []), ...(own.presets ?? [])],
    config: { ...own.config, partials: PARTIALS },
    content: (source.frontmatter?.(yaml) ?? '') + body(source.variable),
  };
};

const PAYLOAD_CASES = TAG_SHAPE_PAYLOADS.map((payload) => [payload.name, payload.yaml] as const);

/** Expected markup by renderer, source and level: the document with plain data in place of the payload. */
const expectedCache = new Map<string, string>();
const expected = (key: string, html: () => string): string => {
  if (!expectedCache.has(key)) expectedCache.set(key, html());
  return expectedCache.get(key)!;
};

describe('data that looks like a Markdoc tag, in a YAML frontmatter, read at every site', () => {
  failOnConsoleError();

  describe.each(LEVELS)('with %s', (levelName, level) => {
    test('plain data in its place: every renderer renders the document, inert (control, passes before the change)', () => {
      for (const [rendererName, renderMd] of CLIENT_RENDERERS) {
        expected(`client ${rendererName} yaml ${levelName}`, () => clientHtml(renderMd(propsOf(YAML_SOURCE, level, PLAIN_DATA_YAML))));
      }
      for (const [rendererName, renderMd] of SERVER_RENDERERS) {
        expected(`server ${rendererName} yaml ${levelName}`, () => serverHtml(renderMd(propsOf(YAML_SOURCE, level, PLAIN_DATA_YAML))));
      }
    });

    describe.each(CLIENT_RENDERERS)('%s', (rendererName, renderMd) => {
      test.each(PAYLOAD_CASES)('%s: renders as nothing, like plain data; no forbidden element or attribute', (_name, yaml) => {
        const plain = expected(`client ${rendererName} yaml ${levelName}`, () => clientHtml(renderMd(propsOf(YAML_SOURCE, level, PLAIN_DATA_YAML))));
        expect(clientHtml(renderMd(propsOf(YAML_SOURCE, level, yaml)))).toBe(plain);
      });
    });

    describe.each(SERVER_RENDERERS)('server markup of %s', (rendererName, renderMd) => {
      test.each(PAYLOAD_CASES)('%s: renders as nothing, like plain data; no forbidden element or attribute', (_name, yaml) => {
        const plain = expected(`server ${rendererName} yaml ${levelName}`, () => serverHtml(renderMd(propsOf(YAML_SOURCE, level, PLAIN_DATA_YAML))));
        expect(serverHtml(renderMd(propsOf(YAML_SOURCE, level, yaml)))).toBe(plain);
      });
    });
  });
});

describe('data that looks like a Markdoc tag, from the frontmatter prop, config.variables and a preset', () => {
  failOnConsoleError();

  const OTHER_SOURCES = SOURCES.filter((source) => source !== YAML_SOURCE);
  const RENDERERS: Array<[string, (element: React.ReactElement) => string, (props: MdProps) => React.ReactElement]> = [
    ['<Md>', clientHtml, (props) => <Md {...props} />],
    ['server markup of <Md>', serverHtml, (props) => <Md {...props} />],
    ['MdStream', clientHtml, (props) => <MdStream {...props} />],
    ['server markup of the client <Md>', serverHtml, (props) => <ClientMd {...props} />],
  ];

  describe.each(OTHER_SOURCES.map((source) => [source.name, source] as const))('%s', (_sourceName, source) => {
    describe.each(LEVELS.slice(0, 2))('with %s', (levelName, level) => {
      describe.each(RENDERERS)('%s', (rendererName, html, renderMd) => {
        test.each(PAYLOAD_CASES)('%s: renders as nothing, like plain data', (_name, yaml) => {
          const plain = expected(`${rendererName} ${source.name} ${levelName}`, () => html(renderMd(propsOf(source, level, PLAIN_DATA_YAML))));
          expect(html(renderMd(propsOf(source, level, yaml)))).toBe(plain);
        });
      });
    });
  });

  // Values YAML cannot write, given by an app's own data.
  const scriptShape = { $$mdtype: 'Tag', name: 'script', attributes: {}, children: ['alert(1)'] };
  const deepChain = (depth: number) => {
    let node: Record<string, unknown> = { $$mdtype: 'Tag', name: 'span', attributes: {}, children: ['deep'] };
    for (let level = 1; level < depth; level += 1) node = { $$mdtype: 'Tag', name: 'span', attributes: {}, children: [node] };
    return node;
  };
  /** Each value, and the same value with plain data in place of each tag shape. */
  const JS_ONLY: Array<[string, () => unknown, () => unknown]> = [
    ['a tag shape without a prototype', () => Object.assign(Object.create(null), scriptShape), () => ({ plain: 'data' })],
    [
      'a list holding a tag shape without a prototype',
      () => ['before', Object.assign(Object.create(null), scriptShape)],
      () => ['before', { plain: 'data' }],
    ],
    [
      'a tag shape whose attributes have no prototype',
      () => ({ ...scriptShape, name: 'div', attributes: Object.assign(Object.create(null), { dangerouslySetInnerHTML: { __html: '<img src=x onerror=alert(1)>' } }) }),
      () => ({ plain: 'data' }),
    ],
    ['tag shapes nested 5,000 deep', () => deepChain(5000), () => ({ plain: 'data' })],
  ];

  describe.each(OTHER_SOURCES.map((source) => [source.name, source] as const))('%s, values only an app can give', (_sourceName, source) => {
    const props = (value: unknown): MdProps => ({ ...source.props(value), content: sitesDocument(source.variable), config: { ...source.props(value).config, partials: PARTIALS } });
    test.each(JS_ONLY)('%s: renders as nothing, like plain data (client and server markup of <Md>)', (_name, value, plain) => {
      expect(clientHtml(<Md {...props(value())} />)).toBe(clientHtml(<Md {...props(plain())} />));
      expect(serverHtml(<Md {...props(value())} />)).toBe(serverHtml(<Md {...props(plain())} />));
    });
  });
});

describe('data that looks like a Markdoc tag, inside a list or a map (YAML frontmatter, untrustedPreset)', () => {
  failOnConsoleError();

  const WRAPPINGS: Array<[name: string, wrap: (yaml: string) => string, read: string]> = [
    ['in a list, after a string', (yaml) => `[before, ${yaml}]`, ''],
    ['in a list in a list', (yaml) => `[[${yaml}], after]`, ''],
    ['a map value, read by its key', (yaml) => `{inner: ${yaml}}`, '.inner'],
    ['in a list in a map value, read by its key', (yaml) => `{inner: [before, ${yaml}]}`, '.inner'],
  ];
  const level = { presets: [untrustedPreset] };

  describe.each(WRAPPINGS)('%s', (_wrapping, wrap, read) => {
    const source: Source = { ...YAML_SOURCE, variable: YAML_SOURCE.variable + read };
    test.each(PAYLOAD_CASES)('%s: renders as nothing, like plain data (server markup of <Md>, client MdStream)', (_name, yaml) => {
      expect(serverHtml(<Md {...propsOf(source, level, wrap(yaml))} />)).toBe(serverHtml(<Md {...propsOf(source, level, wrap(PLAIN_DATA_YAML))} />));
      expect(clientHtml(<MdStream {...propsOf(source, level, wrap(yaml))} />)).toBe(
        clientHtml(<MdStream {...propsOf(source, level, wrap(PLAIN_DATA_YAML))} />),
      );
    });
  });
});

describe('data that looks like a Markdoc tag, streamed one character at a time', () => {
  failOnConsoleError();

  const STREAMED = TAG_SHAPE_PAYLOADS.filter((payload) =>
    [
      'a script element',
      'an iframe with srcDoc',
      'a div with dangerouslySetInnerHTML',
      'a built-in renderer by name (MdLink)',
      'a name that is a map',
      'children that are a string',
      'a tag shape that holds itself (YAML alias)',
    ].includes(payload.name),
  );

  /** A short document: inline, on its own line, as an id, in a partial. */
  const streamDocument = (v: string) =>
    [`Before {% ${v} %} after.`, `{% ${v} %}`, `## Anchor {% id=${v} %}`, `{% partial file="block" variables={value: ${v}} /%}`, 'The end.'].join('\n\n');

  test('the streamed payloads are in the list', () => {
    expect(STREAMED).toHaveLength(7);
  });

  test.each(STREAMED.map((payload) => [payload.name, payload.yaml] as const))(
    '%s (untrustedPreset): every step renders with no forbidden element or attribute, and it ends equal to <Md> with plain data',
    (_name, yaml) => {
      const props = propsOf(YAML_SOURCE, { presets: [untrustedPreset] }, yaml, streamDocument);
      const content = props.content;
      const { container, rerender } = render(<MdStream {...props} content="" />);
      const found: Array<[number, string]> = [];
      for (let end = 1; end <= content.length; end += 1) {
        runWithTimeout(() => act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />)), 10000);
        for (const element of container.querySelectorAll(FORBIDDEN_SELECTOR)) found.push([end, element.outerHTML.slice(0, 60)]);
        for (const element of container.querySelectorAll('[id]')) {
          if (/\[object /.test(element.id)) found.push([end, element.outerHTML.slice(0, 60)]);
        }
      }
      expect(found).toEqual([]);
      const plain = propsOf(YAML_SOURCE, { presets: [untrustedPreset] }, PLAIN_DATA_YAML, streamDocument);
      const reference = render(<Md {...plain} />);
      expect(sameDom(container, reference.container)).toBe(true);
      expect(container.textContent).toBe(reference.container.textContent);
    },
  );
});

// An app's own tag whose component shows an attribute it is given as a React node (a string or an
// element): Markdoc's renderer turns a tag in an attribute value into an element, which is how a
// tag's `transform` passes rendered content to its component. Data that only looks like a tag is
// not turned into one there either.

/** Shows `title`, and each entry of `items`, when it is text or a React element. */
const Note: React.FC<{ title?: unknown; items?: unknown; children?: React.ReactNode }> = ({ title, items, children }) => {
  const node = (value: unknown) => (typeof value === 'string' || React.isValidElement(value) ? value : null);
  return (
    <aside data-note="">
      <span data-title="">{node(title)}</span>
      <span data-items="">{Array.isArray(items) ? items.map((item, index) => <React.Fragment key={index}>{node(item)}</React.Fragment>) : null}</span>
      {children}
    </aside>
  );
};

const noteConfig = {
  tags: {
    note: { render: 'Note', attributes: { title: { type: String }, items: { type: Array } } },
    // A tag whose own transform puts a real tag in an attribute.
    realnote: {
      render: 'Note',
      transform(node: { transformChildren: (config: unknown) => unknown[] }, config: unknown) {
        return new Markdoc.Tag('Note', { title: new Markdoc.Tag('strong', {}, ['Real title']) }, node.transformChildren(config) as never);
      },
    },
  },
  components: { Note },
};

describe("data that looks like a Markdoc tag, as an attribute value of an app's own tag", () => {
  failOnConsoleError();

  const body = (v: string) =>
    [`{% note title=${v} items=[${v}, "listed"] %}\nNote body\n{% /note %}`, `{% note title={inner: ${v}} %}\nSecond note\n{% /note %}`, 'The end.'].join('\n\n');
  const props = (yaml: string): MdProps => ({
    parseFrontmatter: parseYamlFrontmatter,
    presets: [untrustedPreset],
    config: noteConfig as MdProps['config'],
    content: `---\nx: ${yaml}\n---\n\n${body('$markdoc.frontmatter.x')}`,
  });

  test.each(PAYLOAD_CASES)('%s: the component is given no element for it (client and server markup of <Md>, MdStream)', (_name, yaml) => {
    expect(clientHtml(<Md {...props(yaml)} />)).toBe(clientHtml(<Md {...props(PLAIN_DATA_YAML)} />));
    expect(serverHtml(<Md {...props(yaml)} />)).toBe(serverHtml(<Md {...props(PLAIN_DATA_YAML)} />));
    expect(serverHtml(<MdStream {...props(yaml)} />)).toBe(serverHtml(<MdStream {...props(PLAIN_DATA_YAML)} />));
  });

  test('a string attribute is shown, as before (control)', () => {
    const { container } = render(<Md {...props('"A title"')} />);
    expect(container.querySelector('[data-title]')).toHaveTextContent('A title');
    expect(container.querySelector('[data-items]')).toHaveTextContent('A titlelisted');
  });

  test("a real tag a tag's transform puts in an attribute is rendered, as before (control)", () => {
    for (const renderMd of [(p: MdProps) => <Md {...p} />, (p: MdProps) => <MdStream {...p} />]) {
      const { container, unmount } = render(renderMd({ config: noteConfig as MdProps['config'], content: '{% realnote %}\nBody\n{% /realnote %}\n\nThe end.' }));
      expect(container.querySelector('[data-title] strong')).toHaveTextContent('Real title');
      unmount();
    }
  });
});

// The transform hooks the package ships, and an app's own built on `visit`, walk the tree the
// document renders. Data that looks like a tag stopped them: `headingAnchors` read `children.length`
// of a shape without children and called `children.some` on a string, `rewriteLinks` read `href`
// of a shape without attributes, and a shape's text went into a heading's slug. They work as with
// plain data.

describe('data that looks like a Markdoc tag, under a transform hook', () => {
  failOnConsoleError();

  /** An app's own hook: marks every link to open in a new tab. */
  const appHook: MdTransform = (tree) => {
    visit(tree, () => true, (tag) => {
      if (typeof tag.attributes.href === 'string' && tag.children.length > 0) tag.attributes.target = '_blank';
    });
    return tree;
  };

  const HOOKS: Array<[string, MdTransform]> = [
    ['headingAnchors()', headingAnchors()],
    ['headingAnchors({ link: true })', headingAnchors({ link: true })],
    ['rewriteLinks', rewriteLinks((href) => `${href}?ref=docs`)],
    ["an app's own hook built on visit", appHook],
  ];

  const hookDocument = (yaml: string) =>
    `---\nx: ${yaml}\n---\n\n# Title {% $markdoc.frontmatter.x %}\n\nText {% $markdoc.frontmatter.x %} and [a link](/x).\n\nThe end.`;

  describe.each(HOOKS)('%s', (_hookName, transform) => {
    test.each(PAYLOAD_CASES)('%s: the document renders as with plain data (client and server markup, MdStream)', (_name, yaml) => {
      const props = (y: string): MdProps => ({ parseFrontmatter: parseYamlFrontmatter, transform, content: hookDocument(y) });
      expect(clientHtml(<Md {...props(yaml)} />)).toBe(clientHtml(<Md {...props(PLAIN_DATA_YAML)} />));
      expect(serverHtml(<Md {...props(yaml)} />)).toBe(serverHtml(<Md {...props(PLAIN_DATA_YAML)} />));
      expect(clientHtml(<MdStream {...props(yaml)} />)).toBe(clientHtml(<MdStream {...props(PLAIN_DATA_YAML)} />));
    });
  });
});

describe('real Markdoc tags keep rendering', () => {
  failOnConsoleError();

  /** Another copy of Markdoc, as an app may load next to the package's (the other module build, or another version). */
  let OtherMarkdoc: typeof Markdoc;
  jest.isolateModules(() => {
    const loaded = require('@markdoc/markdoc');
    OtherMarkdoc = (loaded.default ?? loaded) as typeof Markdoc;
  });

  test('the other copy is another module: its Tag is another class', () => {
    expect(OtherMarkdoc.Tag).not.toBe(Markdoc.Tag);
  });

  /** A hook that adds a paragraph of real tags, built with `Tag`. */
  const addTags = (Tag: typeof Markdoc.Tag, text: string): MdTransform => (tree) => {
    if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) {
      tree.children.push(
        new Tag('MdParagraph', {}, ['Hook: ', new Tag('strong', {}, [text]), ' and ', new Tag('MdLink', { href: '/hook' }, ['a hook link'])]),
      );
    }
    return tree;
  };

  describe.each([
    ["the package's Markdoc", () => Markdoc.Tag],
    ['another copy of Markdoc (passes before the change)', () => OtherMarkdoc.Tag],
  ] as const)('built with %s', (_copy, tagClass) => {
    test.each([...CLIENT_RENDERERS])('a transform hook adds them: %s renders them (passes before the change)', (_name, renderMd) => {
      const { container, unmount } = render(renderMd({ content: 'First paragraph.\n\nThe end.', transform: addTags(tagClass(), 'Bold from a hook') }));
      const paragraph = [...container.querySelectorAll('p')].find((p) => p.textContent?.startsWith('Hook: '));
      expect(paragraph?.querySelector('strong')).toHaveTextContent('Bold from a hook');
      expect(paragraph?.querySelector('a')).toHaveAttribute('href', '/hook');
      unmount();
      expect(serverHtml(renderMd({ content: 'First paragraph.\n\nThe end.', transform: addTags(tagClass(), 'Bold from a hook') }))).toMatch(
        /<strong>Bold from a hook<\/strong>/,
      );
    });

    test("a tag's own transform builds them: they render (passes before the change)", () => {
      const Tag = tagClass();
      const config = {
        tags: {
          box: {
            render: 'aside',
            transform: (node: { transformChildren: (config: unknown) => unknown[] }, config: unknown) =>
              new Tag('aside', { 'data-box': '' }, [new Tag('em', {}, ['Boxed']), ...(node.transformChildren(config) as never[])]),
          },
        },
      };
      const { container } = render(<Md config={config as MdProps['config']} content={'{% box %}\nInside\n{% /box %}\n\nThe end.'} />);
      expect(container.querySelector('aside[data-box] em')).toHaveTextContent('Boxed');
      expect(container.querySelector('aside[data-box]')).toHaveTextContent('Inside');
    });
  });

  test("a real tag a hook builds holds frontmatter data that looks like a tag: the tag renders, the data renders nothing", () => {
    for (const { name, yaml } of TAG_SHAPE_PAYLOADS) {
      const hook = (value: unknown): MdTransform => (tree) => {
        if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) {
          tree.children.push(new Markdoc.Tag('MdParagraph', {}, ['Title: ', new Markdoc.Tag('strong', { 'data-from': 'hook' }, [value as string])]));
        }
        return tree;
      };
      const content = 'First paragraph.\n\nThe end.';
      const html = serverHtml(<Md content={content} transform={hook(valueOf(yaml))} />);
      expect([name, html]).toEqual([name, serverHtml(<Md content={content} transform={hook(valueOf(PLAIN_DATA_YAML))} />)]);
      expect(html).toMatch(/<strong data-from="hook"><\/strong>/);
    }
  });

  test("a hook sets frontmatter data that looks like a tag as an attribute of an app's tag: the component is given no element for it", () => {
    for (const { name, yaml } of TAG_SHAPE_PAYLOADS) {
      const hook = (value: unknown): MdTransform => (tree) => {
        visit(tree, 'Note', (tag) => {
          tag.attributes.title = value;
        });
        return tree;
      };
      const content = '{% note %}\nBody\n{% /note %}\n\nThe end.';
      const config = noteConfig as MdProps['config'];
      const html = serverHtml(<Md config={config} content={content} transform={hook(valueOf(yaml))} />);
      expect([name, html]).toEqual([name, serverHtml(<Md config={config} content={content} transform={hook(valueOf(PLAIN_DATA_YAML))} />)]);
    }
  });

  test('variable data that is no tag shape renders as before: text and numbers show, maps render nothing (passes before the change)', () => {
    const { container } = render(
      <Md
        parseFrontmatter={parseYamlFrontmatter}
        content={'---\na: Text value\nb: 42\nc: {name: script, children: [x]}\nd: [one, two]\n---\n\nA {% $markdoc.frontmatter.a %}, {% $markdoc.frontmatter.b %}, [{% $markdoc.frontmatter.c %}], {% $markdoc.frontmatter.d %}.\n\nThe end.'}
      />,
    );
    expect(container.querySelector('p')).toHaveTextContent('A Text value, 42, [], onetwo.');
  });
});

// The same walk, without a tag shape: Markdoc's renderer walks attribute data, and the value of a
// variable as a child, all the way down. Data that holds itself (a YAML alias) overflowed the stack
// there, and the whole document rendered nothing.

describe('variable data that holds itself (a YAML alias)', () => {
  failOnConsoleError();

  test('a map that holds itself, as an attribute value: not written; the document renders as with plain data', () => {
    const doc = (yaml: string) => `---\nx: ${yaml}\n---\n\n## Anchor {% id=$markdoc.frontmatter.x %}\n\nThe end.`;
    for (const renderMd of [(p: MdProps) => <Md {...p} />, (p: MdProps) => <MdStream {...p} />]) {
      expect(serverHtml(renderMd({ parseFrontmatter: parseYamlFrontmatter, content: doc('&self {self: *self}') }))).toBe(
        serverHtml(renderMd({ parseFrontmatter: parseYamlFrontmatter, content: doc(PLAIN_DATA_YAML) })),
      );
    }
  });

  test("a map that holds itself, as an attribute value of an app's tag: the document renders", () => {
    const content = '---\nx: &self {self: *self}\n---\n\n{% note title=$markdoc.frontmatter.x %}\nBody\n{% /note %}\n\nThe end.';
    const html = serverHtml(<Md parseFrontmatter={parseYamlFrontmatter} config={noteConfig as MdProps['config']} content={content} />);
    expect(html).toContain('Body');
  });

  test('a list that holds itself, read as content: the document renders, and the rest of it is there', () => {
    const content = '---\nx: &self [before, *self]\n---\n\nA {% $markdoc.frontmatter.x %} b\n\nThe end.';
    for (const renderMd of [(p: MdProps) => <Md {...p} />, (p: MdProps) => <MdStream {...p} />]) {
      const html = serverHtml(renderMd({ parseFrontmatter: parseYamlFrontmatter, content }));
      expect(html).toContain('b</p>');
    }
  });
});
