import React from 'react';
import { render } from '@testing-library/react';
import { themes } from 'prism-react-renderer';

// shiki v4 is ESM-only: mock the sync core like shiki.test.tsx does. The mock theme is dark.
jest.mock('shiki/engine/javascript', () => ({
  createJavaScriptRegexEngine: () => ({}),
}));
jest.mock('shiki/core', () => ({
  createHighlighterCoreSync: () => ({
    getLoadedThemes: () => ['mock-dark'],
    getLoadedLanguages: () => ['ts'],
    getTheme: () => ({ fg: '#e1e4e8', bg: '#24292e' }),
    codeToHtml: (code: string) =>
      `<pre class="shiki" style="background-color:#24292e;color:#e1e4e8"><code>${code}</code></pre>`,
  }),
}));

import { Md } from '../components/md';
import { Md as ClientMd } from '../components/md-client';
import { MdStream } from '../stream';
import { prismHighlighter } from '../prism';
import { shikiHighlighter } from '../shiki';
import type { HighlightFn } from '../renderContext';

const fence = (language: string, code = 'const x = 1;') => ['```' + language, code, '```'].join('\n');
const cardOf = (container: HTMLElement) =>
  container.querySelector('pre')?.closest('.vane-card') as HTMLElement;

// jsdom reports colors as rgb()
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

describe('the code block card takes the highlighter background', () => {
  it('prismHighlighter carries its theme background', () => {
    expect(prismHighlighter().background).toBe(themes.github.plain.backgroundColor);
    expect(prismHighlighter({ theme: themes.dracula }).background).toBe(themes.dracula.plain.backgroundColor);
  });

  it('a Prism code block is one surface in the theme background', () => {
    const { container } = render(<Md content={fence('tsx')} highlight={prismHighlighter({ theme: themes.dracula })} />);
    const card = cardOf(container);
    const background = rgb(themes.dracula.plain.backgroundColor as string);
    expect(card.style.backgroundColor).toBe(background);
    // The code keeps the theme's own colors on that surface.
    expect((container.querySelector('pre') as HTMLElement).style.backgroundColor).toBe(background);
  });

  it('a language Prism has no grammar for still sits on the theme background', () => {
    const { container } = render(<Md content={fence('bash', 'npm install x')} highlight={prismHighlighter({ theme: themes.dracula })} />);
    expect(cardOf(container).style.backgroundColor).toBe(rgb(themes.dracula.plain.backgroundColor as string));
    expect(container.textContent).toContain('npm install x');
  });

  it('shikiHighlighter carries its theme background, also for a language it has not loaded', () => {
    const shiki = shikiHighlighter({ langs: [], themes: [], theme: 'mock-dark' });
    expect(shiki.background).toBe('#24292e');
    for (const language of ['ts', 'rust']) {
      const { container } = render(<Md content={fence(language)} highlight={shiki} />);
      expect(cardOf(container).style.backgroundColor).toBe(rgb('#24292e'));
    }
    // The plain fallback takes the theme's text color, so it reads on the dark surface.
    const { container } = render(<Md content={fence('rust')} highlight={shiki} />);
    const pre = container.querySelector('pre') as HTMLElement;
    expect(pre.style.color).toBe(rgb('#e1e4e8'));
    expect(pre.style.backgroundColor).toBe(rgb('#24292e'));
  });

  it('a custom highlight function can set a background', () => {
    const custom: HighlightFn = Object.assign((code: string) => <pre>{code}</pre>, { background: '#101010' });
    const { container } = render(<Md content={fence('js')} highlight={custom} />);
    expect(cardOf(container).style.backgroundColor).toBe(rgb('#101010'));
  });

  it('leaves the card surface alone without a highlighter background', () => {
    const custom: HighlightFn = (code) => <pre>{code}</pre>;
    for (const props of [
      {},
      { highlight: custom },
      { highlight: Object.assign(custom.bind(null), { background: '' }) },
      { highlight: Object.assign(custom.bind(null), { background: 42 as unknown as string }) },
    ]) {
      const { container } = render(<Md content={fence('js')} {...props} />);
      expect(cardOf(container).style.backgroundColor).toBe('');
    }
  });

  it('works the same through the client Md and MdStream', () => {
    const highlight = prismHighlighter({ theme: themes.dracula });
    const background = rgb(themes.dracula.plain.backgroundColor as string);
    for (const element of [
      <ClientMd key="client" content={fence('tsx')} highlight={highlight} />,
      <MdStream key="stream" content={fence('tsx')} highlight={highlight} />,
    ]) {
      const { container } = render(element);
      expect(cardOf(container).style.backgroundColor).toBe(background);
    }
  });

  it('keeps the fence theme props on the card', () => {
    const { container } = render(
      <Md content={fence('tsx')} highlight={prismHighlighter()} rendererTheme={{ mdFence: { lg: true } }} />,
    );
    expect(cardOf(container)).toHaveAttribute('data-size', 'lg');
  });
});
