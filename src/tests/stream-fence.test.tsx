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

// A model writes a `vaneui` fence a few characters at a time. Until its closing line arrives the
// YAML is cut off anywhere: an open quote, a key without its value, a chart without its data,
// half of the closing fence. None of that is an error yet, so MdStream must not show one: an
// error card that comes and goes makes the answer jump, and swapping the components for the card
// unmounts them, which closes an AccordionItem the reader opened and drops its focus.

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

const documents: Array<[string, string, Partial<MdProps>?]> = [
  ['a card with a list of texts', `Intro.\n\n${fence('Card primary:\n  - Title: Welcome\n  - Text: "Everything you need to ship."\n  - Text: Done.')}\n\nOutro.`],
  ['an accordion', `# Answer\n\nHere is an FAQ:\n\n${ACCORDION}\n\nAfter the fence.`],
  ['a chart in a card', `Revenue:\n\n${CHART}\n\nAfter the chart.`],
  ['a fence in a list item', `1. Step one:\n\n   ${fence('Alert success:\n     - Text: "It worked."').split('\n').join('\n   ')}\n\n2. Step two.`],
  ['a fence in a quote', `> ${fence('Badge success: "Live"').split('\n').join('\n> ')}\n\nAfter.`],
  ['a fence with a longer tilde marker', `~~~~vaneui\nCard:\n  - Text: "has ~~~ inside"\n~~~~\n\nAfter.`],
  ['two fences', `${fence('Text: "first"')}\n\nBetween.\n\n${fence('Badge: "second"')}`],
  ['after frontmatter', `---\ntitle: Answer\n---\n\n# {% $markdoc.frontmatter.title %}\n\n${fence('Card:\n  - Text: "Body text."')}\n\nAfter.`],
  ['with CRLF line endings', `Intro.\r\n\r\n${fence('Card:\n  - Text: "Body text."\n  - Text: More.').replace(/\n/g, '\r\n')}\r\n\r\nAfter.`],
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

  test('the key of a component that is still being written never shows as text', () => {
    // A parser that returns the YAML as it is: `Card prim` is text until its colon arrives.
    const props = { ...base, parseFrontmatter: (raw: string) => parse(raw) as Record<string, unknown> };
    const content = fence('Card primary filled:\n  - Text: Hi');
    const { container, rerender } = render(<MdStream content="" {...props} />);
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream content={content.slice(0, end)} {...props} />));
      expect(container.textContent).not.toMatch(/Card|primary|fil/);
    }
    expect(container.querySelector('.vane-card')).toHaveTextContent('Hi');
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
