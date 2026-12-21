import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import Markdoc, { type Config } from '@markdoc/markdoc';
import { defaultComponents, defaultNodesConfig } from '../config/default-config';
import { visit, type MdTransform } from '../transform';
import type { MdProps } from '../types';
import { untrustedPreset } from '../preset';
import {
  browserStyleDeclarations,
  declarationsOf,
  DECLARATIONS_OF_REACT_VALUE_TYPES,
  indexedStyleKeys,
  indexedStyles,
  KEPT_DECLARATIONS,
  MAPS_WITH_KEYS_REACT_CANNOT_SET,
  markdocStyleWith,
  STYLE_OF_REACT_VALUE_TYPES,
  STYLE_VALUES_REACT_CANNOT_WRITE,
  STYLES_NOT_A_MAP,
  unsettableStyleNames,
  unwrittenStyleDeclarations,
  withStyleValue,
} from './styleProps';

// The family of the inline code and code block cases (direction.test.tsx and
// highlightBackground.test.tsx): every renderer puts the `style` a `transform` hook (or an app's own
// node) gives it on its element. A map of CSS properties is kept, next to a style the renderer sets
// itself (the column width of a table header cell). Anything else is dropped and the document
// renders (see styleProps.ts): a string or a number made React throw, and a list wrote
// `0:color: red` into the server markup and threw in a browser's client render, so the whole
// document rendered nothing.

const DOCUMENT = [
  '# Heading',
  '',
  'Text with **strong**, *em*, ~~struck~~, `code`, a [link](/x) and ![alt](/i.png).',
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
  '| Cell | Cell |',
  '',
  '```js',
  'fence',
  '```',
  '',
  '{% partial file="missing" /%}',
  '',
  'Inline {% partial file="missing" /%} error.',
].join('\n');

/** The renderers the document above reaches: every built-in renderer that puts its props on an element. */
const PROBED = [
  'MdDocument', 'MdHeading', 'MdParagraph', 'MdStrong', 'MdEm', 'MdS', 'MdCode', 'MdLink', 'MdImage',
  'MdBlockquote', 'MdList', 'MdItem', 'MdHr', 'MdTable', 'MdThead', 'MdTbody', 'MdTr', 'MdTh', 'MdTd',
  'MdFence', 'MdError', 'MdErrorInline',
];

/**
 * Built-in renderers left out: they render no element of their own, or no default node renders them.
 * Each is rendered on its own, outside `<Md>`, below (`ON_ITS_OWN`).
 */
const NOT_PROBED = ['MdHardbreak', 'MdSoftbreak', 'MdInline', 'MdText'];

/** Marks the element of each probed renderer (`data-probe`), and gives it `style` when one is passed. */
const probe = (...style: [unknown?]): MdTransform => (tree) => {
  visit(tree, (tag) => PROBED.includes(tag.name), (tag) => {
    tag.attributes['data-probe'] = tag.name;
    if (style.length > 0) tag.attributes.style = style[0];
  });
  return tree;
};

interface Probed {
  renderer: string | undefined;
  declarations: Record<string, string>;
}

/** Each probed element in document order, with its inline declarations. */
const probed = (root: ParentNode): Probed[] =>
  [...root.querySelectorAll<HTMLElement>('[data-probe]')].map((element) => {
    expect(indexedStyleKeys(element)).toEqual([]);
    return { renderer: element.getAttribute('data-probe') ?? undefined, declarations: declarationsOf(element) };
  });

/** What each renderer sets on its element when no style is given (inline code's isolation, a header cell's width). */
const baseline = (): Probed[] => {
  const { container, unmount } = render(<Md content={DOCUMENT} transform={probe()} />);
  const elements = probed(container);
  unmount();
  return elements;
};

/** Server markup, read back the way a browser reads it. */
const serverRender = (element: React.ReactElement): HTMLElement => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(indexedStyles(html)).toEqual([]);
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
};

/** The whole document is there: its first and last words, and an element for every probed renderer. */
const expectRendered = (root: HTMLElement): Probed[] => {
  expect(root.textContent).toContain('Heading');
  expect(root.textContent).toContain('fence');
  expect(root.textContent).toContain('error.');
  const elements = probed(root);
  expect([...new Set(elements.map((element) => element.renderer))].sort()).toEqual([...PROBED].sort());
  return elements;
};

const MAP = { color: 'red' };
const withMap = (elements: Probed[]): Probed[] =>
  elements.map((element) => ({ ...element, declarations: { ...element.declarations, color: 'red' } }));

const CLIENT_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const SERVER_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

test('the probed renderers and the ones left out are every built-in renderer', () => {
  expect([...PROBED, ...NOT_PROBED].sort()).toEqual(Object.keys(defaultComponents).sort());
});

test('without a style, a table header cell has the column width the Markdown gives it', () => {
  const th = baseline().find((element) => element.renderer === 'MdTh');
  expect(th?.declarations).toEqual({ width: '40%' });
});

describe('a style a transform hook gives any renderer', () => {
  browserStyleDeclarations();

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(STYLES_NOT_A_MAP)('%s: dropped; each element keeps the style it has without one', (_kind, style) => {
      const expected = baseline();
      const { container } = render(renderMd({ content: DOCUMENT, transform: probe(style) }));
      expect(expectRendered(container)).toEqual(expected);
    });

    test('a map: kept on every element, next to the style the renderer sets itself', () => {
      const expected = withMap(baseline());
      const { container } = render(renderMd({ content: DOCUMENT, transform: probe(MAP) }));
      expect(expectRendered(container)).toEqual(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(STYLES_NOT_A_MAP)('%s: dropped; each element keeps the style it has without one', (_kind, style) => {
      const expected = baseline();
      expect(expectRendered(serverRender(renderMd({ content: DOCUMENT, transform: probe(style) })))).toEqual(expected);
    });

    test('a map: kept on every element, next to the style the renderer sets itself', () => {
      const expected = withMap(baseline());
      expect(expectRendered(serverRender(renderMd({ content: DOCUMENT, transform: probe(MAP) })))).toEqual(expected);
    });
  });

  test('a table header cell keeps its column width under a map that sets no width, and a map that sets one wins', () => {
    const header = (style: unknown) => {
      const { container, unmount } = render(<Md content={DOCUMENT} transform={probe(style)} />);
      const th = container.querySelector('th[data-probe="MdTh"]') as HTMLElement;
      const declarations = declarationsOf(th);
      unmount();
      return declarations;
    };
    expect(header({ color: 'red' })).toEqual({ width: '40%', color: 'red' });
    expect(header({ width: '10%' })).toEqual({ width: '10%' });
  });

  test('MdStream, one character at a time, with a list as the style: every step renders, and it ends equal to <Md>', () => {
    const transform = probe(['color: red']);
    const { container, rerender } = render(<MdStream content="" transform={transform} />);
    for (let end = 1; end <= DOCUMENT.length; end += 1) {
      rerender(<MdStream content={DOCUMENT.slice(0, end)} transform={transform} />);
      for (const element of container.querySelectorAll('[data-probe]')) {
        expect(indexedStyleKeys(element)).toEqual([]);
        expect(declarationsOf(element)).not.toHaveProperty('color');
      }
    }
    expectRendered(container);
    const expected = render(<Md content={DOCUMENT} transform={transform} />).container;
    expect(container.innerHTML).toBe(expected.innerHTML);
  });
});

// A map React cannot apply (see styleProps.ts): an own `hasOwnProperty` key made React's client render
// throw "styles.hasOwnProperty is not a function", and a name made of digits made a browser throw on
// `element.style[0] = ...`, so the whole document rendered nothing; server markup got
// `has-own-property:1px` and `0:red`. Those keys are dropped, and the declarations next to them (a
// plain name, a camelCase name, a custom property) are kept.

/** Fails the test on a `console.error`, which is how React reports a style it cannot apply. */
const failOnConsoleError = (): void => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => spy.mockRestore());
};

/**
 * Server markup without a key React's client render cannot set, nor a declaration of a value React
 * cannot write (`withStyleValue`), read back the way a browser reads it.
 */
const serverMarkup = (element: React.ReactElement): HTMLElement => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(unsettableStyleNames(html)).toEqual([]);
  expect(unwrittenStyleDeclarations(html)).toEqual([]);
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
};

/** The probed elements with the declarations they have without a style, and `KEPT_DECLARATIONS`. */
const withKept = (elements: Probed[]): Probed[] =>
  elements.map((element) => ({ ...element, declarations: { ...element.declarations, ...KEPT_DECLARATIONS } }));

describe('a style map with keys React cannot set, given to any renderer by a transform hook', () => {
  browserStyleDeclarations();
  failOnConsoleError();

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; every element keeps the other declarations, and the document renders',
      (_kind, map) => {
        const expected = withKept(baseline());
        const style = { ...map };
        const { container } = render(renderMd({ content: DOCUMENT, transform: probe(style) }));
        expect(expectRendered(container)).toEqual(expected);
        expect(style).toEqual(map);
      },
    );
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; every element keeps the other declarations, and the document renders',
      (_kind, map) => {
        const expected = withKept(baseline());
        expect(expectRendered(serverMarkup(renderMd({ content: DOCUMENT, transform: probe({ ...map }) })))).toEqual(expected);
      },
    );
  });

  test('MdStream, one character at a time: every step renders with the other declarations, and it ends equal to <Md>', () => {
    const [, map] = MAPS_WITH_KEYS_REACT_CANNOT_SET[MAPS_WITH_KEYS_REACT_CANNOT_SET.length - 1];
    const transform = probe({ ...map });
    const { container, rerender } = render(<MdStream content="" transform={transform} />);
    for (let end = 1; end <= DOCUMENT.length; end += 1) {
      rerender(<MdStream content={DOCUMENT.slice(0, end)} transform={transform} />);
      for (const element of container.querySelectorAll('[data-probe]')) {
        expect(indexedStyleKeys(element)).toEqual([]);
        expect(declarationsOf(element)).toMatchObject(KEPT_DECLARATIONS);
      }
    }
    expectRendered(container);
    const expected = render(<Md content={DOCUMENT} transform={transform} />).container;
    // The same DOM; a style set on an update may come after the other attributes.
    if (!container.isEqualNode(expected)) expect(container.innerHTML).toBe(expected.innerHTML);
  });
});

// A map React can set, with a declaration whose value React cannot write (see styleProps.ts): an
// object whose own `toString` is not a function, a list holding one, a symbol and the like made React
// throw "Cannot convert object to primitive value" on the server and in a client render, so the whole
// document rendered nothing; any other object, list or function was written as its text
// (`--bad:[object Object]`, `--bad:red,blue`, a function's source), and NaN and Infinity as `NaNpx`
// and `Infinitypx` with a React error. Each such declaration is dropped with its key, and the
// declarations next to it are kept. A declaration of React's own value types (a string, a finite
// number, a boolean, `null`, `undefined`) is kept and written as React writes it.

describe('a style map with values React cannot write, given to any renderer by a transform hook', () => {
  browserStyleDeclarations();
  failOnConsoleError();

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)(
      '$kind: dropped; every element keeps the other declarations, the document renders, and the map given is left as it was',
      ({ value }) => {
        const expected = withKept(baseline());
        const style = withStyleValue(value);
        const { container } = render(renderMd({ content: DOCUMENT, transform: probe(style) }));
        expect(expectRendered(container)).toEqual(expected);
        expect(style).toEqual(withStyleValue(value));
      },
    );

    test("React's own value types: kept, and written as React writes them (control)", () => {
      const expected = baseline().map((element) => ({
        ...element,
        declarations: { ...element.declarations, ...DECLARATIONS_OF_REACT_VALUE_TYPES },
      }));
      const { container } = render(renderMd({ content: DOCUMENT, transform: probe({ ...STYLE_OF_REACT_VALUE_TYPES }) }));
      expect(expectRendered(container)).toEqual(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)(
      '$kind: dropped; every element keeps the other declarations, and the document renders',
      ({ value }) => {
        const expected = withKept(baseline());
        expect(expectRendered(serverMarkup(renderMd({ content: DOCUMENT, transform: probe(withStyleValue(value)) })))).toEqual(
          expected,
        );
      },
    );

    test("React's own value types: kept, and written as React writes them (control)", () => {
      const expected = baseline().map((element) => ({
        ...element,
        declarations: { ...element.declarations, ...DECLARATIONS_OF_REACT_VALUE_TYPES },
      }));
      const host = serverMarkup(renderMd({ content: DOCUMENT, transform: probe({ ...STYLE_OF_REACT_VALUE_TYPES }) }));
      expect(expectRendered(host)).toEqual(expected);
    });
  });

  test('MdStream, one character at a time: every step renders with the other declarations, and it ends equal to <Md>', () => {
    const transform = probe(withStyleValue(STYLE_VALUES_REACT_CANNOT_WRITE[0].value));
    const { container, rerender } = render(<MdStream content="" transform={transform} />);
    for (let end = 1; end <= DOCUMENT.length; end += 1) {
      rerender(<MdStream content={DOCUMENT.slice(0, end)} transform={transform} />);
      for (const element of container.querySelectorAll('[data-probe]')) {
        expect(declarationsOf(element)).toMatchObject(KEPT_DECLARATIONS);
        expect(declarationsOf(element)).not.toHaveProperty('--bad');
      }
    }
    expectRendered(container);
    const expected = render(<Md content={DOCUMENT} transform={transform} />).container;
    // The same DOM; a style set on an update may come after the other attributes.
    if (!container.isEqualNode(expected)) expect(container.innerHTML).toBe(expected.innerHTML);
  });
});

// An app's own nodes with a `style` attribute the Markdown sets (`{% style={color: "red"} %}`).

/** The default node, with a `style` attribute the Markdown sets (`{% style={color: "red"} %}`). */
const withStyleAttribute = (name: 'heading' | 'paragraph' | 'th' | 'fence') => ({
  ...defaultNodesConfig[name]!,
  attributes: { ...defaultNodesConfig[name]!.attributes, style: { type: Object } },
});

const STYLE_ATTRIBUTE_CONFIG = {
  nodes: {
    heading: withStyleAttribute('heading'),
    paragraph: withStyleAttribute('paragraph'),
    th: withStyleAttribute('th'),
    fence: withStyleAttribute('fence'),
  },
} as NonNullable<MdProps['config']>;

/**
 * A heading, a paragraph, a table header cell and a code block, each given the `style` attribute
 * whose value is written `style` (`{color: "red"}`).
 */
const styledDocument = (style: string): string => {
  const attribute = `style=${style}`;
  return [
    `# Heading {% ${attribute} %}`,
    '',
    `Text {% ${attribute} %}`,
    '',
    `| Head {% width="40%" ${attribute} %} | Other |`,
    '|---|---|',
    '| Cell | Last |',
    '',
    `\`\`\`js {% ${attribute} %}`,
    'fence',
    '```',
  ].join('\n');
};

/** Every element that took the map, by its text, with its inline declarations; no element has an indexed key. */
const styled = (root: HTMLElement) => {
  expect(root.textContent).toContain('Heading');
  expect(root.textContent).toContain('Last');
  expect(root.textContent).toContain('fence');
  return [...root.querySelectorAll('*')]
    .filter((element) => {
      expect(indexedStyleKeys(element)).toEqual([]);
      return 'color' in declarationsOf(element);
    })
    .map((element) => ({ text: element.textContent?.trim(), declarations: declarationsOf(element) }));
};

/** What `styled` finds when each element keeps `KEPT_DECLARATIONS`, and the header cell its column width. */
const STYLED_WITH_KEPT = [
  { text: 'Heading', declarations: KEPT_DECLARATIONS },
  { text: 'Text', declarations: KEPT_DECLARATIONS },
  { text: 'Head', declarations: { width: '40%', ...KEPT_DECLARATIONS } },
  { text: 'fence', declarations: KEPT_DECLARATIONS },
];

describe("a style map with keys React cannot set, from a Markdown attribute of an app's own nodes", () => {
  browserStyleDeclarations();
  failOnConsoleError();

  const config = STYLE_ATTRIBUTE_CONFIG;

  test('Markdoc reads each map with its keys, and the nodes accept it', () => {
    for (const [, map] of MAPS_WITH_KEYS_REACT_CANNOT_SET) {
      const ast = Markdoc.parse(styledDocument(JSON.stringify(map)));
      expect(Markdoc.validate(ast, config as Config)).toEqual([]);
      const paragraph = [...ast.walk()].find((node) => node.type === 'paragraph');
      expect(paragraph?.attributes.style).toEqual(map);
    }
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; each element keeps the other declarations, and the document renders',
      (_kind, map) => {
        const { container } = render(renderMd({ content: styledDocument(JSON.stringify(map)), config }));
        expect(styled(container)).toEqual(STYLED_WITH_KEPT);
      },
    );
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; each element keeps the other declarations, and the document renders',
      (_kind, map) => {
        expect(styled(serverMarkup(renderMd({ content: styledDocument(JSON.stringify(map)), config })))).toEqual(STYLED_WITH_KEPT);
      },
    );
  });
});

/** The values of `STYLE_VALUES_REACT_CANNOT_WRITE` that a Markdoc attribute can write. */
const MARKDOC_STYLE_VALUES = STYLE_VALUES_REACT_CANNOT_WRITE.filter((value) => value.markdoc !== undefined);

describe("a style map with values React cannot write, from a Markdown attribute of an app's own nodes", () => {
  browserStyleDeclarations();
  failOnConsoleError();

  const config = STYLE_ATTRIBUTE_CONFIG;

  test('Markdoc reads each value as written, and the nodes accept it', () => {
    expect(MARKDOC_STYLE_VALUES.map(({ kind }) => kind)).toEqual([
      'a map whose own toString is a number',
      'a map whose own toString is null',
      'a list holding such a map',
      'a map',
      'a list of strings',
    ]);
    for (const { markdoc, value } of MARKDOC_STYLE_VALUES) {
      const ast = Markdoc.parse(styledDocument(markdocStyleWith(markdoc!)));
      expect(Markdoc.validate(ast, config as Config)).toEqual([]);
      const paragraph = [...ast.walk()].find((node) => node.type === 'paragraph');
      expect(paragraph?.attributes.style).toEqual(withStyleValue(value));
    }
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(MARKDOC_STYLE_VALUES)('$kind: dropped; each element keeps the other declarations, and the document renders', ({ markdoc }) => {
      const { container } = render(renderMd({ content: styledDocument(markdocStyleWith(markdoc!)), config }));
      expect(styled(container)).toEqual(STYLED_WITH_KEPT);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(MARKDOC_STYLE_VALUES)('$kind: dropped; each element keeps the other declarations, and the document renders', ({ markdoc }) => {
      expect(styled(serverMarkup(renderMd({ content: styledDocument(markdocStyleWith(markdoc!)), config })))).toEqual(STYLED_WITH_KEPT);
    });
  });
});

// The column width the Markdown gives a table header cell (`{% width="40%" %}`) is a declaration of
// the cell's style too. The default `th` node reads it as text, but Markdoc renders a value of another
// type anyway (`Markdoc.validate` reports it, rendering does not check), so `{% width={toString: 1} %}`
// in a document made React throw "Cannot convert object to primitive value", with the default config
// and with `untrustedPreset` alike, and the whole document rendered nothing; `{% width={a: 1} %}` wrote
// `width:[object Object]` into server markup. A width React cannot write is dropped, from the Markdown
// and from a transform hook; a text or a finite number is kept.

describe('a table header cell width React cannot write', () => {
  browserStyleDeclarations();
  failOnConsoleError();

  /** A table whose first header cell has the width written `width`, and a paragraph after it. */
  const tableWithWidth = (width: string): string =>
    [`| Head {% width=${width} %} | Other |`, '|---|---|', '| Cell | Last |', '', 'after'].join('\n');

  /** A transform hook that gives every table header cell the width `width`. */
  const widthHook = (width: unknown): MdTransform => (tree) => {
    visit(tree, (tag) => tag.name === 'MdTh', (tag) => {
      tag.attributes.width = width;
    });
    return tree;
  };

  /** The document is there, and its first header cell has these inline declarations. */
  const headerDeclarations = (root: HTMLElement): Record<string, string> => {
    expect(root.textContent).toContain('Head');
    expect(root.textContent).toContain('Last');
    expect(root.textContent).toContain('after');
    return declarationsOf(root.querySelector('th') as HTMLElement);
  };

  /** Server markup whose header cells have no `style` attribute, read back the way a browser reads it. */
  const serverMarkupWithoutWidth = (element: React.ReactElement): HTMLElement => {
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(element);
    }).not.toThrow();
    expect(html.match(/<th\s[^>]*\sstyle="[^"]*"/g) ?? []).toEqual([]);
    const host = document.createElement('div');
    host.innerHTML = html;
    return host;
  };

  const PRESETS: Array<[string, Partial<MdProps>]> = [
    ['the default config', {}],
    ['untrustedPreset', { presets: [untrustedPreset] }],
  ];

  describe.each(PRESETS)('with %s', (_preset, presetProps) => {
    describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
      test.each(MARKDOC_STYLE_VALUES)('$kind, from the Markdown: dropped, and the document renders', ({ markdoc }) => {
        const { container } = render(renderMd({ content: tableWithWidth(markdoc!), ...presetProps }));
        expect(headerDeclarations(container)).toEqual({});
      });
    });

    describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
      test.each(MARKDOC_STYLE_VALUES)('$kind, from the Markdown: dropped, and the document renders', ({ markdoc }) => {
        expect(headerDeclarations(serverMarkupWithoutWidth(renderMd({ content: tableWithWidth(markdoc!), ...presetProps })))).toEqual({});
      });
    });
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)('$kind, from a transform hook: dropped, and the document renders', ({ value }) => {
      const { container } = render(renderMd({ content: tableWithWidth('"40%"'), transform: widthHook(value) }));
      expect(headerDeclarations(container)).toEqual({});
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)('$kind, from a transform hook: dropped, and the document renders', ({ value }) => {
      const host = serverMarkupWithoutWidth(renderMd({ content: tableWithWidth('"40%"'), transform: widthHook(value) }));
      expect(headerDeclarations(host)).toEqual({});
    });
  });

  test('a text or a finite number is kept (control)', () => {
    const header = (props: MdProps) => {
      const { container, unmount } = render(<Md {...props} />);
      const declarations = headerDeclarations(container);
      unmount();
      return declarations;
    };
    expect(header({ content: tableWithWidth('"40%"') })).toEqual({ width: '40%' });
    expect(header({ content: tableWithWidth('"40%"'), transform: widthHook(120) })).toEqual({ width: '120px' });
    expect(header({ content: tableWithWidth('"40%"'), transform: widthHook('10rem') })).toEqual({ width: '10rem' });
  });
});

// Every built-in renderer on its own, outside `<Md>`: an app's own renderer that passes its props on
// to a built-in, or a renderer listed in a `vaneui` fence registry, renders it with no `mdContext`
// and with whatever `style` its caller gives it. The renderers the document above leaves out
// (`NOT_PROBED`) are here too: no default node renders `MdText` or `MdInline`, but an app maps a node
// to them (`{ text: { render: 'MdText' } }`) or renders them itself. Each renderer drops a `style`
// that is not a map, and a declaration of a map React cannot set or write, and keeps the others, next
// to the style it sets itself (inline code's isolation, a header cell's column width). The line and
// space breaks render no element that takes props (`<br>`, a space), so they only have to render.

interface OnItsOwn {
  /** The key in `defaultComponents`. */
  name: string;
  /** What the case shows, when one renderer has more than one. */
  label?: string;
  /** The props it needs to render, without `style`. */
  props: Record<string, unknown>;
  /** The valid parent it renders in (a table row in a table, a list item in a list). */
  within?: (element: React.ReactElement) => React.ReactElement;
  /** It shows no text (a rule, an image, a break). */
  noText?: true;
}

const inTable = (element: React.ReactElement) => <table>{element}</table>;
const inBody = (element: React.ReactElement) => <table><tbody>{element}</tbody></table>;
const inRow = (element: React.ReactElement) => <table><tbody><tr>{element}</tr></tbody></table>;
const inHeadRow = (element: React.ReactElement) => <table><thead><tr>{element}</tr></thead></table>;

/** Every entry of `defaultComponents`, with the props it needs; each one that shows text shows `Body`. */
const ON_ITS_OWN: readonly OnItsOwn[] = [
  { name: 'MdDocument', props: { children: <p>Body</p> } },
  { name: 'MdHeading', props: { level: 2, children: 'Body' } },
  { name: 'MdParagraph', props: { children: 'Body' } },
  { name: 'MdHr', props: {}, noText: true },
  { name: 'MdImage', props: { src: '/i.png', alt: 'Body' }, noText: true },
  { name: 'MdFence', label: 'a code block', props: { content: 'Body', language: 'js' } },
  { name: 'MdFence', label: 'a vaneui fence without a parser', props: { content: 'Card: Body', language: 'vaneui' } },
  { name: 'MdBlockquote', props: { children: <p>Body</p> } },
  { name: 'MdList', props: { children: <li>Body</li> } },
  { name: 'MdItem', props: { children: 'Body' }, within: (element) => <ul>{element}</ul> },
  { name: 'MdTable', props: { children: <tbody><tr><td>Body</td></tr></tbody> } },
  { name: 'MdThead', props: { children: <tr><th>Body</th></tr> }, within: inTable },
  { name: 'MdTbody', props: { children: <tr><td>Body</td></tr> }, within: inTable },
  { name: 'MdTr', props: { children: <td>Body</td> }, within: inBody },
  { name: 'MdTd', props: { children: 'Body' }, within: inRow },
  { name: 'MdTh', props: { children: 'Body', width: '40%' }, within: inHeadRow },
  { name: 'MdInline', props: { children: 'Body' } },
  { name: 'MdText', label: 'its content', props: { content: 'Body' } },
  { name: 'MdText', label: 'its children', props: { children: 'Body' } },
  { name: 'MdStrong', props: { children: 'Body' } },
  { name: 'MdEm', props: { children: 'Body' } },
  { name: 'MdS', props: { children: 'Body' } },
  { name: 'MdLink', props: { href: '/x', children: 'Body' } },
  { name: 'MdCode', props: { content: 'Body' } },
  { name: 'MdHardbreak', props: {}, noText: true },
  { name: 'MdSoftbreak', props: {}, noText: true },
  { name: 'MdError', props: { children: 'Body' } },
  { name: 'MdErrorInline', props: { children: 'Body' } },
];

/** The renderers that put no props on an element of their own. */
const WITHOUT_AN_ELEMENT = ['MdHardbreak', 'MdSoftbreak'];

const caseName = ({ name, label }: OnItsOwn): string => (label ? `${name}, ${label}` : name);

/** The renderer of `entry` as `defaultComponents` holds it, on its own, marked `data-probe` and given `style` when one is passed. */
const onItsOwn = (entry: OnItsOwn, ...style: [unknown?]): React.ReactElement => {
  const Renderer = defaultComponents[entry.name as keyof typeof defaultComponents] as React.FC<Record<string, unknown>>;
  const props = { ...entry.props, 'data-probe': entry.name, ...(style.length > 0 ? { style: style[0] } : {}) };
  const element = <Renderer {...props} />;
  return entry.within ? entry.within(element) : element;
};

/** The rendered renderer: its text is there and no element has an indexed style key; its probed element's declarations, if it has one. */
const ownDeclarations = (entry: OnItsOwn, root: HTMLElement): Record<string, string> | undefined => {
  if (!entry.noText) expect(root.textContent).toContain('Body');
  for (const element of root.querySelectorAll('*')) expect(indexedStyleKeys(element)).toEqual([]);
  const probedElements = [...root.querySelectorAll('[data-probe]')];
  if (WITHOUT_AN_ELEMENT.includes(entry.name)) {
    expect(probedElements).toEqual([]);
    for (const element of root.querySelectorAll('*')) expect(declarationsOf(element)).toEqual({});
    return undefined;
  }
  expect(probedElements.map((element) => element.getAttribute('data-probe'))).toEqual([entry.name]);
  return declarationsOf(probedElements[0]);
};

/** What the renderer's element has without a style (`undefined` for a break). */
const ownBaseline = (entry: OnItsOwn): Record<string, string> | undefined => {
  const { container, unmount } = render(onItsOwn(entry));
  const declarations = ownDeclarations(entry, container);
  unmount();
  return declarations;
};

/** `baseline` with `KEPT_DECLARATIONS` (`undefined` stays `undefined`: a break takes no style). */
const ownWithKept = (declarations: Record<string, string> | undefined) =>
  declarations && { ...declarations, ...KEPT_DECLARATIONS };

/** Server markup that renders, with no indexed property, no key React cannot set and no value it cannot write, read back the way a browser reads it. */
const ownServerMarkup = (element: React.ReactElement): HTMLElement => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(indexedStyles(html)).toEqual([]);
  expect(unsettableStyleNames(html)).toEqual([]);
  expect(unwrittenStyleDeclarations(html)).toEqual([]);
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
};

const ON_ITS_OWN_CASES = ON_ITS_OWN.map((entry) => [caseName(entry), entry] as const);

describe('every built-in renderer on its own, outside <Md>, given a style', () => {
  browserStyleDeclarations();
  failOnConsoleError();

  test('the cases are every entry of defaultComponents', () => {
    expect([...new Set(ON_ITS_OWN.map(({ name }) => name))].sort()).toEqual(Object.keys(defaultComponents).sort());
  });

  test('without a style, inline code has its isolation and a table header cell its column width, and nothing else has a style', () => {
    const styled = Object.fromEntries(
      ON_ITS_OWN.map((entry) => [caseName(entry), ownBaseline(entry)] as const).filter(
        ([, declarations]) => declarations && Object.keys(declarations).length > 0,
      ),
    );
    expect(styled).toEqual({ MdCode: { 'unicode-bidi': 'isolate' }, MdTh: { width: '40%' } });
  });

  describe.each(ON_ITS_OWN_CASES)('%s', (_name, entry) => {
    test.each(STYLES_NOT_A_MAP)('%s: dropped, and it renders (client)', (_kind, style) => {
      const expected = ownBaseline(entry);
      const { container } = render(onItsOwn(entry, style));
      expect(ownDeclarations(entry, container)).toEqual(expected);
    });

    test.each(STYLES_NOT_A_MAP)('%s: dropped, and it renders (server markup)', (_kind, style) => {
      const expected = ownBaseline(entry);
      expect(ownDeclarations(entry, ownServerMarkup(onItsOwn(entry, style)))).toEqual(expected);
    });

    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)('%s: dropped; the other declarations are kept (client)', (_kind, map) => {
      const expected = ownWithKept(ownBaseline(entry));
      const style = { ...map };
      const { container } = render(onItsOwn(entry, style));
      expect(ownDeclarations(entry, container)).toEqual(expected);
      expect(style).toEqual(map);
    });

    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)('%s: dropped; the other declarations are kept (server markup)', (_kind, map) => {
      const expected = ownWithKept(ownBaseline(entry));
      expect(ownDeclarations(entry, ownServerMarkup(onItsOwn(entry, { ...map })))).toEqual(expected);
    });

    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)(
      'a declaration whose value is $kind: dropped; the other declarations are kept, and the map given is left as it was (client)',
      ({ value }) => {
        const expected = ownWithKept(ownBaseline(entry));
        const style = withStyleValue(value);
        const { container } = render(onItsOwn(entry, style));
        expect(ownDeclarations(entry, container)).toEqual(expected);
        expect(style).toEqual(withStyleValue(value));
      },
    );

    test.each(STYLE_VALUES_REACT_CANNOT_WRITE)(
      'a declaration whose value is $kind: dropped; the other declarations are kept (server markup)',
      ({ value }) => {
        const expected = ownWithKept(ownBaseline(entry));
        expect(ownDeclarations(entry, ownServerMarkup(onItsOwn(entry, withStyleValue(value))))).toEqual(expected);
      },
    );

    test("React's own value types: kept, and written as React writes them (control, client and server markup)", () => {
      const baselineDeclarations = ownBaseline(entry);
      const expected = baselineDeclarations && { ...baselineDeclarations, ...DECLARATIONS_OF_REACT_VALUE_TYPES };
      const { container } = render(onItsOwn(entry, { ...STYLE_OF_REACT_VALUE_TYPES }));
      expect(ownDeclarations(entry, container)).toEqual(expected);
      expect(ownDeclarations(entry, ownServerMarkup(onItsOwn(entry, { ...STYLE_OF_REACT_VALUE_TYPES })))).toEqual(expected);
    });
  });
});
