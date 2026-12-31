import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { parse } from 'yaml';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { defaultRegistry } from '../registry';
import { chartsRegistry } from '../charts';
import { untrustedPreset } from '../preset';
import { parseYamlFrontmatter } from '../yaml';
import { collapseShorthand, expandShorthand, renderSpec, type ComponentRegistry, type ComponentSpec } from '../spec';
import type { MdProps } from '../types';
import { fence } from './fencePayloads';
import { failOnConsoleError, normalize } from './variableSites';

// What an author writes in a `vaneui` fence is on the page, or an error says why not.

const components: ComponentRegistry = { ...defaultRegistry, ...chartsRegistry };
const base: Partial<MdProps> = { parseFrontmatter: parseYamlFrontmatter, components };

/** A parser of the app's own that hands the YAML value on as it is, a list or a number too. */
const rawParser = (raw: string) => parse(raw) as Record<string, unknown>;

const RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const LEVELS: Array<[string, Partial<MdProps>]> = [
  ['at the floor', {}],
  ['with untrustedPreset', { presets: [untrustedPreset] }],
];

const documentWith = (yaml: string) => `Before.\n\n${fence(yaml)}\n\nThe end.`;

/** The markup of the document in the client and on the server, which must agree. */
const markup = (renderMd: (props: MdProps) => React.ReactElement, yaml: string, props: Partial<MdProps> = {}): string => {
  const element = renderMd({ ...base, ...props, content: documentWith(yaml) });
  const { container, unmount } = render(element);
  const client = container.innerHTML;
  unmount();
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(element);
  // React adds a preload link and empty comments on the server only.
  expect(normalize(host.innerHTML).length).toBeGreaterThan(0);
  expect(host.textContent).toBe(new DOMParser().parseFromString(client, 'text/html').body.textContent);
  return normalize(client);
};

/** Fences that must render as the same fence with the content quoted, or written as a list. */
type Same = [name: string, yaml: string, sameAs: string];

const NUMBERS_AND_BOOLEANS: Same[] = [
  ['a number after the key', 'Text: 42', 'Text: "42"'],
  ['a number after a key with a flag', 'Badge success: 12', 'Badge success: "12"'],
  ['zero', 'Badge: 0', 'Badge: "0"'],
  ['a negative number', 'Text: -3.5', 'Text: "-3.5"'],
  ['true after the key', 'Text: true', 'Text: "true"'],
  ['false after the key', 'Text: false', 'Text: "false"'],
  ['numbers in the children of a Card', 'Card:\n  - Text: 5\n  - Badge success: 12\n  - Title: 3.5', 'Card:\n  - Text: "5"\n  - Badge success: "12"\n  - Title: "3.5"'],
  ['a number as an item of a list', 'Card:\n  - 5\n  - Text: after', 'Card:\n  - "5"\n  - Text: after'],
  ['true and false as items of a list', 'Card:\n  - true\n  - Text: and\n  - false', 'Card:\n  - "true"\n  - Text: and\n  - "false"'],
  ['text: with a number, next to a prop', 'Badge:\n  title: Open issues\n  text: 5', 'Badge:\n  title: Open issues\n  text: "5"'],
  ['children: with a number, next to a prop', 'Badge:\n  title: Open issues\n  children: 5', 'Badge:\n  title: Open issues\n  children: "5"'],
  ['text: with false', 'Text:\n  title: Enabled\n  text: false', 'Text:\n  title: Enabled\n  text: "false"'],
  ['text: with a number in the long form', 'component: Badge\nsuccess: true\ntext: 5', 'component: Badge\nsuccess: true\ntext: "5"'],
  ['children: with true in the long form', 'component: Text\nchildren: true', 'component: Text\nchildren: "true"'],
  ['a number in a list in the long form', 'component: Card\nchildren:\n  - 5\n  - component: Text\n    text: 6', 'component: Card\nchildren:\n  - "5"\n  - component: Text\n    text: "6"'],
];

const CHILD_MAPS: Same[] = [
  ['one component', 'Card primary:\n  Text: a', 'Card primary:\n  - Text: a'],
  ['two components', 'Card:\n  Title: Welcome\n  Text success: Ready', 'Card:\n  - Title: Welcome\n  - Text success: Ready'],
  ['a component without content', 'Card:\n  Divider:\n  Text: a', 'Card:\n  - Divider:\n  - Text: a'],
  ['a map in a map', 'Card:\n  Row:\n    Badge success: Live\n    Text: Everything works', 'Card:\n  - Row:\n      - Badge success: Live\n      - Text: Everything works'],
  ['a map in a list', 'Card:\n  - Row:\n      Badge: 1\n      Text: one', 'Card:\n  - Row:\n      - Badge: "1"\n      - Text: one'],
  ['components next to a prop', 'Card primary:\n  href: /docs\n  Title: Docs\n  Text: Read them', 'Card primary:\n  href: /docs\n  children:\n    - Title: Docs\n    - Text: Read them'],
  ['under children:', 'Card:\n  href: /docs\n  children:\n    Text: a', 'Card:\n  href: /docs\n  children:\n    - Text: a'],
  ['two components under children:', 'Card:\n  children:\n    Title: a\n    Text: b', 'Card:\n  children:\n    - Title: a\n    - Text: b'],
  ['one long-form component under children:', 'component: Card\nchildren:\n  component: Text\n  text: a', 'component: Card\nchildren:\n  - component: Text\n    text: a'],
  ['a chart', 'Card:\n  Title: Revenue\n  BarChart:\n    x: month\n    data:\n      - { month: Jan, web: 120 }', 'Card:\n  - Title: Revenue\n  - BarChart:\n      x: month\n      data:\n        - { month: Jan, web: 120 }'],
];

describe.each(LEVELS)('the content of a vaneui fence, %s', (_level, props) => {
  failOnConsoleError();

  describe.each(RENDERERS)('%s', (_renderer, renderMd) => {
    test.each(NUMBERS_AND_BOOLEANS)('%s shows as its text', (_name, yaml, quoted) => {
      expect(markup(renderMd, yaml, props)).toBe(markup(renderMd, quoted, props));
    });

    test.each(CHILD_MAPS)('children written as a map, %s: render inside their parent, as a list does', (_name, yaml, list) => {
      expect(markup(renderMd, yaml, props)).toBe(markup(renderMd, list, props));
    });
  });
});

/** The components of `defaultRegistry` whose look is complete without content. */
const WITHOUT_CONTENT = ['Divider', 'Img', 'Progress', 'Spinner'];

/** `X` is the component: ways to give it `true`, `false` or a number, and the same fence without that. */
const NO_CONTENT: Same[] = [
  ['true after the key', 'X: true', 'X:'],
  ['true after a key with a flag', 'X lg: true', 'X lg:'],
  ['false after the key', 'X: false', 'X:'],
  ['a number after the key', 'X: 5', 'X:'],
  ['true and a number as items of a list', 'X:\n  - true\n  - 5', 'X:'],
  ['text: with true, next to a prop', 'X:\n  title: Part\n  text: true', 'X:\n  title: Part'],
  ['children: with true, next to a prop', 'X:\n  title: Part\n  children: true', 'X:\n  title: Part'],
  ['text: with a number, next to a prop', 'X:\n  title: Part\n  text: 5', 'X:\n  title: Part'],
  ['text: with true in the long form', 'component: X\ntext: true', 'X:'],
  ['children: with true in the long form', 'component: X\nchildren: true', 'X:'],
  ['true in a Card with a list', 'Card:\n  - Text: a\n  - X: true\n  - Text: b', 'Card:\n  - Text: a\n  - X:\n  - Text: b'],
  ['true in a Card with a map', 'Card:\n  Title: a\n  X: true\n  Text: b', 'Card:\n  - Title: a\n  - X:\n  - Text: b'],
  ['true between two roots', 'Text: a\nX: true\nTitle: b', 'Text: a\nX:\nTitle: b'],
];

describe('a component that shows no content', () => {
  failOnConsoleError();

  const drawn: Record<string, string> = { Divider: '[role="separator"]', Img: 'img', Progress: '[role="progressbar"]', Spinner: '[role="status"]' };

  describe.each(WITHOUT_CONTENT)('%s', (name) => {
    describe.each(LEVELS)('%s', (_level, props) => {
      test.each(NO_CONTENT)('%s: is drawn, and prints no word', (_name, yaml, without) => {
        for (const [, renderMd] of RENDERERS) {
          const html = markup(renderMd, yaml.replace('X', name), props);
          const host = document.createElement('div');
          host.innerHTML = html;
          expect([...host.querySelectorAll(drawn[name])].map((element) => element.textContent)).toEqual(['']);
          expect(html).toBe(markup(renderMd, without.replace('X', name), props));
        }
      });
    });

    test('under another name, and through renderSpec', () => {
      const html = (spec: unknown, registry: ComponentRegistry) => renderToStaticMarkup(<>{renderSpec(spec, registry)}</>);
      const component = defaultRegistry[name];
      expect(html({ Rule: true }, { Rule: component })).toBe(html({ Rule: null }, { Rule: component }));
      expect(html({ [name]: true }, { ...defaultRegistry })).toBe(html({ [name]: null }, defaultRegistry));
    });

    test('streamed one character at a time: no error card, drawn once, and no word from `true` on', () => {
      const content = documentWith(`Card:\n  - Text: a\n  - ${name}: true\n  - Text: b`);
      const { container, rerender } = render(<MdStream {...base} content="" />);
      let first: Element | null = null;
      for (let length = 1; length <= content.length; length++) {
        const written = content.slice(0, length);
        rerender(<MdStream {...base} content={written} />);
        expect(container.querySelector('[data-appearance="danger"]')).toBeNull();
        const element = container.querySelector(drawn[name]);
        first ??= element;
        // Once drawn, the same element stays on the page.
        expect(element).toBe(first);
        if (written.includes('true')) expect(element).toHaveTextContent(/^$/);
      }
      expect(first).not.toBeNull();
      expect(normalize(container.innerHTML)).toBe(normalize(render(<Md {...base} content={content} />).container.innerHTML));
    });
  });

  test.each(['Divider', 'Spinner'])('text in a %s shows, as it always did', (name) => {
    for (const [, renderMd] of RENDERERS) expect(markup(renderMd, `${name}: words`)).toMatch(/>words</);
  });

  test("an app's own component with the name of one still gets its content", () => {
    const own = { Divider: (props: { children?: React.ReactNode }) => <b>{props.children}</b> };
    for (const [value, text] of [['true', 'true'], ['false', 'false'], ['5', '5']]) {
      const { container, unmount } = render(<Md {...base} components={own} content={documentWith(`Divider: ${value}`)} />);
      expect(container.querySelector('b')).toHaveTextContent(text);
      unmount();
    }
  });

  // Every component of the registry is on one side: a new one that shows no content goes in WITHOUT_CONTENT.
  test.each(Object.keys(defaultRegistry).filter((name) => !WITHOUT_CONTENT.includes(name)))('%s shows content, so it prints true, false and a number', (name) => {
    for (const value of ['true', 'false', '5']) {
      const html = markup(RENDERERS[0][1], `${name}: ${value}`);
      expect(new DOMParser().parseFromString(html, 'text/html').body.textContent).toBe(`Before.${value}The end.`);
    }
  });
});

describe('a flag stays a flag', () => {
  failOnConsoleError();

  test('true and false after a prop set the prop, and never show as text', () => {
    const seen: Record<string, unknown>[] = [];
    const Probe = (props: Record<string, unknown>) => {
      seen.push(props);
      return <span>{props.children as React.ReactNode}</span>;
    };
    const { container } = render(
      <Md {...base} components={{ Probe }} content={documentWith('Probe lg:\n  filled: true\n  shadow: false\n  max: 5\n  text: 7')} />,
    );
    expect(seen[0]).toMatchObject({ lg: true, filled: true, shadow: false, max: 5 });
    expect(container.querySelector('span')).toHaveTextContent(/^7$/);
  });

  test.each([['.nan'], ['.inf'], ['-.inf'], ['null'], ['~']])('%s is no content', (value) => {
    const { container } = render(<Md {...base} content={documentWith(`Card:\n  - Text: ${value}\n  - ${value}\n  - Text: after`)} />);
    expect(container.querySelector('.vane-card')?.textContent).toBe('after');
  });
});

describe('a map that is a prop, not content, reaches the component as written', () => {
  // The rule for components is about content. Column names and settings may start with a capital too.
  failOnConsoleError();

  test('a prop that holds a map with capital keys', () => {
    const seen: Record<string, unknown>[] = [];
    const Probe = (props: Record<string, unknown>) => {
      seen.push(props);
      return <span />;
    };
    render(<Md {...base} components={{ Probe }} content={documentWith('Probe:\n  columns: { Name: 1, Price: 2 }\n  rows:\n    - { Name: a, Price: 3 }\n    - { Name: b, Price: 4 }')} />);
    expect(seen[0]).toMatchObject({ columns: { Name: 1, Price: 2 }, rows: [{ Name: 'a', Price: 3 }, { Name: 'b', Price: 4 }] });
  });

  test('chart rows whose columns start with a capital', () => {
    const { container } = render(
      <Md {...base} content={documentWith('BarChart:\n  x: Month\n  data:\n    - { Month: Jan, Web: 120 }\n    - { Month: Feb, Web: 140 }')} />,
    );
    const cells = [...container.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((cell) => cell.textContent));
    expect(cells).toEqual([['Jan', '120'], ['Feb', '140']]);
  });
});

describe('every root of a vaneui fence renders', () => {
  failOnConsoleError();

  const ROOTS: Array<[name: string, yaml: string, texts: string[]]> = [
    ['a list', '- Text: a\n- Text: b', ['a', 'b']],
    ['two keys', 'Text: a\nTitle: b', ['a', 'b']],
    ['two keys of one component, told apart by a flag', 'Text: a\nText success: b', ['a', 'b']],
    ['a list with a card and a number', '- Card:\n    - Text: in\n- Text: 5\n- Badge success: Live', ['in', '5', 'Live']],
    ['three keys with nested children', 'Title: a\nCard:\n  - Text: b\nText: c', ['a', 'b', 'c']],
    ['a list in the long form', '- component: Text\n  text: a\n- component: Badge\n  text: b', ['a', 'b']],
    ['a list with one item', '- Text: a', ['a']],
    ['a list with an unknown component in it', '- Text: a\n- NoSuchComponent: hidden\n- Text: b', ['a', 'b']],
  ];

  /** The text of each top-level element the fence became. */
  const rootTexts = (container: HTMLElement) =>
    [...(container.querySelector('.vaneui-md')?.children ?? [])].slice(1, -1).map((element) => element.textContent);

  describe.each([
    ['parseYamlFrontmatter', parseYamlFrontmatter],
    ['a parser that returns the YAML value as it is', rawParser],
  ])('with %s', (_parser, parseFrontmatter) => {
    describe.each(LEVELS)('%s', (_level, props) => {
      test.each(ROOTS)('%s: in the order they are written, each once', (_name, yaml, texts) => {
        for (const [, renderMd] of RENDERERS) {
          const { container, unmount } = render(renderMd({ ...base, ...props, parseFrontmatter, content: documentWith(yaml) }));
          expect(rootTexts(container)).toEqual(texts);
          expect(container.querySelector('[data-appearance="danger"]')).toBeNull();
          unmount();
        }
      });
    });
  });

  test('frontmatter that is a list is still no frontmatter', () => {
    const { container } = render(<Md {...base} content={'---\n- Text: a\n---\n\nThe end.'} />);
    expect(container.textContent).toBe('The end.');
  });

  test('a policy that narrows the components applies to every root and to children written as a map', () => {
    const props: Partial<MdProps> = { sanitize: { allowComponents: ['Text', 'Card'] } };
    const { container } = render(<Md {...base} {...props} content={documentWith('Text: a\nBadge: hidden\nCard:\n  Badge: hidden\n  Text: b')} />);
    expect(rootTexts(container)).toEqual(['a', 'b']);
  });

  test('a map with no component in it still renders nothing', () => {
    const { container } = render(<Md {...base} content={documentWith('title: Hello\nauthor: Jane')} />);
    expect(rootTexts(container)).toEqual([]);
  });

  test('an error in one root leaves the others on the page', () => {
    const { container } = render(<Md {...base} content={documentWith('- Text: first\n- LineChart:\n    x: month\n- Text: last')} />);
    expect(container).toHaveTextContent('first');
    expect(container).toHaveTextContent('`LineChart` needs `data`');
    expect(container).toHaveTextContent('last');
  });
});

describe('collapseShorthand keeps what is among the children', () => {
  const collapse = (spec: unknown) => collapseShorthand(spec as ComponentSpec);

  test('text stays text', () => {
    expect(collapse(expandShorthand({ Card: ['hello', { Text: 'a' }] }))).toEqual({ Card: ['hello', { Text: 'a' }] });
  });

  test('numbers, booleans, null and a map that is no component stay as they are', () => {
    const children = [5, true, null, { note: 'x' }, { component: 'Text', children: 'a' }];
    expect(collapse({ component: 'Card', children })).toEqual({ Card: [5, true, null, { note: 'x' }, { Text: 'a' }] });
  });

  test('text among the children of a child, and next to a prop', () => {
    const spec = { component: 'Card', href: '/x', children: ['one', { component: 'Row', children: ['two', { component: 'Badge', children: '3' }] }] };
    expect(collapse(spec)).toEqual({ Card: { href: '/x', children: ['one', { Row: ['two', { Badge: '3' }] }] } });
  });

  test('text: with a number is kept', () => {
    expect(collapse({ component: 'Badge', success: true, text: 12 })).toEqual({ 'Badge success': 12 });
    expect(collapse({ component: 'Badge', href: '/x', text: 0 })).toEqual({ Badge: { href: '/x', children: 0 } });
  });

  test.each([
    ['text among the children', { Card: ['hello', { Text: 'a' }, 'bye'] }],
    ['numbers and booleans', { Card: [5, { 'Badge success': 12 }, { Text: true }, { Text: false }] }],
    ['children written as a map', { 'Card primary': { href: '/x', Title: 'a', Text: 'b' } }],
    ['props and flags', { 'Button primary': { href: '/go', text: 7 } }],
    ['components without content', { Card: ['hello', { Divider: true }, { Spinner: true }, { Divider: 5 }] }],
  ])('%s: the fence an editor writes back renders as the one it read', (_name, shorthand) => {
    const html = (spec: unknown) => renderToStaticMarkup(<>{renderSpec(spec, components)}</>);
    const written = collapse(expandShorthand(shorthand));
    expect(html(written)).toBe(html(shorthand));
    expect(html(written)).toMatch(/hello|5|>a<|7/);
  });
});
