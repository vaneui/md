import React from 'react';
import { render } from '@testing-library/react';
import { Md } from '../components/md';
import { prismHighlighter } from '../prism';
import { runWithTimeout } from './runWithTimeout';

/** `#rrggbb` or `rgb(r, g, b)` as numbers. */
const channels = (color: string): number[] =>
  color.startsWith('#')
    ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
    : (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// One snippet per grammar the default theme colors: comments, strings, numbers, booleans,
// keywords, functions, regexes, class names, tags, attributes, selectors, at-rules, properties,
// URLs, doctypes, namespaces, inserted and deleted lines.
const SNIPPETS: Array<[string, string]> = [
  ['tsx', '// a comment\n/* block */\nimport { x } from "y";\nconst n = 42, ok = true, re = /a+b/g, s = `t${n}`;\nexport default function App<T>(props: T) {\n  return <Tag attr="v" on={n}>{props.name}</Tag>;\n}\nclass A extends B { static y = null; }\nconst g = () => n;'],
  ['css', '@media (max-width: 40rem) { .a > #b:hover { color: red; background: url(x.png) !important; } }'],
  ['markup', '<!DOCTYPE html>\n<!-- note -->\n<svg:rect xmlns:svg="x" width="1" />\n<a href="/x">&amp; link</a>'],
  ['json', '{ "key": "value", "n": 1.5, "b": false, "z": null }'],
  ['python', '@decorator\ndef f(a=1):\n    """doc"""\n    return f"{a}" if a else None  # comment'],
  ['diff', '- removed line\n+ added line\n  same'],
];

describe('prismHighlighter', () => {
  it('renders token spans for a known language', () => {
    const md = ['```tsx', 'const x = 1;', '```'].join('\n');
    const { container } = render(<Md content={md} highlight={prismHighlighter()} />);
    const pre = container.querySelector('pre');
    expect(pre).toBeInTheDocument();
    // prism-react-renderer splits code into per-token <span>s.
    expect(container.querySelectorAll('span').length).toBeGreaterThan(0);
    expect(pre?.textContent).toContain('const x = 1;');
  });

  it('leaves scrolling and keyboard focus to the code block around the <pre>', () => {
    const md = ['```tsx', 'const x = 1;', '```'].join('\n');
    const { container } = render(<Md content={md} highlight={prismHighlighter()} />);
    const pre = container.querySelector('pre') as HTMLElement;
    expect(pre).not.toHaveAttribute('tabindex');
    expect(pre.parentElement).toHaveAttribute('tabindex', '0');
  });

  it('still renders the code text for an unknown language', () => {
    const md = ['```', 'just plain text', '```'].join('\n');
    const { container } = render(<Md content={md} highlight={prismHighlighter()} />);
    expect(container.textContent).toContain('just plain text');
  });

  it('drops the line breaks at the end of the code and keeps the others', () => {
    const element = prismHighlighter()('a\n\nb\n\n\n', 'js') as React.ReactElement<{ code: string }>;
    expect(element.props.code).toBe('a\n\nb');
    const unchanged = prismHighlighter()('\n\na', 'js') as React.ReactElement<{ code: string }>;
    expect(unchanged.props.code).toBe('\n\na');
    const empty = prismHighlighter()('\n\n', 'js') as React.ReactElement<{ code: string }>;
    expect(empty.props.code).toBe('');
  });

  it('trims 80,000 blank lines before the last line in well under a second', () => {
    const code = `${'\n'.repeat(80000)}x\n`;
    const highlight = prismHighlighter();
    const start = performance.now();
    // Under a watchdog: a pattern that rescans the run from every line break takes seconds here.
    const element = runWithTimeout(() => highlight(code, 'text'), 1000) as React.ReactElement<{ code: string }>;
    expect(performance.now() - start).toBeLessThan(500);
    expect(element.props.code).toBe(code.slice(0, -1));
  });

  it('colors every token of the default theme at 4.5:1 or more on its background (WCAG 1.4.3)', () => {
    const highlight = prismHighlighter();
    const background = channels(highlight.background as string);
    const low: string[] = [];
    const colors = new Set<string>();
    for (const [language, code] of SNIPPETS) {
      const { container, unmount } = render(<>{highlight(code, language)}</>);
      const plain = channels((container.querySelector('pre') as HTMLElement).style.color);
      for (const token of container.querySelectorAll<HTMLElement>('pre span')) {
        if (!token.textContent?.trim() || token.querySelector('span')) continue;
        const color = token.style.color ? channels(token.style.color) : plain;
        // A token drawn at less than full opacity mixes its color with the background.
        const opacity = token.style.opacity === '' ? 1 : Number(token.style.opacity);
        const seen = color.map((c, i) => c * opacity + background[i] * (1 - opacity));
        colors.add(seen.map(Math.round).join(','));
        const ratio = contrast(seen, background);
        if (ratio < 4.5) low.push(`${language} ${JSON.stringify(token.textContent)} ${token.className}: ${ratio.toFixed(2)}:1`);
      }
      unmount();
    }
    expect(low).toEqual([]);
    // The snippets reach every color the theme draws (comments, keywords, plain text and
    // punctuation, strings, numbers, attribute names, functions), not only the plain text.
    expect(colors.size).toBeGreaterThanOrEqual(7);
  });
});
