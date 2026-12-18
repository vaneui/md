import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';

// shiki v4 is ESM-only: mock the sync core like shiki.test.tsx does.
jest.mock('shiki/engine/javascript', () => ({
  createJavaScriptRegexEngine: () => ({}),
}));
jest.mock('shiki/core', () => ({
  createHighlighterCoreSync: () => ({
    getLoadedThemes: () => ['mock-theme'],
    getLoadedLanguages: () => ['ts'],
    getTheme: () => ({ fg: '#e1e4e8', bg: '#24292e' }),
    codeToHtml: (code: string) => `<pre class="shiki"><code>${code}</code></pre>`,
  }),
}));

import { Md } from '../components/md';
import { MdStream } from '../stream';
import { prismHighlighter } from '../prism';
import { shikiHighlighter } from '../shiki';
import { parseYamlFrontmatter } from '../yaml';

// Code reads left to right in every language. In a right-to-left document the code inherits
// `direction: rtl`, and the bidi algorithm then moves the punctuation at the ends of a line:
// `foo(1, 2);` shows as `;foo(1, 2)`. Every place md renders code sets `dir="ltr"` on the element
// around it, which also isolates it from the text around it. These are the attributes a browser
// reads; jsdom has no layout, so the glyph order itself needs a browser check.

const RTL_DOC = 'نص عربي مع `foo(1, 2);` في السطر.';
const fence = (language: string, body = 'const x = foo(1, 2);') => ['```' + language, body, '```'].join('\n');

const renderRtl = (ui: React.ReactElement) => {
  const host = document.createElement('div');
  host.setAttribute('dir', 'rtl');
  document.body.appendChild(host);
  return render(ui, { container: host });
};

/** The direction an element gets from the nearest `dir` attribute, as the browser resolves it. */
const direction = (element: Element | null): string | null =>
  element?.closest('[dir]')?.getAttribute('dir') ?? null;

describe('code in a right-to-left document', () => {
  test('inline code reads left to right', () => {
    const { container } = renderRtl(<Md content={RTL_DOC} />);
    const code = container.querySelector('p code');
    expect(code).toHaveTextContent('foo(1, 2);');
    expect(code).toHaveAttribute('dir', 'ltr');
  });

  test('inline code in a heading, a list item, a table cell and a quote reads left to right', () => {
    const content = ['# عنوان `a > b;`', '', '- بند `x();`', '', '| عمود |', '|---|', '| `y();` |', '', '> اقتباس `z();`'].join('\n');
    const { container } = renderRtl(<Md content={content} />);
    const codes = [...container.querySelectorAll('code')];
    expect(codes).toHaveLength(4);
    for (const code of codes) expect(code).toHaveAttribute('dir', 'ltr');
  });

  const highlighters: Array<[string, React.ComponentProps<typeof Md>]> = [
    ['no highlighter', { content: fence('js') }],
    ['prismHighlighter', { content: fence('js'), highlight: prismHighlighter() }],
    ['shikiHighlighter, a loaded language', { content: fence('ts'), highlight: shikiHighlighter({ langs: [], themes: [] }) }],
    ['shikiHighlighter, a language it has not loaded', { content: fence('rust'), highlight: shikiHighlighter({ langs: [], themes: [] }) }],
    ['a custom highlight function', { content: fence('js'), highlight: (code) => <pre className="custom">{code}</pre> }],
    ['a vaneui fence without a parser', { content: fence('vaneui', 'Text: x') }],
    ['the code under a vaneui fence that does not parse', { content: fence('vaneui', 'Text: [a'), parseFrontmatter: parseYamlFrontmatter }],
  ];

  test.each(highlighters)('a code block reads left to right: %s', (_name, props) => {
    const { container } = renderRtl(<Md {...props} />);
    const pre = container.querySelector('pre');
    expect(pre).toBeInTheDocument();
    expect(direction(pre)).toBe('ltr');
    // The card around it keeps the document's direction, so its padding and corners follow the page.
    expect(pre?.closest('.vane-card')).not.toHaveAttribute('dir');
  });

  test('MdStream renders the same direction while a code block streams', () => {
    const content = `${RTL_DOC}\n\n${fence('js')}`;
    const { container, rerender } = renderRtl(<MdStream content="" />);
    for (let end = 1; end <= content.length; end += 7) {
      rerender(<MdStream content={content.slice(0, end)} />);
      for (const code of container.querySelectorAll('code, pre')) expect(direction(code)).toBe('ltr');
    }
  });
});

describe('quotes in a right-to-left document', () => {
  test('the quote bar is on the inline-start side (logical border), so it sits on the right under dir="rtl"', () => {
    const { container } = renderRtl(<Md content="> اقتباس" />);
    const card = container.querySelector('.vane-card');
    expect(card).toHaveClass('border-s-[length:var(--bw)]');
    expect(card).not.toHaveClass('border-l-[length:var(--bw)]');
  });
});
