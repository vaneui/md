import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../components/md';
import { Md as ClientMd, MdStream } from '../client';
import { chartsRegistry } from '../charts';
import { defaultRegistry } from '../registry';
import type { MdProps } from '../types';
import { parseYamlFrontmatter } from '../yaml';
import { spaceAbove } from './blockSpace';

const setup = { parseFrontmatter: parseYamlFrontmatter, components: { ...defaultRegistry, ...chartsRegistry } };

const show = (content: string, Component: React.ComponentType<MdProps> = Md): HTMLElement =>
  render(<Component {...setup} content={content} />).container;

/** Every kind of block, as Markdown. */
const BLOCKS: Array<[name: string, markdown: string]> = [
  ['a paragraph', 'Text.'],
  ['a code block', '```js\nx\n```'],
  ['a table', '| a |\n|---|\n| b |'],
  ['a quote', '> a'],
  ['a loose list', '- a\n\n- b'],
  ['an error card', '{% partial file="missing" /%}'],
  ['a chart', '```vaneui\nBarList:\n  data: [{ label: a, value: 3 }]\n```'],
  ['a component', '```vaneui\nCard: a\n```'],
  ['a chart error card', '```vaneui\nSparkline:\n```'],
];

const indent = (markdown: string, by: string) => markdown.split('\n').map((line) => (line ? by + line : line)).join('\n');

const TOP_LEVEL = 20;

test('a block at the top level has the space of the stylesheet above it', () => {
  const document = show('First.\n\nSecond.').querySelector('.vaneui-md')!;
  expect([...document.children].map(spaceAbove)).toEqual([0, TOP_LEVEL]);
});

describe('a table and an error card have the space around them that other blocks have', () => {
  test.each(BLOCKS)('%s', (_name, markdown) => {
    const document = show(`First.\n\n${markdown}\n\nLast.`).querySelector('.vaneui-md')!;
    expect(document.children).toHaveLength(3);
    expect([...document.children].map(spaceAbove)).toEqual([0, TOP_LEVEL, TOP_LEVEL]);
    // A class of an app's own Tailwind build would add to the space, in that app alone.
    for (const block of document.children) expect([...block.classList].filter((name) => /^-?m[trblxyse]?-(?!0$)/.test(name))).toEqual([]);
  });

  test.each([['<Md>', Md], ['the client <Md>', ClientMd], ['<MdStream>', MdStream]])('the frontmatter error card, by %s', (_name, Component) => {
    const container = show('---\ntitle: [\n---\n\nFirst.', Component);
    const card = [...container.querySelectorAll('.vane-card')].find((element) => element.textContent?.includes('Frontmatter parse error'))!;
    expect(card.nextElementSibling).toHaveTextContent('First.');
    expect(spaceAbove(card.nextElementSibling!)).toBe(TOP_LEVEL);
  });
});

describe('blocks in a list item have a space between them', () => {
  const spaces = (item: Element) => [...item.children].map(spaceAbove);

  test.each(BLOCKS)('%s after a paragraph, and a paragraph after it', (_name, markdown) => {
    const item = show(`1. Step\n\n${indent(markdown, '   ')}\n\n   Last.\n\n2. Next`).querySelector('li')!;
    expect(item.children).toHaveLength(3);
    const [first, ...rest] = spaces(item);
    expect(first).toBe(0);
    for (const space of rest) {
      expect(space).toBeGreaterThan(0);
      // The item's blocks belong together, more than the blocks of the page.
      expect(space).toBeLessThan(TOP_LEVEL);
    }
  });

  test('a code block right under the text of an item, without a blank line', () => {
    const item = show('1. Step\n   ```js\n   x\n   ```\n2. Next').querySelector('li')!;
    expect(spaceAbove(item.querySelector('.vane-card')!)).toBeGreaterThan(0);
  });

  test.each([
    ['in a nested list', '- a\n\n  - Step\n\n    Second.\n\n    ```js\n    x\n    ```', 'li li'],
    ['in a list in a quote', '> 1. Step\n>\n>    Second.\n>\n>    ```js\n>    x\n>    ```', 'li'],
    ['in a list in a partial', '{% if true %}\n1. Step\n\n   Second.\n\n   ```js\n   x\n   ```\n{% /if %}', 'li'],
  ])('%s', (_name, content, selector) => {
    const [first, ...rest] = spaces(show(content).querySelector(selector)!);
    expect(first).toBe(0);
    expect(rest).toHaveLength(2);
    for (const space of rest) {
      expect(space).toBeGreaterThan(0);
      expect(space).toBeLessThan(TOP_LEVEL);
    }
  });

  test('the words of a sentence get none, whatever they are', () => {
    const sentence = 'A **b** *c* ~~d~~ `e` [f](/x) ![g](/g.png) h.';
    for (const content of [`- ${sentence}\n- i`, `- ${sentence}\n\n  ${sentence}\n\n- i`]) {
      const inline = show(content).querySelectorAll('li :is(strong, em, s, code, a, img)');
      expect(inline.length).toBeGreaterThanOrEqual(6);
      expect([...inline].map(spaceAbove)).toEqual([...inline].map(() => 0));
    }
  });
});
