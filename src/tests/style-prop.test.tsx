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
import {
  browserStyleDeclarations,
  declarationsOf,
  indexedStyleKeys,
  indexedStyles,
  KEPT_DECLARATIONS,
  MAPS_WITH_KEYS_REACT_CANNOT_SET,
  STYLES_NOT_A_MAP,
  unsettableStyleNames,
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

/** Built-in renderers left out: they render no element of their own, or no default node renders them. */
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

/** Server markup without a key React's client render cannot set, read back the way a browser reads it. */
const serverMarkup = (element: React.ReactElement): HTMLElement => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(unsettableStyleNames(html)).toEqual([]);
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
};

describe('a style map with keys React cannot set, given to any renderer by a transform hook', () => {
  browserStyleDeclarations();
  failOnConsoleError();

  const withKept = (elements: Probed[]): Probed[] =>
    elements.map((element) => ({ ...element, declarations: { ...element.declarations, ...KEPT_DECLARATIONS } }));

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

describe("a style map with keys React cannot set, from a Markdown attribute of an app's own nodes", () => {
  browserStyleDeclarations();
  failOnConsoleError();

  /** The default node, with a `style` attribute the Markdown sets (`{% style={color: "red"} %}`). */
  const withStyleAttribute = (name: 'heading' | 'paragraph' | 'th' | 'fence') => ({
    ...defaultNodesConfig[name]!,
    attributes: { ...defaultNodesConfig[name]!.attributes, style: { type: Object } },
  });

  const config = {
    nodes: {
      heading: withStyleAttribute('heading'),
      paragraph: withStyleAttribute('paragraph'),
      th: withStyleAttribute('th'),
      fence: withStyleAttribute('fence'),
    },
  } as NonNullable<MdProps['config']>;

  /** A heading, a paragraph, a table header cell and a code block, each given the map as its `style` attribute. */
  const styledDocument = (map: Record<string, unknown>): string => {
    const style = `style=${JSON.stringify(map)}`;
    return [
      `# Heading {% ${style} %}`,
      '',
      `Text {% ${style} %}`,
      '',
      `| Head {% width="40%" ${style} %} | Other |`,
      '|---|---|',
      '| Cell | Last |',
      '',
      `\`\`\`js {% ${style} %}`,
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

  const EXPECTED = [
    { text: 'Heading', declarations: KEPT_DECLARATIONS },
    { text: 'Text', declarations: KEPT_DECLARATIONS },
    { text: 'Head', declarations: { width: '40%', ...KEPT_DECLARATIONS } },
    { text: 'fence', declarations: KEPT_DECLARATIONS },
  ];

  test('Markdoc reads each map with its keys, and the nodes accept it', () => {
    for (const [, map] of MAPS_WITH_KEYS_REACT_CANNOT_SET) {
      const ast = Markdoc.parse(styledDocument(map));
      expect(Markdoc.validate(ast, config as Config)).toEqual([]);
      const paragraph = [...ast.walk()].find((node) => node.type === 'paragraph');
      expect(paragraph?.attributes.style).toEqual(map);
    }
  });

  describe.each(CLIENT_RENDERERS)('%s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; each element keeps the other declarations, and the document renders',
      (_kind, map) => {
        const { container } = render(renderMd({ content: styledDocument(map), config }));
        expect(styled(container)).toEqual(EXPECTED);
      },
    );
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
    test.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
      '%s: dropped; each element keeps the other declarations, and the document renders',
      (_kind, map) => {
        expect(styled(serverMarkup(renderMd({ content: styledDocument(map), config })))).toEqual(EXPECTED);
      },
    );
  });
});
