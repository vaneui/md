import React from 'react';
import { render } from '@testing-library/react';

// shiki v4 is ESM-only: mock the sync core like shiki.test.tsx does. The mock renders the
// `tabindex="0"` Shiki puts on its <pre> unless the call passes `tabindex: false`, as Shiki does.
jest.mock('shiki/engine/javascript', () => ({
  createJavaScriptRegexEngine: () => ({}),
}));
jest.mock('shiki/core', () => ({
  createHighlighterCoreSync: () => ({
    getLoadedThemes: () => ['mock-theme'],
    getLoadedLanguages: () => ['ts'],
    getTheme: () => ({ fg: '#e1e4e8', bg: '#24292e' }),
    codeToHtml: (code: string, options: { tabindex?: unknown }) =>
      `<pre class="shiki" style="background-color:#24292e"${options.tabindex === false ? '' : ' tabindex="0"'}><code>${code}</code></pre>`,
  }),
}));

import { Md } from '../components/md';
import { prismHighlighter } from '../prism';
import { shikiHighlighter } from '../shiki';
import { parseYamlFrontmatter } from '../yaml';
import type { HighlightFn } from '../renderContext';

const shiki = shikiHighlighter({ langs: [], themes: [], theme: 'mock-theme' });
const custom: HighlightFn = (code) => <pre className="custom">{code}</pre>;
const line = 'const result = await fetchSomething("https://example.com/api/v1/resources?with=a&very=long&query=string");';
const fence = (language: string) => ['```' + language, line, '```'].join('\n');

const cases: Array<[string, React.ComponentProps<typeof Md>]> = [
  ['no highlighter', { content: fence('js') }],
  ['prismHighlighter', { content: fence('js'), highlight: prismHighlighter() }],
  ['shikiHighlighter, a loaded language', { content: fence('ts'), highlight: shiki }],
  ['shikiHighlighter, a language it has not loaded', { content: fence('rust'), highlight: shiki }],
  ['a custom highlight function', { content: fence('js'), highlight: custom }],
  ['a vaneui fence without a parser', { content: fence('vaneui') }],
  ['a vaneui fence that does not parse', { content: ['```vaneui', 'Text: [a', '```'].join('\n'), parseFrontmatter: parseYamlFrontmatter }],
];

describe('code block scrolling', () => {
  test.each(cases)('%s: one focusable box scrolls the code sideways', (_name, props) => {
    const { container } = render(<Md {...props} />);
    const code = container.querySelector('pre') as HTMLElement;
    expect(code).toBeInTheDocument();
    const card = code.closest('.vane-card') as HTMLElement;
    // Exactly one focusable element: the box that scrolls, around the code.
    const focusable = card.querySelectorAll('[tabindex]');
    expect(focusable).toHaveLength(1);
    const scroller = focusable[0] as HTMLElement;
    expect(scroller).toHaveAttribute('tabindex', '0');
    expect(scroller.contains(code)).toBe(true);
    expect(scroller.style.overflowX).toBe('auto');
    // Nothing inside it scrolls on its own, so the keyboard reaches the box that moves.
    for (const element of scroller.querySelectorAll<HTMLElement>('*')) {
      expect(element.style.overflowX || element.style.overflow).toBe('');
    }
    // The code is laid out at least as wide as the box and as wide as its longest line, so a
    // highlighter's background follows the line when it scrolls.
    expect(scroller.style.display).toBe('grid');
    expect(scroller.style.gridTemplateColumns).toBe('minmax(max-content, 1fr)');
  });

  // The box is a tab stop, so it needs a name for the screen reader to say where the focus is.
  test.each(cases)('%s: the box is a group named after its code', (_name, props) => {
    const { container } = render(<Md {...props} />);
    const scroller = container.querySelector('.vane-card [tabindex="0"]') as HTMLElement;
    const language = /^```(\S+)/.exec(props.content)?.[1];
    expect(scroller).toHaveAttribute('role', 'group');
    expect(scroller).toHaveAttribute('aria-label', `Code, ${language}`);
  });

  test('a fence without a language is a group named "Code"', () => {
    const { container } = render(<Md content={['```', line, '```'].join('\n')} />);
    const scroller = container.querySelector('.vane-card [tabindex="0"]') as HTMLElement;
    expect(scroller).toHaveAttribute('role', 'group');
    expect(scroller).toHaveAttribute('aria-label', 'Code');
  });
});

describe('scroll boxes on a page with several tables and code blocks', () => {
  const table = '| Name | Value |\n| --- | --- |\n| a | 1 |';
  const page = [table, fence('js'), table, fence('ts'), table].join('\n\n');

  test.each<[string, React.ComponentProps<typeof Md>]>([
    ['no highlighter', { content: page }],
    ['prismHighlighter', { content: page, highlight: prismHighlighter() }],
    ['shikiHighlighter', { content: page, highlight: shiki }],
  ])('%s: no landmark, and every tab stop is a named group', (_name, props) => {
    const { container } = render(<Md {...props} />);
    // A landmark per table filled the landmark list with entries of the same name.
    expect(container.querySelectorAll('[role="region"], section, aside, nav, main, form')).toHaveLength(0);
    const stops = Array.from(container.querySelectorAll('[tabindex="0"]'));
    expect(stops).toHaveLength(5);
    for (const stop of stops) {
      expect(stop).toHaveAttribute('role', 'group');
      expect(stop.getAttribute('aria-label')).toMatch(/^(Table|Code, js|Code, ts)$/);
    }
  });
});
