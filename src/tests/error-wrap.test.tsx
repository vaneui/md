import React from 'react';
import { render } from '@testing-library/react';
import { Md } from '../components/md';
import { MdError } from '../components/errors/MdError';
import { defaultRegistry } from '../registry';
import { chartsRegistry } from '../charts';
import { parseYamlFrontmatter } from '../yaml';

// An error card quotes what it could not read: a YAML line, a file name, a URL. A long token in
// it has to break inside the card, or it widens the page on a phone. VaneUI breaks long tokens in
// its typography components (overflow-wrap: anywhere on .vane-text and the titles), not in a
// Card, so every word of an error card has to sit in one of them.

const LONG_URL = `https://example.com/${'a-very-long-path-segment/'.repeat(12)}end`;
const WRAPPING = '.vane-text, .vane-title, .vane-section-title, .vane-page-title';

/** The text of `card` that sits outside a component that breaks long tokens. */
function bareText(card: Element): string[] {
  const bare: string[] = [];
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const wrapper = node.parentElement?.closest(WRAPPING);
    if (!wrapper || !card.contains(wrapper)) bare.push(node.textContent);
  }
  return bare;
}

const errorCards = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.vane-card[data-appearance="danger"]'));

const fence = (body: string) => ['```vaneui', body, '```'].join('\n');
const fenceProps = { parseFrontmatter: parseYamlFrontmatter, components: { ...defaultRegistry, ...chartsRegistry } };

describe('error cards keep their message inside the card', () => {
  it.each<[string, string, Partial<React.ComponentProps<typeof Md>>]>([
    ['a vaneui fence that does not parse', fence(`Card:\n  - Text: "${LONG_URL}`), fenceProps],
    ['frontmatter that does not parse', `---\ntitle: "${LONG_URL}\n---\n\nBody`, { parseFrontmatter: parseYamlFrontmatter }],
    ['tag syntax that does not parse', `{% foo href="${LONG_URL}" x= %}`, {}],
    ['a partial that does not exist', `{% partial file="${LONG_URL}.md" /%}`, {}],
    ['a chart fence without its data', fence(`BarChart:\n  title: ${LONG_URL}`), fenceProps],
  ])('%s: every word of the card is in a Text, which breaks a long token', (_, content, props) => {
    const { container } = render(<Md content={content} {...props} />);
    const cards = errorCards(container);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.textContent).toMatch(/^Error: \S/);
      expect(bareText(card)).toEqual([]);
    }
  });

  it('quotes the long URL in a Text of the card', () => {
    const { container } = render(<Md content={fence(`Card:\n  - Text: "${LONG_URL}`)} {...fenceProps} />);
    const [card] = errorCards(container);
    const message = Array.from(card.querySelectorAll('.vane-text')).find((el) => el.textContent?.includes(LONG_URL.slice(0, 40)));
    expect(message).toBeDefined();
  });

  it('keeps any message given to MdError in a Text', () => {
    const { container } = render(<MdError>{LONG_URL}</MdError>);
    const [card] = errorCards(container);
    expect(card.textContent).toBe(`Error: ${LONG_URL}`);
    expect(bareText(card)).toEqual([]);
  });

  it('keeps the inline error in its Text span', () => {
    const { container } = render(<Md content={`text {% foo href="${LONG_URL}" x= %} more`} />);
    const error = container.querySelector('p > span[data-appearance="danger"]');
    expect(error?.classList.contains('vane-text')).toBe(true);
  });
});
