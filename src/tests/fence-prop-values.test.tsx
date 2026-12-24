import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { parse } from 'yaml';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { defaultRegistry } from '../registry';
import { chartFenceProps, chartsRegistry } from '../charts';
import { parseYamlFrontmatter } from '../yaml';
import { untrustedPreset } from '../preset';
import { strictSanitizePolicy } from '../sanitize';
import { renderSpec, sanitizeSpecProps, type ComponentRegistry } from '../spec';
import type { MdProps } from '../types';
import { asRegistry } from './asRegistry';
import {
  AS_PROP_PAYLOADS,
  CHILD_PROP_PAYLOADS,
  fence,
  NODELESS_VALUES,
  NOT_AN_ELEMENT_VALUES,
  TEXTLESS_PROP_PAYLOADS,
  TEXTLESS_VALUES,
  THEME_VALUES,
  type TextlessPropPayload,
} from './fencePayloads';

// A `vaneui` fence's props come from YAML, and at the floor (no sanitize policy) every prop the
// floor does not drop reaches the component, because an app's own registry components take props
// this package cannot know. A default registry component puts most of them on its element, and
// React writes an attribute's value as `'' + value`. A map whose own `toString` is not a function
// (`title: {toString: 1}`), or a list holding one, cannot be turned into text: React threw "Cannot
// convert object to primitive value" on the server and in a client render, so the whole document
// rendered nothing. The same value as a fence's `id` made the key `renderSpec` builds from it
// throw, and the fence rendered as a `vaneui spec parse error` card with its YAML, at the untrusted
// level too (which drops such values from the props already). Such a prop is dropped: the
// component renders as it does without it, and so does the rest of the document. A map or a list
// that can be turned into text still reaches an app's own component as it is given.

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

const LEVELS: Array<[string, Partial<MdProps>]> = [
  ['the floor (no policy)', {}],
  ['the untrusted level (untrustedPreset)', { presets: [untrustedPreset] }],
];

const base: Partial<MdProps> = { parseFrontmatter: parseYamlFrontmatter, components: defaultRegistry };

/** A paragraph, the fence, and a paragraph after it. */
const documentWith = (yaml: string): string => `Before.\n\n${fence(yaml)}\n\nAfter the fence.`;

/** Ids from `useId` differ between two roots. */
const normalize = (html: string): string => html.replace(/«r[0-9a-z]+»/g, '«id»').replace(/_r_[0-9a-z]+_/g, '_id_');

/** The visible signs of an error: the fence's parse error, a chart that misses its data, any error card. */
const ERROR_TEXT = /vaneui spec parse error|needs `|Error:/;

/** The client render's markup: the paragraph after the fence is there, and no error card. */
const clientHtml = (element: React.ReactElement): string => {
  const { container, unmount } = render(element);
  expect(container.textContent).toContain('After the fence.');
  expect(container.textContent).not.toMatch(ERROR_TEXT);
  const html = normalize(container.innerHTML);
  unmount();
  return html;
};

/** Server markup: it renders, the paragraph after the fence is there, and no error card. */
const serverHtml = (element: React.ReactElement): string => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(html).toContain('After the fence.');
  expect(html).not.toMatch(ERROR_TEXT);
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

const CASES = TEXTLESS_PROP_PAYLOADS.flatMap((payload) =>
  TEXTLESS_VALUES.map(([kind, value]) => [payload.name, kind, payload, value] as const),
);

describe.each(LEVELS)('a vaneui fence prop whose value cannot be turned into text, at %s', (_level, levelProps) => {
  failOnConsoleError();

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(CASES)('%s, holding %s: dropped; the component and the document render as without it', (_name, _kind, payload, value) => {
      const expected = clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) }));
      expect(clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }))).toBe(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(CASES)('%s, holding %s: dropped; the component and the document render as without it', (_name, _kind, payload, value) => {
      const expected = serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) }));
      expect(serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }))).toBe(expected);
    });
  });
});

// A fence `id` is the React key of its element too (`renderSpec`), and a `ComponentSpec` id is a
// string or a number. A map or a list there was made text for the key (`[object Object]`, `1,2`), so
// two siblings with map ids had the same key, which React reports as an error, and at the floor the
// text was written as the element's id.

describe.each(LEVELS)('a vaneui fence id that is not a string or a number, at %s', (_level, levelProps) => {
  failOnConsoleError();

  const ID_PAYLOADS = TEXTLESS_PROP_PAYLOADS.filter((payload) => payload.name.startsWith('id '));
  const ID_CASES = ID_PAYLOADS.flatMap((payload) =>
    [['a map', '{a: 1}'], ['a list', '[1, 2]']].map(([kind, value]) => [payload.name, kind, payload, value] as const),
  );

  test.each(ID_CASES)('%s, holding %s: neither the key nor written; renders as without it (client and server markup)', (_name, _kind, payload, value) => {
    expect(clientHtml(<Md {...base} {...levelProps} content={documentWith(payload.yaml(value))} />)).toBe(
      clientHtml(<Md {...base} {...levelProps} content={documentWith(payload.without)} />),
    );
    expect(serverHtml(<Md {...base} {...levelProps} content={documentWith(payload.yaml(value))} />)).toBe(
      serverHtml(<Md {...base} {...levelProps} content={documentWith(payload.without)} />),
    );
  });

  test('two siblings whose ids are maps render both, without a duplicate key', () => {
    const yaml = 'Col:\n  - Text:\n      id: {a: 1}\n      text: one\n  - Text:\n      id: {b: 2}\n      text: two';
    const { container } = render(<Md {...base} {...levelProps} content={documentWith(yaml)} />);
    // The document is a Col too, and its paragraphs are Texts: read the fence's own Col, inside it.
    const fenceCols = container.querySelectorAll('.vaneui-md .vane-col');
    expect(fenceCols).toHaveLength(1);
    expect([...fenceCols[0].querySelectorAll('.vane-text')].map((element) => element.textContent)).toEqual(['one', 'two']);
    expect(container.textContent).toContain('After the fence.');
  });
});

describe('a chart in a vaneui fence whose aria-label or title cannot be turned into text', () => {
  failOnConsoleError();

  const components: ComponentRegistry = { ...defaultRegistry, ...chartsRegistry };
  const chart = (extra: string) =>
    ['BarChart:', '  x: month', ...(extra ? [extra] : []), '  data:', '    - { month: Jan, web: 120 }', '    - { month: Feb, web: 140 }'].join('\n');
  const CHART_LEVELS: Array<[string, Partial<MdProps>]> = [
    ['the floor (no policy)', {}],
    ['the strict policy with chartFenceProps', { sanitize: { ...strictSanitizePolicy, allowedProps: [...chartFenceProps] } }],
  ];

  describe.each(CHART_LEVELS)('at %s', (_level, levelProps) => {
    const CHART_CASES = ['aria-label', 'title'].flatMap((prop) =>
      TEXTLESS_VALUES.map(([kind, value]) => [prop, kind, `  ${prop}: ${value}`] as const),
    );

    test.each(CHART_CASES)('%s holding %s: dropped; the chart renders as without it (client and server markup)', (_prop, _kind, line) => {
      const props = { ...base, components, ...levelProps };
      expect(clientHtml(<Md {...props} content={documentWith(chart(line))} />)).toBe(clientHtml(<Md {...props} content={documentWith(chart(''))} />));
      expect(serverHtml(<Md {...props} content={documentWith(chart(line))} />)).toBe(serverHtml(<Md {...props} content={documentWith(chart(''))} />));
    });
  });
});

describe('text and children that are not text already render nothing, and the document renders (passes before the change)', () => {
  failOnConsoleError();

  const VALUES = [...TEXTLESS_VALUES, ['a map', '{a: 1}'] as [string, string]];
  const SHAPES: ReadonlyArray<[string, (value: string) => string]> = [
    ['text', (v) => `Text:\n  text: ${v}`],
    ['children', (v) => `Text:\n  children: ${v}`],
    ['a list of children', (v) => `Text:\n  children:\n    - ${v}`],
  ];

  describe.each(LEVELS)('at %s', (_level, levelProps) => {
    test.each(SHAPES.flatMap(([shape, yaml]) => VALUES.map(([kind, value]) => [shape, kind, yaml(value)] as const)))(
      '%s holding %s (client and server markup)',
      (_shape, _kind, yaml) => {
        expect(clientHtml(<Md {...base} {...levelProps} content={documentWith(yaml)} />)).toBe(
          clientHtml(<Md {...base} {...levelProps} content={documentWith('Text:')} />),
        );
        expect(serverHtml(<Md {...base} {...levelProps} content={documentWith(yaml)} />)).toBe(
          serverHtml(<Md {...base} {...levelProps} content={documentWith('Text:')} />),
        );
      },
    );
  });
});

describe('controls at the floor: what can be text, and the props of an app component, are kept', () => {
  failOnConsoleError();

  test("an app's own registry component still gets a plain map and a list as given, next to a prop that cannot be text", () => {
    const seen: Record<string, unknown>[] = [];
    const Widget = (props: Record<string, unknown>) => {
      seen.push(props);
      return <div data-testid="widget" />;
    };
    const yaml = ['Widget:', '  config: {a: 1}', '  items: [1, 2]', '  options:', '    dense: true', '  label: {toString: 1}', '  children: Body'].join('\n');
    for (const html of [
      clientHtml(<Md {...base} components={{ ...defaultRegistry, Widget }} content={documentWith(yaml)} />),
      serverHtml(<Md {...base} components={{ ...defaultRegistry, Widget }} content={documentWith(yaml)} />),
    ]) {
      expect(html).toContain('data-testid="widget"');
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const props of seen) {
      expect(props).toMatchObject({ config: { a: 1 }, items: [1, 2], options: { dense: true }, children: 'Body' });
    }
  });

  test('a chart with ordinary data renders its rows as before (client and server markup)', () => {
    const yaml = [
      'BarChart:',
      '  x: month',
      '  format: { style: currency, currency: USD, notation: compact }',
      '  data:',
      '    - { month: Jan, web: 120, mobile: 80 }',
      '    - { month: Feb, web: 140, mobile: 95 }',
    ].join('\n');
    const props = { ...base, components: { ...defaultRegistry, ...chartsRegistry } };
    const rows = (root: ParentNode) =>
      [...root.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()));
    const { container } = render(<Md {...props} content={documentWith(yaml)} />);
    expect(container.querySelectorAll('.vane-chart-bar').length).toBeGreaterThan(0);
    expect(rows(container)).toEqual([['Jan', '$120', '$80'], ['Feb', '$140', '$95']]);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...props} content={documentWith(yaml)} />);
    expect(rows(host)).toEqual([['Jan', '$120', '$80'], ['Feb', '$140', '$95']]);
  });

  test('strings and numbers are written as before (client and server markup)', () => {
    const yaml = [
      'Col:',
      '  - Text:',
      '      title: A title',
      '      aria-label: Intro',
      '      data-x: 12',
      '      id: intro',
      '      text: hi',
      '  - Img:',
      '      src: /i.png',
      '      alt: A picture',
      '      width: 40',
      '  - Link:',
      '      href: /docs',
      '      title: The docs',
      '      lang: en',
      '      text: Docs',
    ].join('\n');
    const check = (root: ParentNode) => {
      const text = root.querySelector('#intro') as HTMLElement;
      expect(text).toHaveAttribute('title', 'A title');
      expect(text).toHaveAttribute('aria-label', 'Intro');
      expect(text).toHaveAttribute('data-x', '12');
      expect(root.querySelector('img')).toHaveAttribute('alt', 'A picture');
      expect(root.querySelector('img')).toHaveAttribute('width', '40');
      expect(root.querySelector('a')).toHaveAttribute('title', 'The docs');
      expect(root.querySelector('a')).toHaveAttribute('lang', 'en');
    };
    check(render(<Md {...base} content={documentWith(yaml)} />).container);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} content={documentWith(yaml)} />);
    check(host);
  });
});

describe('sanitizeSpecProps and renderSpec at the floor', () => {
  failOnConsoleError();

  test('sanitizeSpecProps drops a prop that cannot be turned into text, keeps a map and a list that can, and leaves its input as it was', () => {
    const props = {
      title: { toString: 1 },
      'aria-label': [{ toString: 1 }],
      'data-x': { toString: null },
      alt: { toString: 1 },
      config: { a: 1 },
      items: [1, 2],
      label: 'Text',
    };
    const copy = JSON.parse(JSON.stringify(props));
    expect(sanitizeSpecProps(props)).toEqual({ config: { a: 1 }, items: [1, 2], label: 'Text' });
    expect(props).toEqual(copy);
  });

  test.each([
    ['the floor', undefined],
    ['the strict policy', strictSanitizePolicy],
  ])('renderSpec, at %s, with an id that cannot be turned into text: renders the component without it, keyed by position', (_level, sanitize) => {
    let element: React.ReactElement | undefined;
    expect(() => {
      element = renderSpec({ component: 'Text', id: { toString: 1 }, title: { toString: 1 }, text: 'hi' }, defaultRegistry, {
        key: 3,
        sanitize,
      }) as React.ReactElement;
    }).not.toThrow();
    expect(element?.key).toBe('3');
    const html = renderToStaticMarkup(<>{element}</>);
    expect(html).toBe(renderToStaticMarkup(<>{renderSpec({ component: 'Text', text: 'hi' }, defaultRegistry, { key: 3, sanitize })}</>));
  });
});

// While a model writes the fence, MdStream renders each step's YAML as it stands (the tag it keeps
// for an open fence parses to a map). A value that cannot be text arrives in the middle of the
// fence and stays to its end, so each step after it rendered nothing (or the parse error card for
// an `id`).

/** A parser that returns the YAML value as it is (see stream-fence.test.tsx). */
const rawParser = (raw: string) => parse(raw) as Record<string, unknown>;

/**
 * Whether two rendered documents are the same DOM, as `sameDom` in stream-fence.test.tsx reads
 * them: the same elements, text and attribute values, ids from `useId` aside, in any attribute
 * order. A prop that arrives in the middle of a stream is written after the attributes its
 * element was created with, so the markup of a streamed element can list them in another order.
 */
const sameDom = (received: HTMLElement, expected: HTMLElement): void => {
  const normalized = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) element.setAttribute(attribute.name, normalize(attribute.value));
    }
    return copy;
  };
  const [a, b] = [normalized(received), normalized(expected)];
  if (!a.isEqualNode(b)) expect(a.innerHTML).toBe(b.innerHTML);
};

/** A client render of `<Md>`, checked like `clientHtml` (the paragraph after the fence, no error card), still mounted. */
const clientDom = (element: React.ReactElement): HTMLElement => {
  const { container } = render(element);
  expect(container.textContent).toContain('After the fence.');
  expect(container.textContent).not.toMatch(ERROR_TEXT);
  return container;
};

/** Every payload's fence, each holding `value`, with a paragraph between them. */
const streamedDocument = (value?: string): string =>
  [
    'Before.',
    ...TEXTLESS_PROP_PAYLOADS.flatMap((payload: TextlessPropPayload) => [fence(value === undefined ? payload.without : payload.yaml(value)), `After ${payload.name}.`]),
    'After the fence.',
  ].join('\n\n');

describe('MdStream, a vaneui fence streamed one character at a time, with props that cannot be text', () => {
  failOnConsoleError();

  test.each([
    ['parseYamlFrontmatter', TEXTLESS_VALUES[0][0], parseYamlFrontmatter, TEXTLESS_VALUES[0][1]],
    ['a parser that returns the YAML value as it is', TEXTLESS_VALUES[0][0], rawParser, TEXTLESS_VALUES[0][1]],
    ['a parser that returns the YAML value as it is', TEXTLESS_VALUES[2][0], rawParser, TEXTLESS_VALUES[2][1]],
  ] as const)('with %s, holding %s: no step shows an error, and it ends equal to <Md> and to the fences without those props', (_parser, _kind, parseFrontmatter, value) => {
    const props = { ...base, parseFrontmatter };
    const content = streamedDocument(value);
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const errors: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      if (ERROR_TEXT.test(container.textContent ?? '')) errors.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
    }
    expect(errors).toEqual([]);
    sameDom(container, clientDom(<Md {...props} content={content} />));
    sameDom(container, clientDom(<Md {...props} content={streamedDocument()} />));
  });
});

// A prop a component renders as content, not only as an attribute: `ListItem` draws its `icon` in
// front of the item's text, and `Blockquote` writes its `cite` under the quote. At the floor a map
// passes (it can be text), and React threw "Objects are not valid as a React child" on it, so the
// whole document rendered nothing; a list holding a map, at any depth, too. The untrusted level
// drops both props already (they are no known props). Such a value is dropped: the item keeps its
// text and its list marker, the quote its text, and the rest of the document renders.

const CHILD_CASES = CHILD_PROP_PAYLOADS.flatMap((payload) =>
  NODELESS_VALUES.map(([kind, value]) => [payload.name, kind, payload, value] as const),
);

/** The text each payload's component keeps once the prop is dropped. */
const keptText = (payload: TextlessPropPayload): string[] => (payload.name.startsWith('cite') ? ['quote'] : ['item', 'first', 'second'].filter((text) => payload.without.includes(text)));

describe.each(LEVELS)('a vaneui fence prop a component renders as content, holding a value that is no React node, at %s', (_level, levelProps) => {
  failOnConsoleError();

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(CHILD_CASES)('%s, holding %s: dropped; the component keeps its text and the document renders as without it', (_name, _kind, payload, value) => {
      const expected = clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) }));
      const received = clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }));
      for (const text of keptText(payload)) expect(received).toContain(text);
      expect(received).toBe(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(CHILD_CASES)('%s, holding %s: dropped; the component keeps its text and the document renders as without it', (_name, _kind, payload, value) => {
      const expected = serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) }));
      expect(serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }))).toBe(expected);
    });
  });
});

describe('controls at the floor: an icon and a cite that are text render as before (passes before the change)', () => {
  failOnConsoleError();

  test('a text icon is drawn in front of the item text, in place of the list marker (client and server markup)', () => {
    const yaml = 'List:\n  - ListItem:\n      icon: "→"\n      text: item\n  - ListItem:\n      icon: 3\n      text: other';
    const check = (root: ParentNode) => {
      const items = [...root.querySelectorAll('li')];
      expect(items.map((item) => item.textContent)).toEqual(['→item', '3other']);
      expect(items.map((item) => item.getAttribute('data-has-icon'))).toEqual(['true', 'true']);
    };
    check(render(<Md {...base} content={documentWith(yaml)} />).container);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} content={documentWith(yaml)} />);
    check(host);
  });

  test('a text cite is written under the quote and as its cite attribute (client and server markup)', () => {
    const yaml = 'Blockquote:\n  cite: Ada Lovelace\n  text: quote';
    const check = (root: ParentNode) => {
      const quote = root.querySelector('blockquote') as HTMLElement;
      expect(quote).toHaveAttribute('cite', 'Ada Lovelace');
      expect(quote.textContent).toBe('quoteAda Lovelace');
    };
    check(render(<Md {...base} content={documentWith(yaml)} />).container);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} content={documentWith(yaml)} />);
    check(host);
  });
});

describe('sanitizeSpecProps and renderSpec at the floor, with a ListItem icon that is no React node', () => {
  failOnConsoleError();

  test.each(NODELESS_VALUES.map(([kind, yaml]) => [kind, parse(yaml)] as const))('renderSpec, icon holding %s: renders the item without it', (_kind, icon) => {
    const spec = { component: 'List', children: [{ component: 'ListItem', icon, text: 'item' }] };
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(<>{renderSpec(spec, defaultRegistry)}</>);
    }).not.toThrow();
    expect(html).toBe(renderToStaticMarkup(<>{renderSpec({ component: 'List', children: [{ component: 'ListItem', text: 'item' }] }, defaultRegistry)}</>));
  });
});

// Every `@vaneui/ui` component spreads its props over the theme it renders with. A fence prop named
// `theme` replaced that theme, and the component called a method on it: any value YAML can hold
// (`theme: dark`, `theme: 1`, `theme: null`, a map, a list) threw `theme.getComponentConfig is not a
// function`, on each of the 36 components of `defaultRegistry`, and the whole document rendered
// nothing. On those components such a prop is dropped. An app's own registry component, which may
// take a `theme` prop of its own, still gets it as given.

describe.each(LEVELS)('a vaneui fence prop named theme on a component of defaultRegistry, at %s', (_level, levelProps) => {
  failOnConsoleError();

  const THEME_CASES = Object.keys(defaultRegistry).flatMap((component) =>
    THEME_VALUES.map(([kind, value]) => [component, kind, value] as const),
  );

  test.each(THEME_CASES)('%s, holding %s: dropped; renders as without it (client and server markup)', (component, _kind, value) => {
    const props = { ...base, ...levelProps };
    const yaml = `${component}:\n  theme: ${value}\n  text: hi`;
    const without = `${component}:\n  text: hi`;
    expect(clientHtml(<Md {...props} content={documentWith(yaml)} />)).toBe(clientHtml(<Md {...props} content={documentWith(without)} />));
    expect(serverHtml(<Md {...props} content={documentWith(yaml)} />)).toBe(serverHtml(<Md {...props} content={documentWith(without)} />));
  });

  const NESTED = {
    yaml: (value: string) => `Card:\n  - Title: Plans\n  - Text:\n      theme: ${value}\n      text: hi\n  - Text: next`,
    without: 'Card:\n  - Title: Plans\n  - Text:\n      text: hi\n  - Text: next',
  };

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(THEME_VALUES)('on a Text in a Card, next to a sibling, holding %s: dropped; renders as without it', (_kind, value) => {
      expect(clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(NESTED.yaml(value)) }))).toBe(
        clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(NESTED.without) })),
      );
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(THEME_VALUES)('on a Text in a Card, next to a sibling, holding %s: dropped; renders as without it', (_kind, value) => {
      expect(serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(NESTED.yaml(value)) }))).toBe(
        serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(NESTED.without) })),
      );
    });
  });

  test('in the verbose form: dropped; renders as without it', () => {
    const props = { ...base, ...levelProps };
    expect(serverHtml(<Md {...props} content={documentWith('component: Badge\ntheme: dark\ntext: Live')} />)).toBe(
      serverHtml(<Md {...props} content={documentWith('component: Badge\ntext: Live')} />),
    );
  });
});

describe('controls at the floor: a theme prop of an app component, and look-alike names (passes before the change)', () => {
  failOnConsoleError();

  test("an app's own registry component still gets its theme prop as given", () => {
    const seen: Record<string, unknown>[] = [];
    const Embed = (props: Record<string, unknown>) => {
      seen.push(props);
      return <div data-testid="embed" />;
    };
    const yaml = 'Embed:\n  theme: dark\n  children: Body';
    for (const html of [
      clientHtml(<Md {...base} components={{ ...defaultRegistry, Embed }} content={documentWith(yaml)} />),
      serverHtml(<Md {...base} components={{ ...defaultRegistry, Embed }} content={documentWith(yaml)} />),
    ]) {
      expect(html).toContain('data-testid="embed"');
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const props of seen) expect(props).toMatchObject({ theme: 'dark', children: 'Body' });
  });

  test('a data-theme attribute on a component is written as before (client and server markup)', () => {
    const yaml = 'Card:\n  data-theme: dark\n  children:\n    - Text: hi';
    expect(clientHtml(<Md {...base} content={documentWith(yaml)} />)).toContain('data-theme="dark"');
    expect(serverHtml(<Md {...base} content={documentWith(yaml)} />)).toContain('data-theme="dark"');
  });
});

/** Every child-prop payload's fence, each holding `value`, then a Card whose Text has a `theme` prop. */
const childStreamDocument = (value?: string): string =>
  [
    'Before.',
    ...CHILD_PROP_PAYLOADS.flatMap((payload) => [fence(value === undefined ? payload.without : payload.yaml(value)), `After ${payload.name}.`]),
    fence(value === undefined ? 'Card:\n  - Text:\n      text: hi' : 'Card:\n  - Text:\n      theme: dark\n      text: hi'),
    'After the fence.',
  ].join('\n\n');

describe('MdStream, a vaneui fence streamed one character at a time, with an icon, a cite or a theme that is no React node', () => {
  failOnConsoleError();

  test.each([
    ['parseYamlFrontmatter', NODELESS_VALUES[0][0], parseYamlFrontmatter, NODELESS_VALUES[0][1]],
    ['a parser that returns the YAML value as it is', NODELESS_VALUES[0][0], rawParser, NODELESS_VALUES[0][1]],
    ['a parser that returns the YAML value as it is', NODELESS_VALUES[2][0], rawParser, NODELESS_VALUES[2][1]],
  ] as const)('with %s, holding %s: no step throws or shows an error, and it ends equal to <Md> and to the fences without those props', (_parser, _kind, parseFrontmatter, value) => {
    const props = { ...base, parseFrontmatter };
    const content = childStreamDocument(value);
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const errors: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      if (ERROR_TEXT.test(container.textContent ?? '')) errors.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
    }
    expect(errors).toEqual([]);
    sameDom(container, clientDom(<Md {...props} content={content} />));
    sameDom(container, clientDom(<Md {...props} content={childStreamDocument()} />));
  });
});

// `as` is the new name of the `tag` prop in the next minor of `@vaneui/ui`. A `tag` that names no element, or
// none a fence may use, is dropped at every level, whatever its type; an `as` was passed on at the
// floor. A component that renders its `as` (`asRegistry`) threw "Element type is invalid" on a
// number, a boolean, a map or a list, and the browser refused a name with a space in it, so the whole
// document rendered nothing. It is dropped like the same `tag`: the component renders the element it
// renders without it, or the one its own `tag` names. The installed `@vaneui/ui` does not know `as` and
// writes it as an attribute: there it leaves nothing on the element.

const AS_CASES = AS_PROP_PAYLOADS.flatMap((payload) =>
  NOT_AN_ELEMENT_VALUES.map(([kind, value]) => [payload.name, kind, payload, value] as const),
);

describe.each(LEVELS)('a vaneui fence `as` that names no element, at %s', (_level, levelProps) => {
  failOnConsoleError();

  describe('on components that render their `as`', () => {
    const props = { ...base, ...levelProps, components: asRegistry };

    describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
      test.each(AS_CASES)('%s, holding %s: dropped; the component and the document render as without it', (_name, _kind, payload, value) => {
        const expected = clientHtml(renderMd({ ...props, content: documentWith(payload.without) }));
        expect(clientHtml(renderMd({ ...props, content: documentWith(payload.yaml(value)) }))).toBe(expected);
      });
    });

    describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
      test.each(AS_CASES)('%s, holding %s: dropped; the component and the document render as without it', (_name, _kind, payload, value) => {
        const expected = serverHtml(renderMd({ ...props, content: documentWith(payload.without) }));
        expect(serverHtml(renderMd({ ...props, content: documentWith(payload.yaml(value)) }))).toBe(expected);
      });
    });
  });

  describe('on the installed components, which do not know `as`', () => {
    test.each(AS_CASES)('%s, holding %s: dropped; renders as without it (client and server markup)', (_name, _kind, payload, value) => {
      const props = { ...base, ...levelProps };
      expect(clientHtml(<Md {...props} content={documentWith(payload.yaml(value))} />)).toBe(clientHtml(<Md {...props} content={documentWith(payload.without)} />));
      expect(serverHtml(<Md {...props} content={documentWith(payload.yaml(value))} />)).toBe(serverHtml(<Md {...props} content={documentWith(payload.without)} />));
    });
  });
});

/** Every `as` payload's fence, each holding `value`, with a paragraph between them. */
const asStreamDocument = (value?: string): string =>
  [
    'Before.',
    ...AS_PROP_PAYLOADS.flatMap((payload) => [fence(value === undefined ? payload.without : payload.yaml(value)), `After ${payload.name}.`]),
    'After the fence.',
  ].join('\n\n');

describe('MdStream, a vaneui fence streamed one character at a time, with an `as` that names no element', () => {
  failOnConsoleError();

  test.each([
    ['script', 'script'],
    ['a name with a space before it', '" section"'],
    ['a number', '12'],
    ['a map', '{a: 1}'],
    ['a list', '[script]'],
    ['a map shaped like a Markdoc tag', '{$$mdtype: Tag, name: script, children: ["alert(1)"]}'],
  ])('%s: no step throws or shows an error, and it ends equal to <Md> and to the fences without it', (_kind, value) => {
    const props = { ...base, components: asRegistry };
    const content = asStreamDocument(value);
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const errors: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      if (ERROR_TEXT.test(container.textContent ?? '')) errors.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
    }
    expect(errors).toEqual([]);
    sameDom(container, clientDom(<Md {...props} content={content} />));
    sameDom(container, clientDom(<Md {...props} content={asStreamDocument()} />));
  });
});
