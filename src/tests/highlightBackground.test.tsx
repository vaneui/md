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

import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../components/md';
import { Md as ClientMd } from '../components/md-client';
import { MdStream } from '../stream';
import { prismHighlighter } from '../prism';
import { shikiHighlighter } from '../shiki';
import { parseYamlFrontmatter } from '../yaml';
import { defaultNodesConfig } from '../config/default-config';
import type { HighlightFn } from '../renderContext';
import type { MdProps } from '../types';
import {
  browserStyleDeclarations,
  declarationsOf,
  indexedStyleKeys,
  indexedStyles,
  STYLES_NOT_A_MAP,
  styleHook,
} from './styleProps';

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

describe('a style on a code block that is not a map is dropped, and the document renders', () => {
  browserStyleDeclarations();

  const DRACULA = rgb(themes.dracula.plain.backgroundColor as string);

  interface Block {
    language: string;
    code: string;
    props: Partial<MdProps>;
    /** The background the card takes from the highlighter, as jsdom reports it. */
    background?: string;
  }

  const BLOCKS: Array<[string, Block]> = [
    ['no highlighter', { language: 'js', code: 'const x = 1;', props: {} }],
    [
      'a highlighter with a background',
      { language: 'tsx', code: 'const x = 1;', props: { highlight: prismHighlighter({ theme: themes.dracula }) }, background: DRACULA },
    ],
    ['a vaneui fence without a parser', { language: 'vaneui', code: 'Text: x', props: {} }],
    [
      'the code under a vaneui fence that does not parse',
      { language: 'vaneui', code: 'Text: [a', props: { parseFrontmatter: parseYamlFrontmatter } },
    ],
  ];

  /** An app's own `fence` node with a `style` attribute: Markdoc passes the value as the Markdown writes it. */
  const styledFenceNode = {
    ...defaultNodesConfig.fence!,
    attributes: { ...defaultNodesConfig.fence!.attributes, style: { type: Object } },
  };

  const PATHS: Array<[string, (block: Block, style: unknown) => MdProps]> = [
    [
      'a transform hook',
      ({ language, code, props }, style) => ({
        ...props,
        content: ['before', fence(language, code), 'after'].join('\n\n'),
        transform: styleHook(style, 'MdFence'),
      }),
    ],
    [
      "an app's own fence node, from the Markdown",
      ({ language, code, props }, style) => ({
        ...props,
        content: ['before', [`\`\`\`${language} {% style=${JSON.stringify(style)} %}`, code, '```'].join('\n'), 'after'].join('\n\n'),
        config: { nodes: { fence: styledFenceNode } },
      }),
    ],
  ];

  const RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
    ['<Md>', (props) => <Md {...props} />],
    ['the client <Md>', (props) => <ClientMd {...props} />],
    ['MdStream', (props) => <MdStream {...props} />],
  ];

  const SERVER_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
    ['<Md>', (props) => <Md {...props} />],
    ['MdStream', (props) => <MdStream {...props} />],
  ];

  /** The fence's own style wins over the highlighter's background. */
  const MAPS: Array<[string, Record<string, string>, (block: Block) => Record<string, string>]> = [
    ['a color', { color: 'red' }, (block) => ({ ...own(block), color: 'red' })],
    ['a background of its own', { backgroundColor: '#ff0000' }, () => ({ 'background-color': 'rgb(255, 0, 0)' })],
  ];

  /** The declarations the card has with no style given: the highlighter's background, if any. */
  const own = (block: Block): Record<string, string> => (block.background ? { 'background-color': block.background } : {});

  /** The text around the block and the code are there; returns the code block's card. */
  const expectRendered = (root: HTMLElement, block: Block): HTMLElement => {
    expect(root.textContent).toContain('before');
    expect(root.textContent).toContain('after');
    expect(root.querySelector('pre')).toHaveTextContent(block.code);
    // The code keeps its left-to-right box (direction.test.tsx).
    expect(root.querySelector('pre')?.closest('[dir]')).toHaveAttribute('dir', 'ltr');
    const card = cardOf(root);
    expect(card).toBeTruthy();
    expect(indexedStyleKeys(card)).toEqual([]);
    return card;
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

  describe.each(PATHS)('given through %s', (_path, propsFor) => {
    describe.each(BLOCKS)('%s', (_block, block) => {
      describe.each(RENDERERS)('%s', (_name, renderMd) => {
        test.each(STYLES_NOT_A_MAP)('%s: dropped', (_kind, style) => {
          const { container } = render(renderMd(propsFor(block, style)));
          expect(declarationsOf(expectRendered(container, block))).toEqual(own(block));
        });

        test.each(MAPS)('a map with %s: kept', (_kind, style, expected) => {
          const { container } = render(renderMd(propsFor(block, style)));
          expect(declarationsOf(expectRendered(container, block))).toEqual(expected(block));
        });
      });

      describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
        test.each(STYLES_NOT_A_MAP)('%s: dropped', (_kind, style) => {
          const card = expectRendered(serverRender(renderMd(propsFor(block, style))), block);
          expect(declarationsOf(card)).toEqual(own(block));
        });

        test.each(MAPS)('a map with %s: kept', (_kind, style, expected) => {
          const card = expectRendered(serverRender(renderMd(propsFor(block, style))), block);
          expect(declarationsOf(card)).toEqual(expected(block));
        });
      });
    });
  });

  test('MdStream, one character at a time, with a list as the style: every step renders each card on the highlighter background alone, and it ends equal to <Md>', () => {
    const content = ['before', fence('tsx'), 'between', fence('js', 'let y = 2;'), 'after'].join('\n\n');
    const props = { highlight: prismHighlighter({ theme: themes.dracula }), transform: styleHook(['color: red'], 'MdFence') };
    const { container, rerender } = render(<MdStream content="" {...props} />);
    for (let end = 1; end <= content.length; end += 1) {
      rerender(<MdStream content={content.slice(0, end)} {...props} />);
      for (const pre of container.querySelectorAll('pre')) {
        const card = pre.closest('.vane-card') as HTMLElement;
        expect(indexedStyleKeys(card)).toEqual([]);
        expect(declarationsOf(card)).toEqual({ 'background-color': DRACULA });
      }
    }
    expect(container.querySelectorAll('pre')).toHaveLength(2);
    const expected = render(<Md content={content} {...props} />).container;
    expect(container.innerHTML).toBe(expected.innerHTML);
  });
});

describe('plain code takes its size and font from the code block, not from an inline style', () => {
  const PLAIN: Array<[name: string, markdown: string, highlight: HighlightFn | undefined]> = [
    ['without a highlighter', fence('js'), undefined],
    ['without a language', fence(''), undefined],
    ['a vaneui fence without a parser', fence('vaneui', 'Text: Hi'), undefined],
    ['a language Shiki did not load', fence('py'), shikiHighlighter({ langs: [], themes: [] })],
    ['no language, with Shiki', fence(''), shikiHighlighter({ langs: [], themes: [] })],
  ];

  it.each(PLAIN)('%s', (_name, content, highlight) => {
    for (const html of [render(<Md content={content} highlight={highlight} />).container.innerHTML, renderToStaticMarkup(<Md content={content} highlight={highlight} />)]) {
      const host = document.createElement('div');
      host.innerHTML = html;
      // An inline size or font wins over every slot of the renderer theme and every stylesheet.
      for (const element of host.querySelectorAll<HTMLElement>('pre, code')) {
        expect([element.style.fontSize, element.style.fontFamily, element.style.font]).toEqual(['', '', '']);
      }
      expect(host.querySelector('pre code')).not.toBeNull();
    }
  });

  it('and the stylesheet sets no fixed size on it', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../styles/index.css'), 'utf8');
    const sizes = [...css.matchAll(/font(?:-size)?\s*:\s*([^;}]+)/g)].map((match) => match[1]);
    expect(sizes.filter((size) => /\d(?:px|rem|pt)\b/.test(size))).toEqual([]);
  });
});
