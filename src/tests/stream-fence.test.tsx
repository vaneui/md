import React from 'react';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Accordion, AccordionItem } from '@vaneui/ui';
import { parse } from 'yaml';
import { Md } from '../components/md';
import { MdStream } from '../stream';
import { defaultRegistry } from '../registry';
import { chartsRegistry } from '../charts';
import { parseYamlFrontmatter } from '../yaml';
import { untrustedPreset } from '../preset';
import type { MdProps } from '../types';
import { asRegistry } from './asRegistry';

// Streamed YAML is cut off anywhere. An error card would flash and unmount what the reader opened.

const fence = (yaml: string, language = 'vaneui') => ['```' + language, yaml, '```'].join('\n');

const ACCORDION = fence(
  [
    'Accordion:',
    '  - AccordionItem:',
    '      title: "What does it cost?"',
    '      children:',
    '        - Text: "Nothing at all, the library is open source."',
    '  - AccordionItem:',
    '      title: "Can I theme it?"',
    '      children:',
    '        - Text: Yes, through ThemeProvider.',
  ].join('\n'),
);

const CHART = fence(
  [
    'Card:',
    '  - Title: Monthly revenue',
    '  - BarChart success pill:',
    '      x: month',
    '      format: { style: currency, currency: USD, notation: compact }',
    '      data:',
    '        - { month: Jan, revenue: 18200 }',
    '        - { month: Feb, revenue: 21400 }',
  ].join('\n'),
);

const registry = { ...defaultRegistry, ...chartsRegistry, Accordion, AccordionItem };
const base: Partial<MdProps> = { parseFrontmatter: parseYamlFrontmatter, components: registry };

/** A card whose children are written key first: `Title`, then `Text success`. */
const TITLE_AND_TEXT = 'Card primary:\n  - Title: Welcome\n  - Text success: Everything you need.';

/** Bare strings in a list are text, like the strings after a key. */
const BARE_STRINGS = 'Card:\n  - Plain words here\n  - Text: Welcome\n  - The end';

/** Indents every line after the first, as a list item or a quote holds a fence. */
const nest = (block: string, prefix: string) => block.split('\n').join('\n' + prefix);

const documents: Array<[string, string, Partial<MdProps>?]> = [
  ['a card with a list of texts', `Intro.\n\n${fence('Card primary:\n  - Title: Welcome\n  - Text: "Everything you need to ship."\n  - Text: Done.')}\n\nOutro.`],
  ['a card with a title and a flagged text', `Intro.\n\n${fence(TITLE_AND_TEXT)}\n\nOutro.`],
  ['a grandchild in a row', `Intro.\n\n${fence('Card:\n  - Row:\n      - Badge success: Live\n      - Text: Everything you need.')}\n\nOutro.`],
  ['props on lines of their own', `Intro.\n\n${fence('Button primary filled:\n  href: /get-started\n  text: Get started')}\n\nOutro.`],
  ['the verbose form', `Intro.\n\n${fence('component: Card\nchildren:\n  - component: Text\n    text: Hello there')}\n\nOutro.`],
  ['bare strings as text', `Intro.\n\n${fence(BARE_STRINGS)}\n\nOutro.`],
  ['numbers and booleans as text', `Intro.\n\n${fence('Card:\n  - Text: 42\n  - Badge success: 12\n  - Text: true\n  - 7\n  - Text: Done.')}\n\nOutro.`],
  ['children written as a map', `Intro.\n\n${fence('Card primary:\n  Title: Welcome\n  Row:\n    Badge success: Live\n    Text: Everything you need.\n  Text success: Done.')}\n\nOutro.`],
  ['a list of roots', `Intro.\n\n${fence('- Title: Welcome\n- Card:\n    - Text success: Everything you need.\n- Text: Done.')}\n\nOutro.`],
  ['two roots, one key each', `Intro.\n\n${fence('Title: Welcome\nText success: Everything you need.')}\n\nOutro.`],
  ['a chart as the second root', `Intro.\n\n${fence('Title: Revenue\nBarChart:\n  x: month\n  data:\n    - { month: Jan, web: 120 }\n    - { month: Feb, web: 140 }')}\n\nOutro.`],
  ['a chart in a list of roots', `Intro.\n\n${fence('- Title: Revenue\n- BarChart:\n    x: month\n    data:\n      - { month: Jan, web: 120 }')}\n\nOutro.`],
  ['a chart in children written as a map', `Intro.\n\n${fence('Card:\n  Title: Revenue\n  BarChart:\n    x: month\n    data:\n      - { month: Jan, web: 120 }')}\n\nOutro.`],
  [
    // While the format is being written, `Intl.NumberFormat` rejects it: a currency style names no currency yet.
    'a bubble chart with its formats last',
    `Intro.\n\n${fence('ScatterChart:\n  x: { key: income, label: Income }\n  y: rent\n  size: { key: people, label: People }\n  data:\n    - { income: 21, rent: 1100, people: 5 }\n    - { income: 18, rent: 850, people: 2 }\n  sizeFormat:\n    style: currency\n    currency: EUR')}\n\nOutro.`,
  ],
  ['a card in a list item', `1. Step one:\n\n   ${nest(fence(TITLE_AND_TEXT), '   ')}\n\n2. Step two.`],
  ['a card in a quote', `> ${nest(fence(TITLE_AND_TEXT), '> ')}\n\nAfter.`],
  ['an accordion', `# Answer\n\nHere is an FAQ:\n\n${ACCORDION}\n\nAfter the fence.`],
  ['a chart in a card', `Revenue:\n\n${CHART}\n\nAfter the chart.`],
  ['a fence in a list item', `1. Step one:\n\n   ${fence('Alert success:\n     - Text: "It worked."').split('\n').join('\n   ')}\n\n2. Step two.`],
  ['a fence in a quote', `> ${fence('Badge success: "Live"').split('\n').join('\n> ')}\n\nAfter.`],
  ['a fence with a longer tilde marker', `~~~~vaneui\nCard:\n  - Text: "has ~~~ inside"\n~~~~\n\nAfter.`],
  ['two fences', `${fence('Text: "first"')}\n\nBetween.\n\n${fence('Badge: "second"')}`],
  ['after frontmatter', `---\ntitle: Answer\n---\n\n# {% $markdoc.frontmatter.title %}\n\n${fence('Card:\n  - Text: "Body text."')}\n\nAfter.`],
  ['with CRLF line endings', `Intro.\r\n\r\n${fence('Card:\n  - Text: "Body text."\n  - Text: More.').replace(/\n/g, '\r\n')}\r\n\r\nAfter.`],
  [
    // `art` on the way to `article` names no element.
    'elements named with as, on components that render them',
    `Intro.\n\n${fence('Card:\n  as: article\n  children:\n    - Title:\n        as: h2\n        text: Welcome\n    - Text as: Everything you need.')}\n\nOutro.`,
    { components: asRegistry },
  ],
  ['under the untrusted preset', `${fence('Card:\n  - Text: "plain"\n  - Link:\n      href: https://example.com\n      text: "a link"')}`, { presets: [untrustedPreset] }],
];

/** Ids from `useId` differ between two roots, and React appends an attribute added on a later render. */
const sameDom = (received: HTMLElement, expected: HTMLElement) => {
  const normalize = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const el of [copy, ...copy.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) el.setAttribute(attr.name, attr.value.replace(/«r[0-9a-z]+»/g, '«id»'));
    }
    return copy;
  };
  const [a, b] = [normalize(received), normalize(expected)];
  if (!a.isEqualNode(b)) expect(a.innerHTML).toBe(b.innerHTML);
};

/** The visible signs of an error: the fence's parse error, a chart that misses its data, any error card. */
const errorText = (container: HTMLElement): string | undefined => {
  const text = container.textContent ?? '';
  if (/vaneui spec parse error|needs `|Error:/.test(text)) return text;
  return undefined;
};

/** A parser that returns the YAML value as it is, so a half-typed key at the top level stays text. */
const rawParser = (raw: string) => parse(raw) as Record<string, unknown>;

/** Container markers and indentation before a line of a fence in a list item or a quote. */
const LINE_PREFIX = /^[ \t>]*/;

/** From the line after the opening line to the closing marker. */
const fenceBodies = (content: string): Array<{ start: number; end: number }> => {
  const lines: Array<{ text: string; at: number }> = [];
  const pattern = /([^\r\n]*)(\r\n?|\n|$)/g;
  for (let match = pattern.exec(content); match; match = pattern.exec(content)) {
    lines.push({ text: match[1], at: match.index });
    if (match[2] === '') break;
  }
  const bodies: Array<{ start: number; end: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const opening = /^(`{3,}|~{3,})vaneui\b/.exec(lines[i].text.replace(LINE_PREFIX, ''));
    if (!opening) continue;
    const start = lines[i + 1]?.at ?? content.length;
    let end = content.length;
    for (let j = i + 1; j < lines.length; j++) {
      const prefix = LINE_PREFIX.exec(lines[j].text)![0];
      const closing = /^(`{3,}|~{3,})[ \t]*$/.exec(lines[j].text.slice(prefix.length));
      if (closing && closing[1][0] === opening[1][0] && closing[1].length >= opening[1].length) {
        end = lines[j].at + prefix.length;
        i = j;
        break;
      }
    }
    bodies.push({ start, end });
  }
  return bodies;
};

/** A last line without a colon may still become a key: `- Text succ`, then `- Text success:`. */
const keyBeingWritten = (source: string): string | undefined => {
  const line = source.slice(Math.max(source.lastIndexOf('\n'), source.lastIndexOf('\r')) + 1);
  const words = line.replace(LINE_PREFIX, '').replace(/^(?:-(?:[ \t]+|$))+/, '').trim();
  return words === '' || words.includes(':') ? undefined : words;
};

/** The text of every text node under `root`, trimmed. */
const textNodes = (root: HTMLElement): string[] => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push((node.textContent ?? '').trim());
  return texts;
};

/** A chart draws its axis labels again as rows arrive. Every other fence only adds text. */
const REDRAWS_ITS_TEXT = new Set([
  'a chart in a card', 'a chart as the second root', 'a chart in a list of roots', 'a chart in children written as a map',
  'a bubble chart with its formats last',
]);

describe('MdStream while a vaneui fence streams', () => {
  test.each(documents)('%s: no step shows an error, and the finished stream equals <Md>', (_name, content, extra = {}) => {
    const props = { ...base, ...extra };
    const { container, rerender } = render(<MdStream content="" {...props} />);
    const errors: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...props} />));
      const text = errorText(container);
      if (text !== undefined) errors.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
    }
    expect(errors).toEqual([]);
    sameDom(container, render(<Md content={content} {...props} />).container);
  });

  // A half-written key flashed as text inside its parent. After a line break the words are content.
  describe.each([
    ['parseYamlFrontmatter', parseYamlFrontmatter],
    ['a parser that returns the YAML value as it is', rawParser],
  ])('with %s', (_parser, parseFrontmatter) => {
    test.each(documents)(
      '%s: no key still being written shows as text, nothing the fence showed goes away, and the finished stream equals <Md>',
      (name, content, extra = {}) => {
        const props = { ...base, parseFrontmatter, ...extra };
        const bodies = fenceBodies(content);
        expect(bodies.length).toBeGreaterThan(0);
        const insideFence = (end: number) => bodies.some((body) => end >= body.start && end <= body.end);
        const lastLine = (end: number) => JSON.stringify(content.slice(0, end).split(/\r\n?|\n/).pop());
        const { container, rerender } = render(<MdStream content="" {...props} />);
        const texts: string[] = [''];
        const keysShown: Array<[number, string]> = [];
        for (let end = 1; end <= content.length; end++) {
          const source = content.slice(0, end);
          act(() => rerender(<MdStream content={source} {...props} />));
          texts[end] = container.textContent ?? '';
          const key = insideFence(end) ? keyBeingWritten(source) : undefined;
          if (key !== undefined && textNodes(container).includes(key)) keysShown.push([end, lastLine(end)]);
        }
        expect(keysShown).toEqual([]);
        if (!REDRAWS_ITS_TEXT.has(name)) {
          // What the fence showed must stay part of what it shows at the end.
          const goneAgain: Array<[number, string, string]> = [];
          for (const body of bodies) {
            for (let end = body.start; end <= body.end; end++) {
              if (!texts[body.end].startsWith(texts[end])) goneAgain.push([end, lastLine(end), texts[end]]);
            }
          }
          expect(goneAgain).toEqual([]);
        }
        sameDom(container, render(<Md content={content} {...props} />).container);
      },
    );
  });

  test('the key of a component that is still being written never shows as text', () => {
    // A parser that returns the YAML as it is: `Card prim` is text until its colon arrives.
    const props = { ...base, parseFrontmatter: rawParser };
    const content = fence('Card primary filled:\n  - Text: Hi');
    const [{ start }] = fenceBodies(content);
    const { container, rerender } = render(<MdStream content="" {...props} />);
    const shown = new Set<string>();
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...props} />));
      // Before its opening line ends, the fence is Markdown that <Md> renders the same way.
      if (end >= start) shown.add(container.textContent ?? '');
    }
    // `T`, `Te` and `Tex` on the way to `Text` are no content; only its value is.
    expect([...shown].filter((text) => !['', 'H', 'Hi'].includes(text))).toEqual([]);
    expect(container.querySelector('.vane-card')).toHaveTextContent('Hi');
  });

  test.each([
    ['at the top level', (yaml: string) => `Intro.\n\n${fence(yaml)}\n\nOutro.`],
    ['in a list item', (yaml: string) => `1. Step one:\n\n   ${nest(fence(yaml), '   ')}\n\n2. Step two.`],
    ['in a quote', (yaml: string) => `> ${nest(fence(yaml), '> ')}\n\nAfter.`],
  ])('a bare string is text once a line break follows it, and stays, %s', (_where, place) => {
    // After its line ends, the words are a string in the list, as in <Md>.
    const content = place(`${BARE_STRINGS}\n  - Badge success:\n      Live now`);
    const lineEnds = (words: string) => content.indexOf(`${words}\n`) + words.length + 1;
    const expected = ['Plain words here', 'Welcome', 'The end', 'Live now'];
    const { container, rerender } = render(<MdStream content="" {...base} />);
    const missing: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...base} />));
      const card = container.querySelector('.vane-card');
      for (const words of expected) {
        if (end >= lineEnds(words) && !textNodes((card ?? container) as HTMLElement).includes(words)) missing.push([end, words]);
      }
    }
    expect(missing).toEqual([]);
    expect(container.querySelector('.vane-badge')).toHaveTextContent('Live now');
    sameDom(container, render(<Md content={content} {...base} />).container);
  });

  test('a component the fence drew mounts once, and its state survives the rest of the stream', () => {
    let mounts = 0;
    const Box: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
      React.useEffect(() => {
        mounts++;
      }, []);
      return <div data-box>{children}</div>;
    };
    const content = `${fence('Box:\n  - Text: "first item"\n  - Text: "second item, with: a colon"\n  - Text: third')}\n\nAfter.\n`;
    const props = { parseFrontmatter: parseYamlFrontmatter, components: { ...defaultRegistry, Box } };
    const { container, rerender } = render(<MdStream content="" {...props} />);
    let firstSeen = -1;
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...props} />));
      if (firstSeen < 0 && container.querySelector('[data-box]')) firstSeen = end;
    }
    expect(firstSeen).toBeGreaterThan(0);
    // Long before the closing line: the components grow while the YAML arrives.
    expect(firstSeen).toBeLessThan(content.indexOf('second'));
    expect(mounts).toBe(1);
    expect(container.querySelectorAll('[data-box] p')).toHaveLength(3);
  });

  test('an AccordionItem opened while the fence streams stays open and keeps its element', () => {
    const content = `Here is an FAQ:\n\n${ACCORDION}\n\nAfter the fence.`;
    const { container, rerender } = render(<MdStream content="" {...base} />);
    const opensAt = content.indexOf('  - AccordionItem:', content.indexOf('children:'));
    let opened: HTMLDetailsElement | undefined;
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...base} />));
      if (end === opensAt) {
        opened = container.querySelector('details') as HTMLDetailsElement;
        expect(opened).not.toBeNull();
        opened.open = true;
      }
      if (opened) {
        expect(container.querySelector('details')).toBe(opened);
        expect(opened.open).toBe(true);
      }
    }
    expect(container.querySelectorAll('details')).toHaveLength(2);
  });

  test('a stream that stops inside a fence keeps the last state that rendered without an error', () => {
    const content = `${fence('Card:\n  - Text: "kept"\n  - Text: "cut off')}`.replace(/\n```$/, '');
    const { container, rerender } = render(<MdStream content="" {...base} />);
    for (let end = 1; end <= content.length; end++) act(() => rerender(<MdStream content={content.slice(0, end)} {...base} />));
    expect(container).toHaveTextContent('kept');
    expect(container).not.toHaveTextContent('cut off');
    expect(errorText(container)).toBeUndefined();
    // Rendered at once, nothing of it rendered yet, so the fence shows nothing.
    const once = render(<MdStream content={content} {...base} />).container;
    expect(once.textContent).toBe('');
    // <Md> renders the whole source as it is, error included.
    expect(render(<Md content={content} {...base} />).container).toHaveTextContent('vaneui spec parse error');
  });

  test('a fence whose YAML is wrong shows the error once its closing line arrives, as <Md> does', () => {
    const content = `${fence('Card:\n  - Text: "never closed')}\n\nAfter.`;
    const { container, rerender } = render(<MdStream content="" {...base} />);
    const closedAt = content.lastIndexOf('```') + 3;
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...base} />));
      if (end < closedAt) expect(errorText(container)).toBeUndefined();
    }
    expect(container).toHaveTextContent('vaneui spec parse error');
    sameDom(container, render(<Md content={content} {...base} />).container);
  });

  test('a chart fence without data shows its error once the fence closes', () => {
    const content = `${fence('BarChart:\n  x: month')}\n`;
    const { container } = render(<MdStream content={content} {...base} />);
    expect(container).toHaveTextContent('`BarChart` needs');
  });

  test('without a parser a vaneui fence streams as a code block, as <Md> renders it', () => {
    const content = `${fence('Card:\n  - Text: "x')}\n\nAfter.`;
    const { container, rerender } = render(<MdStream content="" />);
    for (let end = 1; end <= content.length; end += 3) {
      act(() => rerender(<MdStream content={content.slice(0, end)} />));
      expect(container.innerHTML).toBe(render(<Md content={content.slice(0, end)} />).container.innerHTML);
    }
  });

  test('a code fence of another language streams exactly as <Md> renders it', () => {
    const content = 'Code:\n\n```yaml\nCard:\n  - Text: "x\n```\n\nAfter.';
    const { container, rerender } = render(<MdStream content="" {...base} />);
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...base} />));
      expect(container.innerHTML).toBe(render(<Md content={content.slice(0, end)} {...base} />).container.innerHTML);
    }
  });
});
