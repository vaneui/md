import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import '@testing-library/jest-dom';
import Markdoc from '@markdoc/markdoc';
import { ThemeProvider } from '@vaneui/ui';
import { Md } from '../components/md';
import {
  Md as ClientMd,
  createMd as createClientMd,
  MdStream,
  HighlightContext,
  ParserContext,
  RegistryContext,
  RendererThemeContext,
  SanitizeContext,
} from '../client';
import { MdCode } from '../components/text/MdCode';
import { MdInline } from '../components/structure/MdInline';
import { MdBlockquote } from '../components/blocks/MdBlockquote';
import { MdFence } from '../components/code/MdFence';
import type { MdTransform } from '../transform';
import type { MdProps } from '../types';
import { createMd } from '../createMd';
import {
  defaultRendererTheme,
  mergeRendererTheme,
  type MdRendererTheme,
} from '../rendererTheme';
import { declarationsOf } from './styleProps';
import { failOnConsoleError, sameDom } from './variableSites';

describe('rendererTheme — default visuals (regression)', () => {
  test('inline code renders with secondary appearance by default', () => {
    const { container } = render(<Md content="text with `code` inline" />);
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'secondary');
  });

  test('blockquote Card renders with secondary + a bar on the inline-start side by default', () => {
    const { container } = render(<Md content="> quoted text" />);
    const cardEl = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(cardEl).toHaveAttribute('data-appearance', 'secondary');
    expect(cardEl).not.toHaveClass('border-[length:var(--bw)]');
  });

  test('em renders italic by default', () => {
    const { container } = render(<Md content="*emphasis*" />);
    const em = container.querySelector('em');
    expect(em).toHaveClass('italic');
  });

  test('strong renders bold by default', () => {
    const { container } = render(<Md content="**bold**" />);
    const strong = container.querySelector('strong');
    expect(strong).toHaveClass('font-bold');
  });

  test('s renders line-through by default', () => {
    const { container } = render(<Md content="~~strike~~" />);
    const s = container.querySelector('s');
    expect(s).toHaveClass('line-through');
  });
});

describe('rendererTheme — per-renderer overrides via prop', () => {
  test('rendererTheme.mdCode overrides inline code appearance', () => {
    const { container } = render(
      <Md
        content="text with `code` inline"
        rendererTheme={{ mdCode: { primary: true } }}
      />
    );
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'primary');
  });

  test('rendererTheme.mdCode success overrides default secondary', () => {
    const { container } = render(
      <Md
        content="text with `code` inline"
        rendererTheme={{ mdCode: { success: true } }}
      />
    );
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'success');
  });

  test('rendererTheme.mdBlockquote overrides Card appearance only — keeps the quote bar', () => {
    const { container } = render(
      <Md
        content="> quoted"
        rendererTheme={{ mdBlockquote: { primary: true } }}
      />
    );
    const cardEl = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(cardEl).toHaveAttribute('data-appearance', 'primary');
  });

  test('rendererTheme.mdBlockquote with border:true clears noBorder/borderStart group', () => {
    const { container } = render(
      <Md
        content="> quoted"
        rendererTheme={{ mdBlockquote: { border: true } }}
      />
    );
    expect(container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]')).toBeNull();
    const card = container.querySelector('.vane-card');
    expect(card).toHaveClass('border-[length:var(--bw)]');
  });

  test('rendererTheme.mdEm can replace italic with bold', () => {
    const { container } = render(
      <Md
        content="*emphasis*"
        rendererTheme={{ mdEm: { italic: false, fontBold: true } }}
      />
    );
    const em = container.querySelector('em');
    expect(em).not.toHaveClass('italic');
    expect(em).toHaveClass('font-bold');
  });

  test('rendererTheme overrides do not affect siblings using the same VaneUI primitive', () => {
    // MdParagraph and MdEm both render <Text> — overriding mdEm must not affect mdParagraph
    const { container } = render(
      <Md
        content="paragraph with *em* inside"
        rendererTheme={{ mdEm: { uppercase: true } }}
      />
    );
    const em = container.querySelector('em');
    expect(em).toHaveClass('uppercase');
    const p = container.querySelector('p');
    expect(p).not.toHaveClass('uppercase');
  });

  test('rendererTheme.mdFence affects code blocks but not blockquotes', () => {
    const content = '```\ncode\n```\n\n> quoted';
    const { container } = render(
      <Md
        content={content}
        rendererTheme={{ mdFence: { success: true } }}
      />
    );
    const fenceCard = container.querySelector('pre')?.closest('.vane-card');
    expect(fenceCard).toHaveAttribute('data-appearance', 'success');
    const blockquoteCard = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(blockquoteCard).toHaveAttribute('data-appearance', 'secondary');
  });
});

describe('rendererTheme — multiple renderer overrides at once', () => {
  test('overriding mdCode and mdBlockquote independently', () => {
    const content = ['Para with `code` inline.', '', '> quoted text'].join('\n');
    const { container } = render(
      <Md
        content={content}
        rendererTheme={{
          mdCode: { success: true },
          mdBlockquote: { danger: true },
        }}
      />
    );
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'success');
    const blockquoteCard = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(blockquoteCard).toHaveAttribute('data-appearance', 'danger');
  });
});

describe('inline code wrapping', () => {
  // The classes of the wordBreak category: each sets overflow-wrap or word-break on the code itself.
  const wordBreakClasses = ['break-normal', 'break-words', 'break-all', 'break-keep'];

  test('lets inline code wrap with its paragraph by default', () => {
    const { container } = render(<Md content={'Run `npm install @vaneui/ui @vaneui/md @markdoc/markdoc` first.'} />);
    const code = container.querySelector('code') as HTMLElement;
    expect(code).toHaveClass('whitespace-normal');
    expect(code).not.toHaveClass('whitespace-nowrap');
  });

  // `break-words` (overflow-wrap: break-word) on the code does not lower the paragraph's min-content:
  // the paragraph, as wide as its content, grew to the whole token and widened the page on a phone.
  // The code takes the paragraph's `overflow-wrap: anywhere` instead.
  test('leaves overflow-wrap to the paragraph, so a long token cannot widen it', () => {
    const { container } = render(
      <Md content={'Set `document.documentElement.dataset.theme` before the first paint.'} />
    );
    const code = container.querySelector('code') as HTMLElement;
    expect(code.closest('p')).toHaveClass('vane-text');
    for (const name of wordBreakClasses) expect(code).not.toHaveClass(name);
    expect(code).not.toHaveAttribute('breakwords');
  });

  test('keeps break-word off where the Code theme sets it by default', () => {
    const { container } = render(
      <ThemeProvider themeDefaults={{ code: { whitespaceNormal: true, breakWords: true } }}>
        <Md content={'Set `document.documentElement.dataset.theme` before the first paint.'} />
      </ThemeProvider>
    );
    const code = container.querySelector('code') as HTMLElement;
    expect(code).toHaveClass('whitespace-normal');
    for (const name of wordBreakClasses) expect(code).not.toHaveClass(name);
  });

  test('a rendererTheme can still give inline code its own word breaking', () => {
    const { container } = render(
      <Md content={'Run `npm install` first.'} rendererTheme={{ mdCode: { breakWords: true } }} />
    );
    expect(container.querySelector('code')).toHaveClass('whitespace-normal', 'break-words');
  });

  test('keeps inline code on one line when the rendererTheme asks for it', () => {
    const { container } = render(
      <Md content={'Run `npm install` first.'} rendererTheme={{ mdCode: { whitespaceNowrap: true } }} />
    );
    const code = container.querySelector('code') as HTMLElement;
    expect(code).toHaveClass('whitespace-nowrap');
    expect(code).not.toHaveClass('whitespace-normal');
  });
});

describe('mergeRendererTheme — group-aware merge utility', () => {
  test('merges user keys over defaults when no group conflict', () => {
    const merged = mergeRendererTheme(defaultRendererTheme, {
      mdCode: { uppercase: true },
    });
    expect(merged.mdCode).toEqual({ secondary: true, whitespaceNormal: true, breakWords: false, uppercase: true });
  });

  test('clears appearance group from defaults when user sets any appearance key', () => {
    const merged = mergeRendererTheme(defaultRendererTheme, {
      mdBlockquote: { primary: true },
    });
    expect(merged.mdBlockquote).toEqual({
      primary: true,
      borderStart: true,
    });
    expect((merged.mdBlockquote as Record<string, unknown>).secondary).toBeUndefined();
  });

  test('clears border group from defaults when user sets border:true', () => {
    const merged = mergeRendererTheme(defaultRendererTheme, {
      mdBlockquote: { border: true },
    });
    const bq = merged.mdBlockquote as Record<string, unknown>;
    expect(bq.border).toBe(true);
    expect(bq.borderStart).toBeUndefined();
    expect(bq.noBorder).toBeUndefined();
    expect(bq.secondary).toBe(true);
  });

  test('handles undefined user theme gracefully', () => {
    const merged = mergeRendererTheme(defaultRendererTheme, undefined);
    expect(merged).toEqual(defaultRendererTheme);
  });

  test('adds new slots not present in defaults', () => {
    const userTheme: MdRendererTheme = {
      mdHeading: { fontMono: true, uppercase: true },
    };
    const merged = mergeRendererTheme(defaultRendererTheme, userTheme);
    expect(merged.mdHeading).toEqual({ fontMono: true, uppercase: true });
    expect(merged.mdBlockquote).toEqual(defaultRendererTheme.mdBlockquote);
  });

  test('multiple group conflicts in the same slot are all handled', () => {
    const merged = mergeRendererTheme(defaultRendererTheme, {
      mdBlockquote: { primary: true, border: true },
    });
    const bq = merged.mdBlockquote as Record<string, unknown>;
    expect(bq.primary).toBe(true);
    expect(bq.border).toBe(true);
    expect(bq.secondary).toBeUndefined();
    expect(bq.noBorder).toBeUndefined();
    expect(bq.borderStart).toBeUndefined();
  });
});

describe('mergeRendererTheme — group-aware merge for size/variant/shape', () => {
  test('size group: user sets lg, defaults\' xs is dropped', () => {
    const defaults: MdRendererTheme = { mdCode: { xs: true, secondary: true } };
    const merged = mergeRendererTheme(defaults, { mdCode: { lg: true } });
    const c = merged.mdCode as Record<string, unknown>;
    expect(c.lg).toBe(true);
    expect(c.xs).toBeUndefined();
    expect(c.secondary).toBe(true);
  });

  test('variant group: user sets filled, defaults\' outline is dropped', () => {
    const defaults: MdRendererTheme = { mdBlockquote: { outline: true, secondary: true } };
    const merged = mergeRendererTheme(defaults, { mdBlockquote: { filled: true } });
    const b = merged.mdBlockquote as Record<string, unknown>;
    expect(b.filled).toBe(true);
    expect(b.outline).toBeUndefined();
    expect(b.secondary).toBe(true);
  });

  test('shape group: user sets pill, defaults\' rounded is dropped', () => {
    const defaults: MdRendererTheme = { mdCode: { rounded: true, secondary: true } };
    const merged = mergeRendererTheme(defaults, { mdCode: { pill: true } });
    const c = merged.mdCode as Record<string, unknown>;
    expect(c.pill).toBe(true);
    expect(c.rounded).toBeUndefined();
    expect(c.secondary).toBe(true);
  });

  test('user setting falsy in a group does NOT trigger group-clearing', () => {
    const defaults: MdRendererTheme = { mdCode: { secondary: true } };
    const merged = mergeRendererTheme(defaults, { mdCode: { primary: false } });
    const c = merged.mdCode as Record<string, unknown>;
    expect(c.primary).toBe(false);
    expect(c.secondary).toBe(true);
  });
});

describe('per-renderer override coverage — every plumbed renderer reads its slot', () => {
  test('mdParagraph slot — applies to <Text tag="p">', () => {
    const { container } = render(
      <Md content="some paragraph" rendererTheme={{ mdParagraph: { uppercase: true } }} />
    );
    const p = container.querySelector('p');
    expect(p).toHaveClass('uppercase');
  });

  test('mdText slot — applies when MdText is explicitly mapped to a node', () => {
    const { container } = render(
      <Md
        content="hello"
        rendererTheme={{ mdText: { italic: true } }}
        config={{ nodes: { text: { render: 'MdText' } } }}
      />
    );
    const span = container.querySelector('span');
    expect(span).toHaveClass('italic');
  });

  test('mdHeading slot — applies alongside dynamic level→size mapping', () => {
    const { container } = render(
      <Md content="# Big" rendererTheme={{ mdHeading: { fontMono: true } }} />
    );
    const h1 = container.querySelector('h1');
    expect(h1).toHaveClass('font-mono');
    expect(h1).toHaveAttribute('data-size', 'xl');
  });

  test('mdLink slot — applies to MdLink', () => {
    const { container } = render(
      <Md
        content="[click](https://example.com)"
        rendererTheme={{ mdLink: { uppercase: true } }}
      />
    );
    const a = container.querySelector('a');
    expect(a).toHaveClass('uppercase');
    expect(a).toHaveAttribute('href', 'https://example.com');
  });

  test('mdList slot — applies alongside dynamic decimal/disc', () => {
    const content = ['- one', '- two'].join('\n');
    const { container } = render(
      <Md content={content} rendererTheme={{ mdList: { uppercase: true } }} />
    );
    const ul = container.querySelector('ul');
    expect(ul).toHaveClass('uppercase');
    expect(ul).toHaveClass('list-disc');
  });

  test('mdItem slot — applies to list items', () => {
    const content = ['- one', '- two'].join('\n');
    const { container } = render(
      <Md content={content} rendererTheme={{ mdItem: { fontBold: true } }} />
    );
    const li = container.querySelector('li');
    expect(li).toHaveClass('font-bold');
  });

  test('mdHr slot — applies to MdHr divider', () => {
    const content = ['text', '', '---', '', 'more'].join('\n');
    const { container } = render(
      <Md content={content} rendererTheme={{ mdHr: { lg: true } }} />
    );
    const hr = container.querySelector('[role="separator"]');
    expect(hr).toHaveAttribute('data-size', 'lg');
  });

  test('mdImage slot — applies to MdImage', () => {
    const { container } = render(
      <Md
        content="![alt](https://example.com/x.png)"
        rendererTheme={{ mdImage: { pill: true } }}
      />
    );
    const img = container.querySelector('img');
    expect(img).toHaveClass('rounded-full');
  });

  test('mdDocument slot — applies to top-level Col wrapper', () => {
    const { container } = render(
      <Md content="just text" rendererTheme={{ mdDocument: { itemsCenter: true } }} />
    );
    const col = container.firstChild as HTMLElement;
    expect(col).toHaveClass('items-center');
  });

  // A slot holds boolean props, `className` and `tag` (`SlotPropsOf`), never a `style`: the type has
  // none, and a renderer sets `style` after spreading its slot, so a `style` that reaches a slot
  // anyway (a theme built in JavaScript or read from JSON) does not reach the element. The slot's
  // boolean props and `className` still apply. A style belongs on the node (a `transform` hook, an
  // app's own node attribute), not in the theme.
  test('a style in a slot does not reach the element; the slot\'s boolean props and className still apply', () => {
    const content = [
      '# Heading', '', 'Text with `code` and a [link](/x).', '', '> Quote', '',
      '| Head {% width="40%" %} | Other |', '|---|---|', '| Cell | Cell |', '',
      '```js', 'fence', '```',
    ].join('\n');
    const SLOTS = ['mdDocument', 'mdHeading', 'mdParagraph', 'mdCode', 'mdLink', 'mdBlockquote', 'mdTable', 'mdTh', 'mdFence'] as const;
    // Built by a function, so the slot is no object literal and its `style` gets past the slot type,
    // as it does in a theme written in JavaScript.
    const slotOf = (slot: string, style?: React.CSSProperties) => ({
      success: true,
      className: `slot-${slot}`,
      ...(style ? { style } : {}),
    });
    const themeOf = (style?: React.CSSProperties): MdRendererTheme => ({
      mdDocument: slotOf('mdDocument', style),
      mdHeading: slotOf('mdHeading', style),
      mdParagraph: slotOf('mdParagraph', style),
      mdCode: slotOf('mdCode', style),
      mdLink: slotOf('mdLink', style),
      mdBlockquote: slotOf('mdBlockquote', style),
      mdTable: slotOf('mdTable', style),
      mdTh: slotOf('mdTh', style),
      mdFence: slotOf('mdFence', style),
    });
    /** Each slot's elements (the ones with the slot's class), with their appearance and inline declarations. */
    const slotted = (root: HTMLElement) =>
      Object.fromEntries(
        SLOTS.map((slot) => {
          const elements = [...root.querySelectorAll(`.slot-${slot}`)];
          expect(elements.length).toBeGreaterThan(0);
          return [slot, elements.map((element) => ({ appearance: element.getAttribute('data-appearance'), declarations: declarationsOf(element) }))];
        }),
      );

    for (const MdEntry of [Md, ClientMd]) {
      const { container: without, unmount } = render(<MdEntry content={content} rendererTheme={themeOf()} />);
      const expected = slotted(without);
      unmount();
      for (const elements of Object.values(expected)) {
        for (const { appearance } of elements) expect(appearance).toBe('success');
      }

      const styledRender = render(<MdEntry content={content} rendererTheme={themeOf({ color: 'red', outline: '1px solid red' })} />);
      const withStyle = slotted(styledRender.container);
      expect(withStyle).toEqual(expected);
      for (const elements of Object.values(withStyle)) {
        for (const { declarations } of elements) {
          expect(declarations).not.toHaveProperty('color');
          expect(declarations).not.toHaveProperty('outline');
        }
      }
      expect(withStyle.mdCode.map(({ declarations }) => declarations)).toEqual([{ 'unicode-bidi': 'isolate' }]);
      expect(withStyle.mdTh.map(({ declarations }) => declarations)).toEqual([{ width: '40%' }, {}]);
      styledRender.unmount();
    }
  });
});

describe('RendererThemeContext — direct provider usage (@vaneui/md/client)', () => {
  test('wrapping with RendererThemeContext.Provider works without the rendererTheme prop', () => {
    const { container } = render(
      <RendererThemeContext.Provider
        value={{
          ...defaultRendererTheme,
          mdCode: { primary: true },
        }}
      >
        <ClientMd content="text with `code` here" />
      </RendererThemeContext.Provider>
    );
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'primary');
  });

  test('the rendererTheme prop wins over an outer RendererThemeContext.Provider', () => {
    const { container } = render(
      <RendererThemeContext.Provider
        value={{ ...defaultRendererTheme, mdCode: { primary: true } }}
      >
        <ClientMd
          content="text with `code` here"
          rendererTheme={{ mdCode: { success: true } }}
        />
      </RendererThemeContext.Provider>
    );
    const codeEl = container.querySelector('.font-mono[data-appearance]');
    expect(codeEl).toHaveAttribute('data-appearance', 'success');
  });

  test('a provider value replaces the defaults, as before the split', () => {
    const { container } = render(
      <RendererThemeContext.Provider value={{ mdBlockquote: { borderL: true } }}>
        <ClientMd content="> q" />
      </RendererThemeContext.Provider>
    );
    expect(container.querySelector('[data-appearance="secondary"]')).toBeNull();
  });

  test('MdStream blocks inherit an outer RendererThemeContext.Provider', () => {
    const { container } = render(
      <RendererThemeContext.Provider value={{ ...defaultRendererTheme, mdCode: { primary: true } }}>
        <MdStream content={'# A\n\ntext with `code`'} />
      </RendererThemeContext.Provider>
    );
    expect(container.querySelector('.font-mono[data-appearance]')).toHaveAttribute('data-appearance', 'primary');
  });

  test('the client Md provides its merged theme to custom renderers that read the context', () => {
    const ReadsTheme: React.FC<React.PropsWithChildren> = ({ children }) => {
      const theme = React.useContext(RendererThemeContext);
      return <p data-testid="custom" data-em={String(theme.mdEm?.fontBold)}>{children}</p>;
    };
    render(
      <ClientMd
        content="para"
        rendererTheme={{ mdEm: { fontBold: true } }}
        config={{ components: { MdParagraph: ReadsTheme } }}
      />
    );
    expect(screen.getByTestId('custom')).toHaveAttribute('data-em', 'true');
  });

  test('the client Md provides registry, parser, highlight and sanitize contexts to custom renderers', () => {
    const registry = { Badge: () => null };
    const parser = (raw: string) => ({ raw });
    const highlight = (code: string) => <code>{code}</code>;
    const sanitize = { allowedProtocols: ['https:'] };
    const ReadsContexts: React.FC<React.PropsWithChildren> = ({ children }) => (
      <p
        data-testid="contexts"
        data-registry={String(React.useContext(RegistryContext) === registry)}
        data-parser={String(React.useContext(ParserContext) === parser)}
        data-highlight={String(React.useContext(HighlightContext) === highlight)}
        data-sanitize={String(React.useContext(SanitizeContext) === sanitize)}
      >
        {children}
      </p>
    );
    render(
      <ClientMd
        content="para"
        components={registry}
        parseFrontmatter={parser}
        highlight={highlight}
        sanitize={sanitize}
        config={{ components: { MdParagraph: ReadsContexts } }}
      />
    );
    const el = screen.getByTestId('contexts');
    for (const name of ['registry', 'parser', 'highlight', 'sanitize']) {
      expect(el).toHaveAttribute(`data-${name}`, 'true');
    }
  });

  test('createMd from the client entry inherits an outer RendererThemeContext.Provider', () => {
    const Doc = createClientMd();
    const { container } = render(
      <RendererThemeContext.Provider value={{ ...defaultRendererTheme, mdCode: { primary: true } }}>
        <Doc content="a `x`" />
      </RendererThemeContext.Provider>
    );
    expect(container.querySelector('.font-mono[data-appearance]')).toHaveAttribute('data-appearance', 'primary');
  });
});

describe('main entry <Md> — no React context', () => {
  test('ignores an outer RendererThemeContext.Provider', () => {
    const { container } = render(
      <RendererThemeContext.Provider value={{ ...defaultRendererTheme, mdCode: { primary: true } }}>
        <Md content="text with `code` here" />
      </RendererThemeContext.Provider>
    );
    expect(container.querySelector('.font-mono[data-appearance]')).toHaveAttribute('data-appearance', 'secondary');
  });

  test('shares a theme across instances through a createMd preset instead of a provider', () => {
    const Doc = createMd().use({ rendererTheme: { mdCode: { primary: true } } });
    const { container } = render(<><Doc content="a `x`" /><Doc content="b `y`" /></>);
    const codes = container.querySelectorAll('.font-mono[data-appearance]');
    expect(codes).toHaveLength(2);
    codes.forEach((el) => expect(el).toHaveAttribute('data-appearance', 'primary'));
  });

  test('a built-in renderer used on its own falls back to defaultRendererTheme', () => {
    const { container } = render(<MdCode>solo</MdCode>);
    expect(container.querySelector('.font-mono[data-appearance]')).toHaveAttribute('data-appearance', 'secondary');
  });

  test('a built-in renderer given mdContext uses its theme', () => {
    const mdContext = { theme: { mdCode: { success: true } }, registry: {} };
    const { container } = render(<MdCode mdContext={mdContext}>solo</MdCode>);
    expect(container.querySelector('.font-mono[data-appearance]')).toHaveAttribute('data-appearance', 'success');
  });

  test('custom components never receive the mdContext prop', () => {
    const seen: string[][] = [];
    const Spy: React.FC<React.PropsWithChildren> = (props) => {
      seen.push(Object.keys(props));
      return <p>{props.children}</p>;
    };
    render(<Md content="para" config={{ components: { MdParagraph: Spy } }} />);
    expect(seen.length).toBeGreaterThan(0);
    seen.forEach((keys) => expect(keys).not.toContain('mdContext'));
  });

  test('mdContext never reaches a VaneUI component or the DOM', () => {
    const everyNode = [
      '---', 'bad: [yaml', '---', '',
      '# Title', '', 'Text *em* **strong** ~~s~~ `code` [link](/x "T")  ', 'next line', '',
      '![Alt](/a.png "Img")', '', '> quote', '', '1. one', '2. two', '', '- a', '- b', '', '---', '',
      '| L | C | R |', '|:--|:-:|--:|', '| a | b | c |', '',
      '```ts', 'const a = 1;', '```', '', '```vaneui', 'Card: [broken', '```', '',
      '```vaneui', 'Text: from a fence', '```', '',
      '{% partial file="missing.md" /%}', '', 'Inline {% partial file="missing.md" /%} error.',
    ].join('\n');
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { container } = render(
        <Md
          content={everyNode}
          parseFrontmatter={(raw) => { if (raw.includes('[yaml')) throw new Error('bad'); return {}; }}
          highlight={(code) => <pre>{code}</pre>}
        />
      );
      expect(container.querySelector('[mdcontext], [mdContext]')).toBeNull();
      expect(errors.mock.calls.filter((call) => call.join(' ').includes('mdContext'))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });

  test('the leak check above would catch a leaked mdContext (sanity check)', () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // React warns once per prop name, so the DOM element and the VaneUI component each get their own name.
      render(<><MdInline {...({ leakedInline: { theme: {} } } as object)}>x</MdInline><MdBlockquote {...({ leakedCard: { theme: {} } } as object)}>y</MdBlockquote></>);
      const warned = (name: string) => errors.mock.calls.some((call) => call.join(' ').includes(name));
      expect([warned('leakedInline'), warned('leakedCard')]).toEqual([true, true]);
    } finally {
      errors.mockRestore();
    }
  });

  test('a vaneui fence parse error uses the mdError slot of the rendererTheme', () => {
    const { container } = render(
      <Md
        content={'```vaneui\nCard: [broken\n```'}
        parseFrontmatter={() => { throw new Error('bad spec'); }}
        rendererTheme={{ mdError: { warning: true } }}
      />
    );
    const errorCard = Array.from(container.querySelectorAll('.vane-card')).find((el) => el.textContent?.includes('Error:'));
    expect(errorCard).toHaveAttribute('data-appearance', 'warning');
  });

  test('keeps renderer component types stable across re-renders (no remount)', () => {
    const { container, rerender } = render(<Md content="> quote" rendererTheme={{ mdBlockquote: { primary: true } }} />);
    const before = container.querySelector('[data-appearance]');
    rerender(<Md content="> quote" rendererTheme={{ mdBlockquote: { primary: true } }} />);
    expect(container.querySelector('[data-appearance]')).toBe(before);
  });
});

describe('Override every default in defaultRendererTheme — exhaustive', () => {
  // ── mdBlockquote.secondary (appearance) ─────────────────────────────────────
  test('mdBlockquote.secondary → replace with success', () => {
    const { container } = render(
      <Md content="> q" rendererTheme={{ mdBlockquote: { success: true } }} />
    );
    const card = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(card).toHaveAttribute('data-appearance', 'success');
  });

  test('mdBlockquote.secondary → replace with inherit (vaneui omits data-appearance for inherit)', () => {
    const { container } = render(
      <Md content="> q" rendererTheme={{ mdBlockquote: { inheritAppearance: true } }} />
    );
    const card = container.querySelector('.border-s-\\[length\\:var\\(--bw\\)\\]');
    expect(card).toBeTruthy();
    expect(card).not.toHaveAttribute('data-appearance', 'secondary');
  });

  // ── mdBlockquote.noBorder + borderStart (border) ────────────────────────────────
  test('mdBlockquote.noBorder/borderStart → replace with full border', () => {
    const { container } = render(
      <Md content="> q" rendererTheme={{ mdBlockquote: { border: true } }} />
    );
    const card = container.querySelector('.vane-card');
    expect(card).toHaveClass('border-[length:var(--bw)]');
    expect(card).not.toHaveClass('border-s-[length:var(--bw)]');
  });

  test('mdBlockquote.borderStart → replace with borderR (different side, same group)', () => {
    const { container } = render(
      <Md content="> q" rendererTheme={{ mdBlockquote: { borderR: true } }} />
    );
    const card = container.querySelector('.vane-card');
    expect(card).toHaveClass('border-r-[length:var(--bw)]');
    expect(card).not.toHaveClass('border-s-[length:var(--bw)]');
  });

  // ── mdCode.secondary (appearance) ───────────────────────────────────────────
  test('mdCode.secondary → replace with primary', () => {
    const { container } = render(
      <Md content="`x`" rendererTheme={{ mdCode: { primary: true } }} />
    );
    const code = container.querySelector('.font-mono[data-appearance]');
    expect(code).toHaveAttribute('data-appearance', 'primary');
  });

  test('mdCode.secondary → replace with inherit (vaneui omits data-appearance for inherit)', () => {
    const { container } = render(
      <Md content="`x`" rendererTheme={{ mdCode: { inheritAppearance: true } }} />
    );
    const codeWithSecondary = container.querySelector('.font-mono[data-appearance="secondary"]');
    expect(codeWithSecondary).toBeNull();
    expect(container.querySelector('.font-mono')).toBeTruthy();
  });

  // ── mdEm.italic (fontStyle) ─────────────────────────────────────────────────
  test('mdEm.italic → replace with notItalic (same fontStyle group)', () => {
    const { container } = render(
      <Md content="*emph*" rendererTheme={{ mdEm: { notItalic: true } }} />
    );
    const em = container.querySelector('em');
    expect(em).toHaveClass('not-italic');
    expect(em).not.toHaveClass('italic');
  });

  test('mdEm.italic → disable explicitly with italic:false', () => {
    const { container } = render(
      <Md content="*emph*" rendererTheme={{ mdEm: { italic: false } }} />
    );
    const em = container.querySelector('em');
    expect(em).not.toHaveClass('italic');
  });

  // ── mdStrong.bold (fontWeight) ──────────────────────────────────────────────
  test('mdStrong.bold → replace with light (same fontWeight group)', () => {
    const { container } = render(
      <Md content="**word**" rendererTheme={{ mdStrong: { fontLight: true } }} />
    );
    const strong = container.querySelector('strong');
    expect(strong).toHaveClass('font-light');
    expect(strong).not.toHaveClass('font-bold');
  });

  test('mdStrong.bold → replace with semibold (same fontWeight group)', () => {
    const { container } = render(
      <Md content="**word**" rendererTheme={{ mdStrong: { fontSemibold: true } }} />
    );
    const strong = container.querySelector('strong');
    expect(strong).toHaveClass('font-semibold');
    expect(strong).not.toHaveClass('font-bold');
  });

  test('mdStrong.bold → disable explicitly with bold:false', () => {
    const { container } = render(
      <Md content="**word**" rendererTheme={{ mdStrong: { fontBold: false } }} />
    );
    const strong = container.querySelector('strong');
    expect(strong).not.toHaveClass('font-bold');
  });

  // ── mdS.lineThrough (textDecoration) ────────────────────────────────────────
  test('mdS.lineThrough → replace with underline (same textDecoration group)', () => {
    const { container } = render(
      <Md content="~~word~~" rendererTheme={{ mdS: { underline: true } }} />
    );
    const s = container.querySelector('s');
    expect(s).toHaveClass('underline');
    expect(s).not.toHaveClass('line-through');
  });

  test('mdS.lineThrough → replace with overline (same textDecoration group)', () => {
    const { container } = render(
      <Md content="~~word~~" rendererTheme={{ mdS: { overline: true } }} />
    );
    const s = container.querySelector('s');
    expect(s).toHaveClass('overline');
    expect(s).not.toHaveClass('line-through');
  });

  test('mdS.lineThrough → disable explicitly with lineThrough:false', () => {
    const { container } = render(
      <Md content="~~word~~" rendererTheme={{ mdS: { lineThrough: false } }} />
    );
    const s = container.querySelector('s');
    expect(s).not.toHaveClass('line-through');
  });

  // ── mdError.danger (appearance) ─────────────────────────────────────────────
  test('mdError.danger → replace with warning (appearance group)', () => {
    const content = '---\n: : : :\n  bad\n---\n\nbody';
    const malformedParser = (raw: string) => {
      void raw;
      throw new Error('test parse error');
    };
    const { container } = render(
      <Md
        content={content}
        parseFrontmatter={malformedParser}
        rendererTheme={{ mdError: { warning: true } }}
      />
    );
    const errorCard = Array.from(container.querySelectorAll('.vane-card')).find((el) =>
      el.textContent?.includes('Error:')
    );
    expect(errorCard).toHaveAttribute('data-appearance', 'warning');
  });

  test('mdError.danger renders by default', () => {
    const content = ['---', 'broken', '---', '', 'body'].join('\n');
    const malformedParser = (raw: string) => {
      void raw;
      throw new Error('test parse error');
    };
    const { container } = render(
      <Md content={content} parseFrontmatter={malformedParser} />
    );
    const errorCard = Array.from(container.querySelectorAll('.vane-card')).find((el) =>
      el.textContent?.includes('Error:')
    );
    expect(errorCard).toHaveAttribute('data-appearance', 'danger');
  });

  // ── mdErrorInline.danger (appearance) — errors inside a paragraph or heading ─
  const findInlineError = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('span')).find(
      (el) => el.firstElementChild?.textContent === 'Error:'
    );
  const inlineErrorContent = 'Text {% partial file="missing.md" /%} here.';

  test('mdErrorInline.danger renders by default on a phrasing <span>', () => {
    const { container } = render(<Md content={inlineErrorContent} />);
    const error = findInlineError(container);
    expect(error).toHaveAttribute('data-appearance', 'danger');
    expect(error?.closest('p')).not.toBeNull();
  });

  test('mdErrorInline.danger → replace with warning (appearance group)', () => {
    const { container } = render(
      <Md content={inlineErrorContent} rendererTheme={{ mdErrorInline: { warning: true, className: 'inline-error' } }} />
    );
    const error = findInlineError(container);
    expect(error).toHaveAttribute('data-appearance', 'warning');
    expect(error).toHaveClass('inline-error');
  });

  test('mdError (block card) props never reach the inline error span', () => {
    const { container } = render(
      <Md content={inlineErrorContent} rendererTheme={{ mdError: { warning: true, className: 'card-only' } }} />
    );
    const error = findInlineError(container);
    expect(error).toHaveAttribute('data-appearance', 'danger');
    expect(error).not.toHaveClass('card-only');
    expect(error?.tagName).toBe('SPAN');
  });

  // ── mdTable — Col scroll wrapper + Table slot ──────────────────────────────
  test('mdTable wraps the Table in an overflow-x-auto scroll container', () => {
    const content = ['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n');
    const { container } = render(<Md content={content} />);
    const table = container.querySelector('table');
    expect(table).toHaveClass('vane-table');
    expect(table?.parentElement).toHaveClass('overflow-x-auto');
  });

  test('mdTable slot props apply to the <table>', () => {
    const content = ['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n');
    const { container } = render(
      <Md content={content} rendererTheme={{ mdTable: { lg: true } }} />
    );
    expect(container.querySelector('table')).toHaveAttribute('data-size', 'lg');
  });
});

describe('Md instances — rendererTheme isolation', () => {
  test('two <Md> with different rendererTheme do not leak into each other', () => {
    const { container } = render(
      <>
        <div data-testid="instance-a">
          <Md
            content="text with `code` inside"
            rendererTheme={{ mdCode: { success: true } }}
          />
        </div>
        <div data-testid="instance-b">
          <Md
            content="text with `code` inside"
            rendererTheme={{ mdCode: { danger: true } }}
          />
        </div>
      </>
    );
    const a = container.querySelector('[data-testid="instance-a"] .font-mono[data-appearance]');
    const b = container.querySelector('[data-testid="instance-b"] .font-mono[data-appearance]');
    expect(a).toHaveAttribute('data-appearance', 'success');
    expect(b).toHaveAttribute('data-appearance', 'danger');
  });
});

// A built-in renderer element that a tag's `transform` or a `transform` hook puts in an attribute
// value (`React.createElement(MdCode, {content: "x"})` in an app tag's attribute), which an app's own
// component then shows. Only elements Markdoc creates for a built-in renderer get `mdContext`; one
// rendered anywhere else renders with `defaultRendererTheme`, no highlight and no fence parser. In
// 1.7.0 Markdoc's renderer copied such an element, so it rendered as the renderer does on its own:
// with `rendererTheme: {mdCode: {primary: true}}` the document's own inline code was primary and the
// code in the attribute `data-appearance="secondary"`. The renderer that makes such elements again
// (for elements built while `<Md>` renders, and with several children) made them through the
// document's own `createElement`, which gave them the document's `mdContext`, so that code turned
// primary. The decision is to keep 1.7.0's behaviour: the element renders exactly as it does on its
// own, outside `<Md>`, through `<Md>`, the client `Md` (prop and provider) and `MdStream`, client and
// server markup, with one child and with several (a built-in renderer among them), with no React
// warning (no key warning for several children). The document's own nodes take the theme, which
// shows the theme was in effect.

describe('a built-in renderer element in an attribute value renders as on its own, without the document\'s mdContext', () => {
  failOnConsoleError();

  /** An app component that shows its `node` attribute. */
  const Show: React.FC<{ node?: React.ReactNode }> = ({ node }) => <div data-show="">{node}</div>;

  /** An app component that shows its `label` prop. */
  const Labelled: React.FC<{ label?: React.ReactNode }> = ({ label }) => <span data-labelled="">{label}</span>;

  /** The document's theme: inline code, a quote and a code block each look different under it. */
  const theme: MdRendererTheme = { mdCode: { primary: true }, mdBlockquote: { primary: true }, mdFence: { success: true } };

  /** A highlighter that marks what it highlights: only a code block given the document's mdContext uses it. */
  const highlight = (code: string) => <pre data-highlighted="">{code}</pre>;

  /** `React.createElement` for a renderer, with the props Markdoc would give it. */
  const el = (type: unknown, props: Record<string, unknown> | null, ...children: React.ReactNode[]) =>
    React.createElement(type as React.ElementType, props, ...children);

  const ELEMENTS: Array<[name: string, build: () => React.ReactNode]> = [
    ['inline code (MdCode) with its content', () => el(MdCode, { content: 'x' })],
    ['inline code (MdCode) with several children', () => el(MdCode, null, 'one ', React.createElement('em', null, 'two'), ' three')],
    ['a quote (MdBlockquote) with one child', () => el(MdBlockquote, null, 'Quoted.')],
    [
      'a quote (MdBlockquote) with several children, inline code among them',
      () => el(MdBlockquote, null, 'Quoted ', el(MdCode, { content: 'x' }), ' text.'),
    ],
    ['a code block (MdFence)', () => el(MdFence, { content: 'let a = 1;\n', language: 'js' })],
    // The same renderers one level down, where the renderer walks too.
    ['inline code among the children of a span', () => React.createElement('span', null, 'Before ', el(MdCode, { content: 'x' }), ' after')],
    ["inline code as another prop than children: the label of an app component's element", () => React.createElement(Labelled, { label: el(MdCode, { content: 'x' }) })],
    [
      'inline code and a quote in a list',
      () => [el(MdCode, { key: 'code', content: 'x' }), ' and ', el(MdBlockquote, { key: 'quote' }, 'Quoted.')],
    ],
  ];

  /** The document: its own inline code, quote and code block, then the app tag, then a last paragraph. */
  const content = 'Inline `own` code.\n\n> Own quote.\n\n```js\nown();\n```\n\n{% show /%}\n\nThe end.';

  /** The two ways the element gets into the attribute, each with the element built before `<Md>` renders and while it renders. */
  const WAYS: Array<[name: string, props: (build: () => React.ReactNode) => Partial<MdProps>]> = [
    ["a tag's transform, the element built before <Md> renders", (build) => {
      const element = build();
      return { config: { components: { Show }, tags: { show: { render: 'Show', selfClosing: true, transform: () => new Markdoc.Tag('Show', { node: element }, []) } } } };
    }],
    ["a tag's transform, the element built while <Md> renders", (build) => ({
      config: { components: { Show }, tags: { show: { render: 'Show', selfClosing: true, transform: () => new Markdoc.Tag('Show', { node: build() }, []) } } },
    })],
    ['a transform hook, the element built before <Md> renders', (build) => {
      const element = build();
      const transform: MdTransform = (tree) => {
        if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) tree.children.splice(-1, 0, new Markdoc.Tag('Show', { node: element }, []));
        return tree;
      };
      return { config: { components: { Show } }, transform };
    }],
    ['a transform hook, the element built while <Md> renders', (build) => {
      const transform: MdTransform = (tree) => {
        if (!Array.isArray(tree) && Markdoc.Tag.isTag(tree)) tree.children.splice(-1, 0, new Markdoc.Tag('Show', { node: build() }, []));
        return tree;
      };
      return { config: { components: { Show } }, transform };
    }],
  ];

  /** The documents: `<Md>`, the client `Md` and `MdStream`, the theme given as the prop, and under a provider for the client ones. */
  const RENDERS: Array<[name: string, renderDoc: (props: MdProps) => React.ReactElement]> = [
    ['<Md> with the rendererTheme prop', (props) => <Md {...props} rendererTheme={theme} />],
    ['the client Md with the rendererTheme prop', (props) => <ClientMd {...props} rendererTheme={theme} />],
    [
      'the client Md under a RendererThemeContext provider',
      (props) => (
        <RendererThemeContext.Provider value={mergeRendererTheme(defaultRendererTheme, theme)}>
          <ClientMd {...props} />
        </RendererThemeContext.Provider>
      ),
    ],
    ['MdStream with the rendererTheme prop', (props) => <MdStream {...props} rendererTheme={theme} />],
    [
      'MdStream under a RendererThemeContext provider',
      (props) => (
        <RendererThemeContext.Provider value={mergeRendererTheme(defaultRendererTheme, theme)}>
          <MdStream {...props} />
        </RendererThemeContext.Provider>
      ),
    ],
  ];

  /** The document's own nodes take its theme and highlighter: the theme is in effect. */
  const expectDocumentThemed = (root: Element) => {
    const own = [...root.querySelectorAll('.font-mono[data-appearance]')].find((element) => element.textContent === 'own');
    expect(own).toHaveAttribute('data-appearance', 'primary');
    const quote = [...root.querySelectorAll('.vane-card')].find((element) => element.textContent === 'Own quote.' && !element.closest('[data-show]'));
    expect(quote).toHaveAttribute('data-appearance', 'primary');
    const ownCode = [...root.querySelectorAll('[data-highlighted]')].filter((element) => !element.closest('[data-show]')).map((element) => element.textContent);
    expect(ownCode).toEqual(['own();\n']);
    expect(root.textContent).toContain('The end.');
  };

  /** How what `build` makes renders on its own, outside `<Md>`, in a client render. */
  const alone = (build: () => React.ReactNode) => {
    const { container, unmount } = render(<>{build()}</>);
    const html = container.innerHTML;
    unmount();
    return html;
  };

  describe.each(ELEMENTS)('%s', (_element, build) => {
    test.each(WAYS)('in an app tag\'s attribute through %s: renders as on its own, client and server markup, with no React warning', (_way, propsOf) => {
      const props = { content, highlight, ...propsOf(build) } as MdProps;
      const expected = alone(build);
      const expectedServer = renderToStaticMarkup(<>{build()}</>);
      for (const [renderName, renderDoc] of RENDERS) {
        const { container, unmount } = render(renderDoc(props));
        expectDocumentThemed(container);
        expect([renderName, container.querySelector('[data-show]')?.innerHTML]).toEqual([renderName, expected]);
        unmount();
        const html = renderToStaticMarkup(renderDoc(props));
        expect([renderName, html.includes(`<div data-show="">${expectedServer}</div>`)]).toEqual([renderName, true]);
      }
    });
  });

  test.each([
    [ELEMENTS[0][0], WAYS[0][0], ELEMENTS[0][1], WAYS[0][1]],
    [ELEMENTS[3][0], WAYS[3][0], ELEMENTS[3][1], WAYS[3][1]],
  ] as const)('%s, streamed to MdStream one character at a time through %s: renders as on its own at every step it shows, and it ends equal to <Md>', (_element, _way, build, propsOf) => {
    const expected = alone(build);
    const props = { highlight, rendererTheme: theme, ...propsOf(build) } as MdProps;
    const { container, rerender } = render(<MdStream {...props} content="" />);
    // Each step that shows the element and differs, with the appearances it shows (the package defaults: secondary).
    const wrong: Array<[number, string[]]> = [];
    for (let end = 1; end <= content.length; end += 1) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      const shown = container.querySelector('[data-show]');
      if (shown && shown.innerHTML !== expected) {
        wrong.push([end, [...shown.querySelectorAll('[data-appearance]')].map((element) => element.getAttribute('data-appearance') ?? '')]);
      }
    }
    expect(wrong).toEqual([]);
    expect(container.querySelector('[data-show]')?.innerHTML).toBe(expected);
    const reference = render(<Md {...props} content={content} />);
    expect(sameDom(container, reference.container)).toBe(true);
  });

  test('inline code in the attribute keeps the package default appearance, secondary, where the document\'s own is primary', () => {
    const [, propsOf] = WAYS[0];
    const props = { content, ...propsOf(() => el(MdCode, { content: 'x' })) } as MdProps;
    for (const [renderName, renderDoc] of RENDERS) {
      const { container, unmount } = render(renderDoc(props));
      const shown = container.querySelector('[data-show] .font-mono[data-appearance]');
      expect([renderName, shown?.textContent, shown?.getAttribute('data-appearance')]).toEqual([renderName, 'x', 'secondary']);
      unmount();
    }
  });
});
