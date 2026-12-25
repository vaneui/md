import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import Markdoc, { type Config, type ValidateError } from '@markdoc/markdoc';
import { writableProps } from '../attributeValue';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { defaultComponents, defaultNodesConfig, defaultTagsConfig } from '../config/default-config';
import { parseMarkdown } from '../tags';
import { headingAnchors, visit, type MdTransform } from '../transform';
import { untrustedPreset } from '../preset';
import { parseYamlFrontmatter } from '../yaml';
import { defaultTheme } from '@vaneui/ui';
import type { MdProps } from '../types';

// Markdoc passes the value of a tag attribute as it is written, whatever its type: the schema's
// `type` is checked by `Markdoc.validate`, never when the document renders. Every built-in node
// takes the global `id` and `class` attributes, and some declare their own (`colspan` and
// `rowspan` on a table cell, `width` and `align` on a header cell, `content` and `language` on a
// code block). An annotation sets them in plain Markdown, `# Heading {% id={toString: 1} %}`,
// and a frontmatter variable can hold any YAML value (`{% id=$markdoc.frontmatter.x %}`). The
// renderers spread the value onto their element, and React writes an attribute's value as text:
// - an object whose own `toString` is not a function (`{toString: 1}`, `{toString: null}`), or a
//   list holding one, made React throw "Cannot convert object to primitive value" on the server
//   and in a client render, so the whole document rendered nothing, with the default config and
//   under `untrustedPreset`, which keeps the tag syntax;
// - a code block's `content` that is not text made React throw "Objects are not valid as a React
//   child", and a `language` that is not text was written as `Code, [object Object]`;
// - any other map or list was written as junk (`id="[object Object]"`, `id="1,2"`,
//   `colSpan="[object Object]"`), and NaN and Infinity as `NaN` (with a React error) and
//   `Infinity`.
// Such a value is not written: the element renders as it does without that attribute, and the
// rest of the document renders. A string and a finite number are written as before; React writes
// nothing for a boolean, as before, and must not log an error for it either.

/** Fails the test on a `console.error`, which is how React reports a value it cannot write. */
const failOnConsoleError = (): void => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => spy.mockRestore());
};

/** An attribute value as the Markdown writes it, with the frontmatter that defines the variable it reads. */
interface AttributeValue {
  kind: string;
  /** The value as written in the annotation: a Markdoc literal, or the variable. */
  markdoc: string;
  /** The frontmatter's `x`, as YAML, when the value is read from a variable. */
  yaml?: string;
}

const VARIABLE = '$markdoc.frontmatter.x';

/** Values Markdoc writes in an annotation, and YAML in the frontmatter (each read through `VARIABLE`). */
const NOT_TEXT: ReadonlyArray<[kind: string, text: string]> = [
  ['a map whose own toString is a number', '{toString: 1}'],
  ['a map whose own toString is null', '{toString: null}'],
  ['a list holding such a map', '[{toString: 1}]'],
  ['a map', '{a: 1}'],
  ['a list', '[1, 2]'],
];

/** Values only YAML writes. */
const NOT_FINITE: ReadonlyArray<[kind: string, yaml: string]> = [
  ['NaN', '.nan'],
  ['Infinity', '.inf'],
  ['-Infinity', '-.inf'],
];

/** Attribute values React cannot write as text, or writes as junk. Each one is not written. */
const UNWRITABLE: readonly AttributeValue[] = [
  ...NOT_TEXT.map(([kind, markdoc]) => ({ kind: `${kind}, in the Markdown`, markdoc })),
  ...[...NOT_TEXT, ...NOT_FINITE].map(([kind, yaml]) => ({ kind: `${kind}, from a frontmatter variable`, markdoc: VARIABLE, yaml })),
];

/** A document with frontmatter that defines `x` (`1` when the value is not read from a variable). */
const withFrontmatter = (body: string, value?: AttributeValue): string =>
  ['---', `x: ${value?.yaml ?? 1}`, '---', '', body].join('\n');

/** The annotation that gives attribute `name` the value written `value`; nothing for the document without it. */
const annotation = (name: string, value: string | undefined): string => (value === undefined ? '' : `{% ${name}=${value} %}`);

const gfmTable = (head: [string, string], row: [string, string]): string =>
  [`| ${head[0]} | ${head[1]} |`, '|---|---|', `| ${row[0]} | ${row[1]} |`].join('\n');

/** A `{% table %}` tag: a header row, a body row. `table` is the text inside its opening tag after the name. */
const tagTable = (table: string, head: string, cell: string, cell2: string): string =>
  [`{% table${table} %}`, `* ${head}`, '* Tag head 2', '---', `* ${cell}`, `* ${cell2}`, '{% /table %}'].join('\n');

const codeBlock = (info: string, body: string): string => ['```' + info, body, '```'].join('\n');

/** Where the Markdown sets an attribute on a built-in node, and the element that carries it. */
interface Site {
  /** The node the attribute lands on, and where the annotation is written. */
  name: string;
  attribute: string;
  /** The Markdown, with the attribute set to the value written `value`, or without it. */
  markdown: (value?: string) => string;
  /** The element the attribute is written on: its tag and a text it holds. */
  element: { tag: string; text: string };
}

const SITES: readonly Site[] = [
  { name: 'a heading', attribute: 'id', markdown: (v) => `# Heading${annotation('id', v)}`, element: { tag: 'H1', text: 'Heading' } },
  { name: 'a paragraph', attribute: 'id', markdown: (v) => `Paragraph${annotation('id', v)}`, element: { tag: 'P', text: 'Paragraph' } },
  { name: 'a paragraph in a quote', attribute: 'id', markdown: (v) => `> Quote${annotation('id', v)}`, element: { tag: 'P', text: 'Quote' } },
  {
    name: 'a paragraph, set inside link text',
    attribute: 'id',
    markdown: (v) => `A [link text${annotation('id', v)}](/x) here`,
    element: { tag: 'P', text: 'link text' },
  },
  {
    name: 'a paragraph, set inside bold text',
    attribute: 'id',
    markdown: (v) => `Some **bold${annotation('id', v)}** text`,
    element: { tag: 'P', text: 'bold' },
  },
  {
    name: 'a paragraph with an image',
    attribute: 'id',
    markdown: (v) => `An ![image](/i.png) here${annotation('id', v)}`,
    element: { tag: 'P', text: 'here' },
  },
  {
    name: 'a tight list item',
    attribute: 'id',
    markdown: (v) => `- Tight item${annotation('id', v)}\n- Second item`,
    element: { tag: 'LI', text: 'Tight item' },
  },
  {
    name: 'a paragraph in a loose list item',
    attribute: 'id',
    markdown: (v) => `1. Loose item${annotation('id', v)}\n\n2. Next item`,
    element: { tag: 'P', text: 'Loose item' },
  },
  {
    name: 'a table header cell',
    attribute: 'id',
    markdown: (v) => gfmTable([`Head${annotation('id', v)}`, 'B'], ['c', 'd']),
    element: { tag: 'TH', text: 'Head' },
  },
  {
    name: 'a table header cell',
    attribute: 'width',
    markdown: (v) => gfmTable([`Wide${annotation('width', v)}`, 'B'], ['c', 'd']),
    element: { tag: 'TH', text: 'Wide' },
  },
  {
    name: 'a table header cell',
    attribute: 'align',
    markdown: (v) => gfmTable([`Aligned${annotation('align', v)}`, 'B'], ['c', 'd']),
    element: { tag: 'TH', text: 'Aligned' },
  },
  {
    name: 'a table cell',
    attribute: 'id',
    markdown: (v) => gfmTable(['A', 'B'], [`Cell${annotation('id', v)}`, 'd']),
    element: { tag: 'TD', text: 'Cell' },
  },
  {
    name: 'a table cell',
    attribute: 'colspan',
    markdown: (v) => gfmTable(['A', 'B'], [`Spans${annotation('colspan', v)}`, 'd']),
    element: { tag: 'TD', text: 'Spans' },
  },
  {
    name: 'a table cell',
    attribute: 'rowspan',
    markdown: (v) => gfmTable(['A', 'B'], [`Rows${annotation('rowspan', v)}`, 'd']),
    element: { tag: 'TD', text: 'Rows' },
  },
  {
    name: 'a table cell',
    attribute: 'align',
    markdown: (v) => gfmTable(['A', 'B'], [`Right${annotation('align', v)}`, 'd']),
    element: { tag: 'TD', text: 'Right' },
  },
  {
    name: 'a {% table %} tag',
    attribute: 'id',
    markdown: (v) => tagTable(v === undefined ? '' : ` id=${v}`, 'Tag head', 'Tag cell', 'Tag cell 2'),
    element: { tag: 'TABLE', text: 'Tag head' },
  },
  {
    name: 'a header cell of a {% table %} tag',
    attribute: 'id',
    markdown: (v) => tagTable('', `Tag head${annotation('id', v)}`, 'Tag cell', 'Tag cell 2'),
    element: { tag: 'TH', text: 'Tag head' },
  },
  {
    name: 'a cell of a {% table %} tag',
    attribute: 'colspan',
    markdown: (v) => tagTable('', 'Tag head', `Tag cell${annotation('colspan', v)}`, 'Tag cell 2'),
    element: { tag: 'TD', text: 'Tag cell' },
  },
  {
    name: 'a cell of a {% table %} tag',
    attribute: 'rowspan',
    markdown: (v) => tagTable('', 'Tag head', 'Tag cell', `Tag cell 2${annotation('rowspan', v)}`),
    element: { tag: 'TD', text: 'Tag cell 2' },
  },
  {
    name: 'a code block',
    attribute: 'id',
    markdown: (v) => codeBlock(`js ${annotation('id', v)}`, 'fence one'),
    element: { tag: 'DIV', text: 'fence one' },
  },
  {
    // Without an info string the block has no language either way: the annotation replaces the one it names.
    name: 'a code block',
    attribute: 'language',
    markdown: (v) => codeBlock(annotation('language', v), 'fence two'),
    element: { tag: 'DIV', text: 'fence two' },
  },
  {
    // The block shows its own body, as without the annotation.
    name: 'a code block',
    attribute: 'content',
    markdown: (v) => codeBlock(`js ${annotation('content', v)}`, 'fence three'),
    element: { tag: 'DIV', text: 'fence three' },
  },
];

const siteName = ({ name, attribute }: Site): string => `${attribute} on ${name}`;

/** A document of the sites, each with its attribute set to the value written `value` (or without it), then a last paragraph. */
const documentOf = (sites: readonly Site[], value?: AttributeValue): string =>
  withFrontmatter([...sites.map((site) => site.markdown(value?.markdoc)), 'The end.'].join('\n\n'), value);

const FULL_DOCUMENT = (value?: AttributeValue) => documentOf(SITES, value);

/** Ids from `useId` differ between two roots. */
const normalize = (html: string): string => html.replace(/«r[0-9a-z]+»/g, '«id»').replace(/_r_[0-9a-z]+_/g, '_id_');

/** The client render's markup; the document's first and last words are there. */
const clientHtml = (element: React.ReactElement): string => {
  const { container, unmount } = render(element);
  expect(container.textContent).toContain('The end.');
  const html = normalize(container.innerHTML);
  unmount();
  return html;
};

/** Server markup; it renders, and the document's last words are there. */
const serverHtml = (element: React.ReactElement): string => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(html).toContain('The end.');
  return normalize(html);
};

const CLIENT_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const SERVER_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const PRESETS: Array<[string, Partial<MdProps>]> = [
  ['the default config', {}],
  ['untrustedPreset', { presets: [untrustedPreset] }],
];

const base: Partial<MdProps> = { parseFrontmatter: parseYamlFrontmatter };

test('every node the Markdown can annotate, and each attribute it declares, has a site', () => {
  // The nodes whose element an annotation reaches: a block's inline annotations go to the block
  // (a paragraph, a heading, a tight list item, a table cell), a code block's to the block, and a
  // `{% table %}` tag's attributes to its table. Links, images, emphasis, inline code, rules,
  // lists, quotes, table rows and sections take none from the Markdown: their annotations land on
  // the block around them (see the transform hook below for those renderers).
  const nodesSetting = (site: Site) =>
    [...Markdoc.parse(site.markdown('"x"')).walk()].filter((node) => node.type !== 'tag' && node.attributes[site.attribute] === 'x');
  const annotated = new Set(SITES.flatMap((site) => nodesSetting(site).map((node) => node.type)));
  expect([...annotated].sort()).toEqual(['fence', 'heading', 'item', 'paragraph', 'table', 'td', 'th']);
  const attributes = (type: string) =>
    SITES.filter((site) => nodesSetting(site).some((node) => node.type === type)).map((site) => site.attribute);
  expect([...new Set(attributes('td'))].sort()).toEqual(['align', 'colspan', 'id', 'rowspan']);
  expect([...new Set(attributes('th'))].sort()).toEqual(['align', 'id', 'width']);
  expect([...new Set(attributes('fence'))].sort()).toEqual(['content', 'id', 'language']);
});

test('Markdoc reads each value as written, and the variable as YAML gives it', () => {
  for (const value of UNWRITABLE) {
    const ast = Markdoc.parse(withFrontmatter(`# Heading${annotation('id', value.markdoc)}`, value));
    const heading = [...ast.walk()].find((node) => node.type === 'heading');
    if (value.yaml === undefined) {
      expect(typeof heading?.attributes.id).toBe('object');
    } else {
      expect(heading?.attributes.id).toEqual(expect.objectContaining({ path: ['markdoc', 'frontmatter', 'x'] }));
    }
  }
});

describe('an attribute value React cannot write, set by the Markdown: server markup of <Md>, site by site', () => {
  failOnConsoleError();

  describe.each(SITES.map((site) => [siteName(site), site] as const))('%s', (_name, site) => {
    test.each(UNWRITABLE)('$kind: not written; the document renders as without it', (value) => {
      const expected = serverHtml(<Md {...base} content={documentOf([site])} />);
      expect(serverHtml(<Md {...base} content={documentOf([site], value)} />)).toBe(expected);
    });
  });
});

describe('an attribute value React cannot write, set by the Markdown on every site at once', () => {
  failOnConsoleError();

  describe.each(PRESETS)('with %s', (_preset, presetProps) => {
    describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
      test.each(UNWRITABLE)('$kind: not written; the document renders as without it', (value) => {
        const expected = clientHtml(renderMd({ ...base, ...presetProps, content: FULL_DOCUMENT() }));
        expect(clientHtml(renderMd({ ...base, ...presetProps, content: FULL_DOCUMENT(value) }))).toBe(expected);
      });
    });

    describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
      test.each(UNWRITABLE)('$kind: not written; the document renders as without it', (value) => {
        const expected = serverHtml(renderMd({ ...base, ...presetProps, content: FULL_DOCUMENT() }));
        expect(serverHtml(renderMd({ ...base, ...presetProps, content: FULL_DOCUMENT(value) }))).toBe(expected);
      });
    });
  });

  test.each([
    UNWRITABLE[0],
    UNWRITABLE.find((value) => value.yaml === '[{toString: 1}]')!,
  ])('MdStream, one character at a time, $kind: every step renders with none of the attributes, and it ends equal to <Md>', (value) => {
    const content = FULL_DOCUMENT(value);
    const { container, rerender } = render(<MdStream {...base} content="" />);
    const written: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...base} content={content.slice(0, end)} />));
      for (const element of container.querySelectorAll('[id], [colspan], [rowspan]')) {
        written.push([end, element.outerHTML.slice(0, 80)]);
      }
      expect(container.innerHTML).not.toMatch(/\[object /);
    }
    expect(written).toEqual([]);
    const md = render(<Md {...base} content={content} />).container;
    expect(normalize(container.innerHTML)).toBe(normalize(md.innerHTML));
    expect(normalize(container.innerHTML)).toBe(clientHtml(<Md {...base} content={FULL_DOCUMENT()} />));
  });
});

/** What a control value gives each attribute: the element it is written on, found in the document. */
const written: Record<string, (root: ParentNode, site: Site, text: string) => Element | null | undefined> = {
  id: (root, site, text) => carrier(root, site, `[id="${text}"]`),
  colspan: (root, site, text) => carrier(root, site, `[colspan="${text}"]`),
  rowspan: (root, site, text) => carrier(root, site, `[rowspan="${text}"]`),
  language: (root, _site, text) => root.querySelector(`[role="group"][aria-label="Code, ${text}"] code.language-${text}`),
  content: (root, _site, text) => [...root.querySelectorAll('code')].find((code) => code.textContent === text),
};

/** The element of `site` matching `selector`, when it holds the site's text. */
const carrier = (root: ParentNode, site: Site, selector: string): Element | undefined =>
  [...root.querySelectorAll(selector)].find(
    (element) => element.tagName === site.element.tag && (element.textContent ?? '').includes(site.element.text),
  );

/** Control values, as the Markdown writes them, and the text each is written as. */
const CONTROLS: Record<string, ReadonlyArray<[kind: string, markdoc: string, text: string]>> = {
  id: [['a string', '"intro"', 'intro'], ['a finite number', '12', '12']],
  colspan: [['a string', '"2"', '2'], ['a finite number', '2', '2']],
  rowspan: [['a string', '"2"', '2'], ['a finite number', '2', '2']],
  language: [['a string', '"ts"', 'ts'], ['a finite number', '12', '12']],
  content: [['a string', '"other"', 'other'], ['a finite number', '12', '12']],
};

const CONTROL_CASES = SITES.filter((site) => site.attribute in CONTROLS).flatMap((site) =>
  CONTROLS[site.attribute].map(([kind, markdoc, text]) => [`${siteName(site)}, ${kind}`, site, markdoc, text] as const),
);

/** Sites whose attribute React writes as an attribute of the element: React writes nothing for a boolean. */
const BOOLEAN_CASES = SITES.filter((site) => ['id', 'colspan', 'rowspan'].includes(site.attribute)).flatMap((site) =>
  ['true', 'false'].map((markdoc) => [`${siteName(site)}, ${markdoc}`, site, markdoc] as const),
);

describe('controls: a string and a finite number are written as before', () => {
  failOnConsoleError();

  test.each(CONTROL_CASES)('%s (client and server markup)', (_name, site, markdoc, text) => {
    const content = withFrontmatter([site.markdown(markdoc), 'The end.'].join('\n\n'));
    const { container } = render(<Md {...base} content={content} />);
    expect(written[site.attribute](container, site, text)).toBeTruthy();
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} content={content} />);
    expect(written[site.attribute](host, site, text)).toBeTruthy();
  });

  test.each(CONTROL_CASES)('%s, from a frontmatter variable', (_name, site, markdoc, text) => {
    const value = { kind: '', markdoc: VARIABLE, yaml: markdoc };
    const content = documentOf([site], value);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} content={content} />);
    expect(written[site.attribute](host, site, text)).toBeTruthy();
  });
});

describe('controls: React writes nothing for a boolean, as before, and logs no error for it', () => {
  failOnConsoleError();

  test.each(BOOLEAN_CASES)('%s (client and server markup)', (_name, site, markdoc) => {
    const value = { kind: '', markdoc };
    expect(clientHtml(<Md {...base} content={documentOf([site], value)} />)).toBe(clientHtml(<Md {...base} content={documentOf([site])} />));
    expect(serverHtml(<Md {...base} content={documentOf([site], value)} />)).toBe(serverHtml(<Md {...base} content={documentOf([site])} />));
  });
});

// `class` is the other global attribute. Markdoc's own `class` type reads it before any renderer
// sees it: a string as it is, and any other value as the names of its keys whose values are
// truthy (`{a: 1}` is `a`, `{toString: 1}` is `toString`, a list its indexes), so a renderer
// always gets text or nothing, and the document renders.

describe('class, set by the Markdown: Markdoc reads it as text, and the document renders', () => {
  failOnConsoleError();

  const CLASS_SITES = SITES.filter((site) => site.attribute === 'id').map((site) => ({
    ...site,
    attribute: 'class',
    markdown: (value?: string) => {
      const source = site.markdown(value === undefined ? undefined : '"__marker__"');
      return value === undefined ? source : source.replace('id="__marker__"', `class=${value}`);
    },
  }));

  test.each(UNWRITABLE)('$kind (client and server markup)', (value) => {
    const content = documentOf(CLASS_SITES, value);
    const { container } = render(<Md {...base} content={content} />);
    expect(container.textContent).toContain('The end.');
    expect(container.innerHTML).not.toMatch(/\[object |NaN|Infinity/);
    expect(serverHtml(<Md {...base} content={content} />)).not.toMatch(/\[object |NaN|Infinity/);
  });
});

// `Markdoc.validate` checks each attribute against its schema's `type` and reports a value of
// another type. A schema that turned the value into text there (`String(value)`, a template
// string, `matches`, whose message Markdoc writes with the value in it) made validation throw on
// such a value instead of reporting it, as the partial tag's `file` type did (partials.test.tsx).
// The package's nodes and its `include` tag report it (passes before the change).

describe("Markdoc.validate, with the package's config, on every site holding a value that is not text (passes before the change)", () => {
  const config = { nodes: defaultNodesConfig, tags: defaultTagsConfig } as Config;

  test.each(UNWRITABLE)('$kind: reported, never thrown, as written and after the variables are resolved', (value) => {
    const ast = parseMarkdown(FULL_DOCUMENT(value));
    const variables = { markdoc: { frontmatter: parseYamlFrontmatter(String(ast.attributes.frontmatter)) } };
    let errors: ValidateError[] = [];
    expect(() => {
      errors = Markdoc.validate(ast, { ...config, variables });
    }).not.toThrow();
    if (value.yaml === undefined) expect(errors.length).toBeGreaterThan(0);
    expect(() => {
      errors = Markdoc.validate(ast.resolve({ ...config, variables }), { ...config, variables });
    }).not.toThrow();
    expect(errors.length).toBeGreaterThan(0);
    for (const { error } of errors) expect(error.message).not.toMatch(/\[object |`1,2`|'1,2'/);
  });
});

describe('headingAnchors, given a heading whose id the Markdown set to a value React cannot write', () => {
  failOnConsoleError();

  /** A heading, and a paragraph after it. */
  const anchored = (value?: AttributeValue) => withFrontmatter(`# Heading${annotation('id', value?.markdoc)}\n\nThe end.`, value);

  describe.each([
    ['ids', headingAnchors()],
    ['ids and self-links', headingAnchors({ link: true })],
  ])('%s', (_mode, transform) => {
    test.each(UNWRITABLE)('$kind: the heading gets the id and link it gets without one (client and server markup)', (value) => {
      const expected = clientHtml(<Md {...base} transform={transform} content={anchored()} />);
      expect(expected).toContain('id="heading"');
      expect(clientHtml(<Md {...base} transform={transform} content={anchored(value)} />)).toBe(expected);
      expect(serverHtml(<Md {...base} transform={transform} content={anchored(value)} />)).toBe(
        serverHtml(<Md {...base} transform={transform} content={anchored()} />),
      );
    });
  });

  test('a string id from the Markdown is kept (control)', () => {
    const { container } = render(<Md {...base} transform={headingAnchors({ link: true })} content={`# Heading{% id="intro" %}\n\nThe end.`} />);
    expect(container.querySelector('h1')).toHaveAttribute('id', 'intro');
    expect(container.querySelector('h1 a')).toHaveAttribute('href', '#intro');
  });
});

describe('with tagSyntax: false (a prop or a preset)', () => {
  failOnConsoleError();

  test('an annotation stays text, and the document renders as before', () => {
    const content = documentOf(SITES, UNWRITABLE[0]);
    for (const props of [{ tagSyntax: false }, { presets: [untrustedPreset, { tagSyntax: false }] }] as Partial<MdProps>[]) {
      const html = serverHtml(<Md {...base} {...props} content={content} />);
      expect(html).toContain('Heading{% id={toString: 1} %}');
      const host = document.createElement('div');
      host.innerHTML = html;
      expect(host.querySelectorAll('[id], [colspan], [rowspan]')).toHaveLength(0);
    }
  });
});

// A transform hook (an app's own, or a preset's) can give any attribute any value, and an app's own
// node can declare more. The renderers Markdown cannot annotate (links, images, emphasis, inline code,
// rules, lists, quotes, table rows and sections, the document, the error cards) put their attributes
// on an element the same way, so each of them drops a value React cannot write too: the global `id`,
// and each node's own attributes (`href` and `title` on a link, `src`, `alt` and `title` on an image,
// `content` on inline code and on a code block, `language` on a code block, `colspan` and `rowspan`
// on a cell, `width` on a header cell, `start` on a list). The element renders as it does without
// that attribute.

const HOOK_DOCUMENT = [
  '# Heading',
  '',
  'Text with **strong**, *em*, ~~struck~~, `code`, a [link](/x "Link title") and ![alt](/i.png "Image title").',
  '',
  '> Quote',
  '',
  '- Item',
  '',
  '1. First',
  '',
  '---',
  '',
  '| Head {% width="40%" %} | Other |',
  '|---|:-:|',
  '| Cell {% colspan=1 %} | Cell |',
  '',
  '```js',
  'fence',
  '```',
  '',
  '{% partial file="missing" /%}',
  '',
  'Inline {% partial file="missing" /%} error. The end.',
].join('\n');

/** The attributes each built-in renderer is given by the hook. */
const HOOK_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  MdDocument: ['id'],
  MdHeading: ['id'],
  MdParagraph: ['id'],
  MdStrong: ['id'],
  MdEm: ['id'],
  MdS: ['id'],
  MdCode: ['id', 'content'],
  MdLink: ['id', 'href', 'title'],
  MdImage: ['id', 'src', 'alt', 'title'],
  MdBlockquote: ['id'],
  MdList: ['id', 'start'],
  MdItem: ['id'],
  MdHr: ['id'],
  MdTable: ['id'],
  MdThead: ['id'],
  MdTbody: ['id'],
  MdTr: ['id'],
  MdTh: ['id', 'width'],
  MdTd: ['id', 'colspan', 'rowspan'],
  MdFence: ['id', 'language', 'content'],
  MdError: ['id'],
  MdErrorInline: ['id'],
};

/** Built-in renderers that render no element of their own, or that no default node renders. */
const NOT_HOOKED = ['MdHardbreak', 'MdSoftbreak', 'MdInline', 'MdText'];

/** A hook that gives each renderer's attributes `value`, or (with no value) takes them away. */
const attributeHook = (...value: [unknown?]): MdTransform => (tree) => {
  visit(tree, (tag) => tag.name in HOOK_ATTRIBUTES, (tag) => {
    for (const name of HOOK_ATTRIBUTES[tag.name]) {
      if (value.length > 0) tag.attributes[name] = value[0];
      else delete tag.attributes[name];
    }
  });
  return tree;
};

/** JavaScript values React cannot write as text, or writes as junk. */
const HOOK_VALUES: ReadonlyArray<[string, unknown]> = [
  ['a map whose own toString is a number', { toString: 1 }],
  ['a map whose own toString is null', { toString: null }],
  ['a list holding such a map', [{ toString: 1 }]],
  ['a map', { a: 1 }],
  ['a list', [1, 2]],
  ['NaN', NaN],
  ['Infinity', Infinity],
];

describe("an attribute value React cannot write, given to any renderer by a transform hook", () => {
  failOnConsoleError();

  test('the renderers given attributes and the ones left out are every built-in renderer', () => {
    expect([...Object.keys(HOOK_ATTRIBUTES), ...NOT_HOOKED].sort()).toEqual(Object.keys(defaultComponents).sort());
  });

  test('the document reaches every renderer given attributes', () => {
    const reached = new Set<string>();
    const transform: MdTransform = (tree) => {
      visit(tree, () => true, (tag) => {
        reached.add(tag.name);
      });
      return tree;
    };
    render(<Md content={HOOK_DOCUMENT} transform={transform} />);
    expect(Object.keys(HOOK_ATTRIBUTES).filter((name) => !reached.has(name))).toEqual([]);
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(HOOK_VALUES)('%s: not written; every element renders as without the attribute', (_kind, value) => {
      const expected = clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: attributeHook() }));
      expect(clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: attributeHook(value) }))).toBe(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(HOOK_VALUES)('%s: not written; every element renders as without the attribute', (_kind, value) => {
      const expected = serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: attributeHook() }));
      expect(serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: attributeHook(value) }))).toBe(expected);
    });
  });

  test('a string is written as before (control)', () => {
    const { container } = render(<Md content={HOOK_DOCUMENT} transform={attributeHook('/given')} />);
    expect(container.querySelector('a')).toHaveAttribute('href', '/given');
    expect(container.querySelector('img')).toHaveAttribute('src', '/given');
    expect(container.querySelector('h1')).toHaveAttribute('id', '/given');
  });
});

// A transform hook can give a renderer a `theme` too. Every built-in renderer but the line breaks and
// `MdInline` renders a `@vaneui/ui` component, which takes a `theme` prop in place of the theme of
// its `ThemeProvider` and calls its `getComponentConfig` method. A `theme` that is anything else (a
// string such as `"dark"`, a number, a boolean, `null`, `undefined`, a function) reached the component
// as it was, which threw "theme.getComponentConfig is not a function", so the whole document
// rendered nothing; a map or a list was dropped already, as plain data. Such a `theme` is dropped, and
// the document renders as without it. A component theme (an object with a `getComponentConfig`
// method) is the one value the component can render through, so it is kept.

/** Every built-in renderer, by the name a transform hook gives its tag. */
const BUILT_IN_RENDERERS = Object.keys(defaultComponents);

/** Built-in renderers that render no element of their own: they ignore their props. */
const NO_ELEMENT = ['MdHardbreak', 'MdSoftbreak'];

/**
 * A paragraph of the built-in renderers no default node renders (`MdText`, `MdInline`) and both line
 * breaks, added by the hook after the last paragraph, so the hook reaches every built-in renderer.
 */
const extraParagraph = () =>
  new Markdoc.Tag('MdParagraph', {}, [
    new Markdoc.Tag('MdText', {}, ['Text tag']),
    new Markdoc.Tag('MdSoftbreak', {}, []),
    new Markdoc.Tag('MdInline', {}, ['Inline tag']),
    new Markdoc.Tag('MdHardbreak', {}, []),
    'Last words.',
  ]);

/** A hook that adds `extraParagraph`, then gives the tags of the renderers named the `theme` passed (none when no value is passed). */
const themeHook = (names: readonly string[], ...theme: [unknown?]): MdTransform => (tree) => {
  if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) tree.children.push(extraParagraph());
  visit(tree, (tag) => names.includes(tag.name), (tag) => {
    if (theme.length > 0) tag.attributes.theme = theme[0];
  });
  return tree;
};

/** `theme` values that are no component theme. */
const NOT_A_THEME: ReadonlyArray<[string, unknown]> = [
  ['a string', 'dark'],
  ['an empty string', ''],
  ['a number', 1],
  ['zero', 0],
  ['true', true],
  ['false', false],
  ['null', null],
  ['undefined', undefined],
  ['a function', () => 'dark'],
  ['a map (dropped before the change too, as plain data)', { a: 1 }],
  ['a list (dropped before the change too, as plain data)', ['dark']],
  ['a map whose getComponentConfig is not a function (dropped before the change too)', { getComponentConfig: 'dark' }],
];

describe('a theme a transform hook gives a built-in renderer, that is no component theme', () => {
  failOnConsoleError();

  test('the hook reaches every built-in renderer', () => {
    const reached = new Set<string>();
    const transform: MdTransform = (tree) => {
      const hooked = themeHook([])(tree);
      visit(hooked, () => true, (tag) => {
        reached.add(tag.name);
      });
      return hooked;
    };
    const { container } = render(<Md content={HOOK_DOCUMENT} transform={transform} />);
    expect([...reached].filter((name) => BUILT_IN_RENDERERS.includes(name)).sort()).toEqual([...BUILT_IN_RENDERERS].sort());
    expect(container.textContent).toContain('Text tag Inline tag');
    expect(container.textContent).toContain('Last words.');
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(NOT_A_THEME)('%s, on every built-in renderer: dropped; the document renders as without it', (_kind, value) => {
      const expected = clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: themeHook(BUILT_IN_RENDERERS) }));
      expect(clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: themeHook(BUILT_IN_RENDERERS, value) }))).toBe(expected);
    });
  });

  describe.each([...SERVER_RENDERERS, ['the client <Md>', (props: MdProps) => <ClientMd {...props} />] as [string, (props: MdProps) => React.ReactElement]])(
    'server markup of %s',
    (_name, renderMd) => {
      test.each(NOT_A_THEME)('%s, on every built-in renderer: dropped; the document renders as without it', (_kind, value) => {
        const expected = serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: themeHook(BUILT_IN_RENDERERS) }));
        expect(serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: themeHook(BUILT_IN_RENDERERS, value) }))).toBe(expected);
      });
    },
  );

  // Renderer by renderer, so each one is shown to drop it on its own.
  test.each(BUILT_IN_RENDERERS.filter((name) => !NO_ELEMENT.includes(name)))(
    '%s alone, given the string "dark": dropped; the document renders as without it (client and server markup)',
    (name) => {
      expect(clientHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name], 'dark')} />)).toBe(
        clientHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name])} />),
      );
      expect(serverHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name], 'dark')} />)).toBe(
        serverHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name])} />),
      );
    },
  );

  test.each(NO_ELEMENT)('%s alone, given the string "dark": renders as without it, as before (passes before the change)', (name) => {
    expect(serverHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name], 'dark')} />)).toBe(
      serverHtml(<Md content={HOOK_DOCUMENT} transform={themeHook([name])} />),
    );
  });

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

  test('MdStream, one character at a time, with the string "dark" on every renderer: every step renders as <Md> without it', () => {
    const transform = themeHook(BUILT_IN_RENDERERS, 'dark');
    const plain = themeHook(BUILT_IN_RENDERERS);
    const { container, rerender } = render(<MdStream content="" transform={transform} />);
    const differing: number[] = [];
    for (let end = 1; end <= HOOK_DOCUMENT.length; end += 1) {
      act(() => rerender(<MdStream content={HOOK_DOCUMENT.slice(0, end)} transform={transform} />));
      const reference = render(<Md content={HOOK_DOCUMENT.slice(0, end)} transform={plain} />);
      if (!sameDom(container, reference.container)) differing.push(end);
      reference.unmount();
    }
    expect(differing).toEqual([]);
    expect(container.textContent).toContain('The end.');
    expect(container.textContent).toContain('Last words.');
  });
});

describe('a component theme a transform hook gives a built-in renderer', () => {
  failOnConsoleError();

  /** A component theme: renders through the paragraph's own theme and adds a class. */
  const componentTheme = {
    getComponentConfig: (props: Record<string, unknown>) => {
      const config = defaultTheme.text.getComponentConfig(props);
      return { ...config, finalClasses: `${config.finalClasses} hook-theme` };
    },
  };

  test.each([...CLIENT_RENDERERS])('%s: kept; the element renders through it (the map was dropped before the change)', (_name, renderMd) => {
    const { container, unmount } = render(renderMd({ content: HOOK_DOCUMENT, transform: themeHook(['MdParagraph'], componentTheme) }));
    const paragraph = [...container.querySelectorAll('p')].find((p) => p.textContent?.includes('The end.'));
    expect(paragraph).toHaveClass('hook-theme');
    expect(container.textContent).toContain('Last words.');
    unmount();
  });
});

// A transform hook can give a built-in renderer a `className`, a `class` (Markdoc's renderer passes a
// truthy one on as `className`) and a `tag`. Every renderer's element is a `@vaneui/ui` component,
// which splits its `className` into classes and renders its `tag` as the element: a number or a
// boolean there reached the component as it was, which threw `className.split is not a function`
// or "Element type is invalid", so the whole document rendered nothing. Such a value is dropped, and
// the document renders as without it; so is any other `tag` that names no element (`null`,
// `undefined`, an empty string), which made a renderer that writes its own tag before the hook's
// (`MdParagraph`, `MdStrong`, `MdEm`, `MdS`, `MdText`) lose it. A map or a list was dropped already,
// as plain data. A string `className` or `class` and a string or component `tag` keep working.
// `as` is the new name of the `tag` prop: the next minor of `@vaneui/ui` adds it, and it wins over the `tag` a
// renderer writes. It is checked like `tag`. The installed `@vaneui/ui` writes it as an attribute, so
// there a dropped one leaves nothing on the element.

/** Values of `className` or `class` that are no class names. */
const NOT_CLASS_NAMES: ReadonlyArray<[string, unknown]> = [
  ['a number', 1],
  ['a negative number', -1],
  ['zero', 0],
  ['true', true],
  ['false', false],
  ['NaN (dropped before the change too)', NaN],
  ['Infinity (dropped before the change too)', Infinity],
  ['a map (dropped before the change too)', { a: 1 }],
  ['a map whose own toString is a number (dropped before the change too)', { toString: 1 }],
  ['a list (dropped before the change too)', ['hook-class']],
  ['a list of numbers (dropped before the change too)', [1, 2]],
  ['null', null],
  ['undefined', undefined],
];

/** Values of `tag`, and of `as`, that name no element. */
const NOT_TAGS: ReadonlyArray<[string, unknown]> = [
  ['a number', 1],
  ['zero', 0],
  ['true', true],
  ['false', false],
  ['NaN (dropped before the change too)', NaN],
  ['a map (dropped before the change too)', { a: 1 }],
  ['a list (dropped before the change too)', ['section']],
  ['null', null],
  ['undefined', undefined],
  ['an empty string', ''],
];

/** Every built-in renderer that renders an element of its own. */
const ELEMENT_RENDERERS = BUILT_IN_RENDERERS.filter((name) => !NO_ELEMENT.includes(name));

/** A hook that adds `extraParagraph`, then gives the tags of the renderers named the attribute `attribute` (nothing when no value is passed). */
const givenHook = (names: readonly string[], attribute: string, ...value: [unknown?]): MdTransform => (tree) => {
  if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) tree.children.push(extraParagraph());
  visit(tree, (tag) => names.includes(tag.name), (tag) => {
    if (value.length > 0) tag.attributes[attribute] = value[0];
  });
  return tree;
};

const NOT_GIVEN: ReadonlyArray<[attribute: string, values: ReadonlyArray<[string, unknown]>]> = [
  ['className', NOT_CLASS_NAMES],
  ['class', NOT_CLASS_NAMES],
  ['tag', NOT_TAGS],
  ['as', NOT_TAGS],
];

describe('a className, class, tag or as a transform hook gives a built-in renderer, that names no class or element', () => {
  failOnConsoleError();

  describe.each(NOT_GIVEN)('%s', (attribute, values) => {
    describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
      test.each(values)('%s, on every built-in renderer: dropped; the document renders as without it', (_kind, value) => {
        const expected = clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: givenHook(ELEMENT_RENDERERS, attribute) }));
        expect(clientHtml(renderMd({ content: HOOK_DOCUMENT, transform: givenHook(ELEMENT_RENDERERS, attribute, value) }))).toBe(expected);
      });
    });

    describe.each([...SERVER_RENDERERS, ['the client <Md>', (props: MdProps) => <ClientMd {...props} />] as [string, (props: MdProps) => React.ReactElement]])(
      'server markup of %s',
      (_name, renderMd) => {
        test.each(values)('%s, on every built-in renderer: dropped; the document renders as without it', (_kind, value) => {
          const expected = serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: givenHook(ELEMENT_RENDERERS, attribute) }));
          expect(serverHtml(renderMd({ content: HOOK_DOCUMENT, transform: givenHook(ELEMENT_RENDERERS, attribute, value) }))).toBe(expected);
        });
      },
    );

    // Renderer by renderer, so each one is shown to drop it on its own.
    test.each(ELEMENT_RENDERERS)(`%s alone, given ${attribute} 1 and ${attribute} true: dropped; the document renders as without it (client and server markup)`, (name) => {
      for (const value of [1, true]) {
        expect(clientHtml(<Md content={HOOK_DOCUMENT} transform={givenHook([name], attribute, value)} />)).toBe(
          clientHtml(<Md content={HOOK_DOCUMENT} transform={givenHook([name], attribute)} />),
        );
        expect(serverHtml(<Md content={HOOK_DOCUMENT} transform={givenHook([name], attribute, value)} />)).toBe(
          serverHtml(<Md content={HOOK_DOCUMENT} transform={givenHook([name], attribute)} />),
        );
      }
    });
  });

  /** Whether two rendered documents are the same DOM, ids from `useId` aside, in any attribute order. */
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

  test.each([
    ['className', 1],
    ['class', true],
    ['tag', 1],
    ['as', 1],
  ] as const)('MdStream, one character at a time, with %s %p on every renderer: every step renders as <Md> without it', (attribute, value) => {
    const transform = givenHook(ELEMENT_RENDERERS, attribute, value);
    const plain = givenHook(ELEMENT_RENDERERS, attribute);
    const { container, rerender } = render(<MdStream content="" transform={transform} />);
    const differing: number[] = [];
    for (let end = 1; end <= HOOK_DOCUMENT.length; end += 1) {
      act(() => rerender(<MdStream content={HOOK_DOCUMENT.slice(0, end)} transform={transform} />));
      const reference = render(<Md content={HOOK_DOCUMENT.slice(0, end)} transform={plain} />);
      if (!sameDom(container, reference.container)) differing.push(end);
      reference.unmount();
    }
    expect(differing).toEqual([]);
    expect(container.textContent).toContain('The end.');
    expect(container.textContent).toContain('Last words.');
  });
});

describe('controls: a string className or class and a string or component tag a transform hook gives keep working (passes before the change)', () => {
  failOnConsoleError();

  /** Elements of the hook document each renderer puts its class on. */
  const CLASSED = ['h1', 'p', 'strong', 'em', 's', 'code', 'a', 'img', 'ul', 'ol', 'li', '[role="separator"]', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];

  test.each(['className', 'class'])('a string %s reaches the element of every renderer', (attribute) => {
    for (const renderMd of CLIENT_RENDERERS.map(([, renderMd]) => renderMd)) {
      const { container, unmount } = render(renderMd({ content: HOOK_DOCUMENT, transform: givenHook(ELEMENT_RENDERERS, attribute, 'hook-class') }));
      expect(CLASSED.filter((selector) => !container.querySelector(`${selector}.hook-class`))).toEqual([]);
      expect(container.textContent).toContain('Last words.');
      unmount();
    }
  });

  test('a string tag renders that element', () => {
    const { container } = render(<Md content={HOOK_DOCUMENT} transform={givenHook(['MdParagraph'], 'tag', 'section')} />);
    expect([...container.querySelectorAll('section')].some((section) => section.textContent?.includes('The end.'))).toBe(true);
    expect([...container.querySelectorAll('p')].some((p) => p.textContent?.includes('The end.'))).toBe(false);
  });

  test('a component tag renders through that component', () => {
    const Article = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>((props, ref) => <article ref={ref} data-hook-tag="" {...props} />);
    Article.displayName = 'Article';
    const Plain = (props: React.HTMLAttributes<HTMLElement>) => <aside data-hook-tag="" {...props} />;
    for (const [component, element] of [[Article, 'article'], [Plain, 'aside']] as const) {
      const { container, unmount } = render(<Md content={HOOK_DOCUMENT} transform={givenHook(['MdParagraph'], 'tag', component)} />);
      const paragraph = [...container.querySelectorAll(`${element}[data-hook-tag]`)].find((el) => el.textContent?.includes('The end.'));
      expect(paragraph).toBeTruthy();
      expect(paragraph?.className).toMatch(/\bvane-text\b/);
      unmount();
    }
  });
});

// `writableProps` is what `<Md>` passes a built-in renderer's props through. The installed `@vaneui/ui` writes
// `null` and `undefined` as nothing, so only the props themselves show that an `as` holding one is
// dropped: with a `@vaneui/ui` that knows `as` it would win over the `tag` the renderer writes.

describe('writableProps: `tag` and `as` pass only when they name an element', () => {
  const Component = (props: React.HTMLAttributes<HTMLElement>) => <aside {...props} />;
  const Forwarded = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>((props, ref) => <article ref={ref} {...props} />);
  Forwarded.displayName = 'Forwarded';
  class ClassComponent extends React.Component<React.PropsWithChildren> {
    render() {
      return <aside>{this.props.children}</aside>;
    }
  }

  const NOT_ELEMENTS: ReadonlyArray<[string, unknown]> = [
    ...NOT_TAGS.map(([kind, value]): [string, unknown] => [kind.replace(' (dropped before the change too)', ''), value]),
    ['Infinity', Infinity],
    ['a symbol', Symbol('section')],
    ['a list holding a component', [Component]],
    ['a map shaped like a Markdoc tag', { $$mdtype: 'Tag', name: 'script', attributes: {}, children: [] }],
    ['a map shaped like a React object', { $$typeof: 'react.forward_ref', render: 'x' }],
    ['a Date', new Date(0)],
  ];

  const ELEMENTS: ReadonlyArray<[string, unknown]> = [
    ['an element name', 'section'],
    ['a custom element name', 'my-widget'],
    ['a function component', Component],
    ['a class component', ClassComponent],
    ['a forwardRef component', Forwarded],
    ['a memo component', React.memo(Component)],
  ];

  describe.each(['tag', 'as'])('%s', (name) => {
    test.each(NOT_ELEMENTS)('%s: dropped, and the props given are not changed', (_kind, value) => {
      const props = { [name]: value, id: 'kept' };
      const out = writableProps(props);
      expect(Object.keys(out)).toEqual(['id']);
      expect(out.id).toBe('kept');
      expect(Object.keys(props)).toEqual([name, 'id']);
    });

    test.each(ELEMENTS)('%s: kept (passes before the change)', (_kind, value) => {
      const out = writableProps({ [name]: value, id: 'kept' });
      expect(Object.keys(out).sort()).toEqual(['id', name].sort());
      expect(out[name]).toBe(value);
    });
  });

  test('each is checked on its own when a hook gives both', () => {
    expect(Object.entries(writableProps({ tag: 'section', as: null }))).toEqual([['tag', 'section']]);
    expect(Object.entries(writableProps({ tag: 'section', as: '' }))).toEqual([['tag', 'section']]);
    expect(Object.entries(writableProps({ tag: 1, as: 'section' }))).toEqual([['as', 'section']]);
    expect(Object.entries(writableProps({ tag: 'section', as: 'article' }))).toEqual([['tag', 'section'], ['as', 'article']]);
  });
});

// Markdoc passes on only the attributes a node declares, `id` and `class`, so the Markdown itself can
// give a built-in renderer neither name. With a `@vaneui/ui` that knows `as` that is what keeps
// `# Heading {% as="script" %}` a heading.

describe('an annotation in the Markdown cannot name the element of a node (passes before the change)', () => {
  failOnConsoleError();

  const annotated = (note: string) =>
    [
      `# Heading${note}`,
      `Paragraph with **bold**${note} text${note}`,
      `- Item${note}`,
      `> Quote${note}`,
      `| Head${note} | Other |\n|---|---|\n| Cell${note} | d |`,
      `\`\`\`js ${note}\nfence\n\`\`\``,
      'The end.',
    ].join('\n\n');

  test.each(['tag', 'as'].flatMap((name) => PRESETS.map(([preset, props]) => [name, preset, props] as const)))('%s="script", with %s', (name, _preset, props) => {
    const note = annotation(name, '"script"');
    for (const renderMd of CLIENT_RENDERERS.map(([, renderMd]) => renderMd)) {
      expect(clientHtml(renderMd({ ...props, content: annotated(note) }))).toBe(clientHtml(renderMd({ ...props, content: annotated('') })));
    }
    expect(serverHtml(<Md {...props} content={annotated(note)} />)).toBe(serverHtml(<Md {...props} content={annotated('')} />));
  });
});

// The peer range of `@vaneui/ui` starts at 1.5, which knows `tag` alone: a renderer that named its element with
// `as` would render the default one there, with an `as` attribute on it.

describe('the built-in renderers name their element with `tag`, which every supported @vaneui/ui knows (passes before the change)', () => {
  failOnConsoleError();

  test.each(CLIENT_RENDERERS)('%s: every renderer renders its own element, and none is given an `as`', (_name, renderMd) => {
    const { container } = render(renderMd({ content: `${HOOK_DOCUMENT}\n\n## Two\n\n### Three`, transform: givenHook([], 'as') }));
    expect([...container.querySelectorAll('[as]')].map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
    const text = (selector: string) => [...container.querySelectorAll(selector)].map((el) => el.textContent);
    for (const selector of ['h1', 'h2', 'h3', 'em', 'strong', 's']) expect([selector, text(selector).length > 0]).toEqual([selector, true]);
    expect(text('p').some((words) => words?.includes('The end.'))).toBe(true);
    expect(text('span')).toContain('Text tag');
    expect(text('span').some((words) => words?.startsWith('Error:'))).toBe(true);
  });
});
