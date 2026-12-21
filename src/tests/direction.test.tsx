import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import postcss, { type Rule } from 'postcss';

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
import { MdCode } from '../components/text/MdCode';
import { Md as ClientMd, RendererThemeContext } from '../client';
import { createMd } from '../createMd';
import { MdStream } from '../stream';
import { prismHighlighter } from '../prism';
import { shikiHighlighter } from '../shiki';
import { parseYamlFrontmatter } from '../yaml';
import { defaultRegistry } from '../registry';
import Markdoc, { type Config, type Node } from '@markdoc/markdoc';
import { defaultNodesConfig } from '../config/default-config';
import { visit, type MdTransform } from '../transform';
import type { MdProps } from '../types';
import { alignClass } from './textAlign';
import {
  browserStyleDeclarations,
  declarationsOf,
  indexedStyleKeys,
  indexedStyles,
  STYLES_NOT_A_MAP,
  styleHook,
} from './styleProps';

// Code reads left to right in every language. In a right-to-left document the code inherits
// `direction: rtl`, and the bidi algorithm then moves the punctuation at the ends of a line:
// `foo(1, 2);` shows as `;foo(1, 2)`. Every place md renders code sets `dir="ltr"` on the element
// around it. A code block's box is a block, so `dir="ltr"` sets the direction of its lines.
// Inline code also needs `unicode-bidi: isolate` as an inline style on the element itself. The
// browser's own `[dir]` rule would isolate it, but since @vaneui/ui 1.14.0 the library's stylesheet
// sets `unicode-bidi: plaintext` on `.vane-code` (read from the installed stylesheet below). That
// rule wins over the browser's, and with `plaintext` the code takes its direction from its first
// strong letter and ignores `dir`: `"مرحبا" + name` then reads `name + "مرحبا"`. Only an inline
// style beats the rule. The `dir` attribute and the inline style are what a browser reads; jsdom
// has no layout and loads no stylesheet, so the glyph order itself needs a browser check.

const RTL_DOC = 'نص عربي مع `foo(1, 2);` في السطر.';
const fence = (language: string, body = 'const x = foo(1, 2);') => ['```' + language, body, '```'].join('\n');

// Inline code whose first strong letter is right to left, and ordinary code.
const RTL_CODE = '"مرحبا" + name';
const HEBREW_CODE = '"שלום" + name';
const LTR_CODE = 'foo(1, 2);';
const PARTIALS = { config: { partials: { code: `كود \`${RTL_CODE}\`` } } };

/** Inline code: every `code` element outside a code block. */
const inlineCode = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('code')].filter((code) => !code.closest('pre'));

/** What a browser reads to lay out inline code: its base direction and its inline `unicode-bidi`. */
const bidiOf = (code: HTMLElement) => ({
  code: code.textContent,
  dir: code.getAttribute('dir'),
  unicodeBidi: code.style.getPropertyValue('unicode-bidi'),
});

/** Each element is left to right and isolated from the text around it, whatever its first letter. */
const expectIsolatedLtr = (codes: HTMLElement[]) =>
  expect(codes.map(bidiOf)).toEqual(codes.map((code) => ({ code: code.textContent, dir: 'ltr', unicodeBidi: 'isolate' })));

const renderRtl = (ui: React.ReactElement) => {
  const host = document.createElement('div');
  host.setAttribute('dir', 'rtl');
  document.body.appendChild(host);
  return render(ui, { container: host });
};

/** The direction an element gets from the nearest `dir` attribute, as the browser resolves it. */
const direction = (element: Element | null): string | null =>
  element?.closest('[dir]')?.getAttribute('dir') ?? null;

const highlighters: Array<[string, React.ComponentProps<typeof Md>]> = [
  ['no highlighter', { content: fence('js') }],
  ['prismHighlighter', { content: fence('js'), highlight: prismHighlighter() }],
  ['shikiHighlighter, a loaded language', { content: fence('ts'), highlight: shikiHighlighter({ langs: [], themes: [] }) }],
  ['shikiHighlighter, a language it has not loaded', { content: fence('rust'), highlight: shikiHighlighter({ langs: [], themes: [] }) }],
  ['a custom highlight function', { content: fence('js'), highlight: (code) => <pre className="custom">{code}</pre> }],
  ['a vaneui fence without a parser', { content: fence('vaneui', 'Text: x') }],
  ['the code under a vaneui fence that does not parse', { content: fence('vaneui', 'Text: [a'), parseFrontmatter: parseYamlFrontmatter }],
];

describe('code in a right-to-left document', () => {
  test('inline code reads left to right', () => {
    const { container } = renderRtl(<Md content={RTL_DOC} />);
    const code = container.querySelector('p code');
    expect(code).toHaveTextContent('foo(1, 2);');
    expectIsolatedLtr(inlineCode(container));
  });

  test('inline code in a heading, a list item, a table cell and a quote reads left to right', () => {
    const content = ['# عنوان `a > b;`', '', '- بند `x();`', '', '| عمود |', '|---|', '| `y();` |', '', '> اقتباس `z();`'].join('\n');
    const { container } = renderRtl(<Md content={content} />);
    const codes = [...container.querySelectorAll('code')];
    expect(codes).toHaveLength(4);
    expectIsolatedLtr(inlineCode(container));
  });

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

// Inline code that starts with an Arabic or Hebrew word reads as written, left to right, wherever
// md renders it: `"مرحبا" + name` keeps `name` on the right of the Arabic word. With the library's
// `unicode-bidi: plaintext` and `dir="ltr"` alone it read `name + "مرحبا"`.
const INLINE_CODE: Array<[string, string, string[]]> = [
  ['a paragraph', `نص \`${RTL_CODE}\` و \`${LTR_CODE}\` نص.`, [RTL_CODE, LTR_CODE]],
  ['a heading', `## عنوان \`${RTL_CODE}\``, [RTL_CODE]],
  ['a list item and a nested list item', `- بند \`${HEBREW_CODE}\`\n  - بند \`${RTL_CODE}\``, [HEBREW_CODE, RTL_CODE]],
  ['a table header and a table cell', `| \`${RTL_CODE}\` |\n|---|\n| \`${HEBREW_CODE}\` |`, [RTL_CODE, HEBREW_CODE]],
  ['a quote', `> اقتباس \`${RTL_CODE}\``, [RTL_CODE]],
  ['link text', `[رابط \`${RTL_CODE}\`](/x)`, [RTL_CODE]],
  ['strong, emphasized and struck-through text', `**غامق \`${RTL_CODE}\`** *مائل \`${RTL_CODE}\`* ~~محذوف \`${RTL_CODE}\`~~`, [RTL_CODE, RTL_CODE, RTL_CODE]],
  ['a partial used inline', 'نص {% partial file="code" /%} نص', [RTL_CODE]],
  ['a partial on a line of its own', '{% partial file="code" /%}', [RTL_CODE]],
];

const RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

describe.each(RENDERERS)('inline code is left to right and isolated in a right-to-left document: %s', (_name, renderMd) => {
  test.each(INLINE_CODE)('in %s', (_context, content, expected) => {
    const { container } = renderRtl(renderMd({ content, ...PARTIALS }));
    const codes = inlineCode(container);
    expect(codes.map((code) => code.textContent)).toEqual(expected);
    expectIsolatedLtr(codes);
  });
});

describe('inline code is left to right and isolated: other paths', () => {
  test.each(INLINE_CODE)('in the server markup of %s', (_context, content, expected) => {
    // A Server Component sends this HTML; the browser reads the attribute and the style from it.
    const host = document.createElement('div');
    host.setAttribute('dir', 'rtl');
    host.innerHTML = renderToStaticMarkup(<Md content={content} {...PARTIALS} />);
    const codes = inlineCode(host);
    expect(codes.map((code) => code.textContent)).toEqual(expected);
    expectIsolatedLtr(codes);
  });

  test('in a left-to-right document too: code that starts with an Arabic word keeps its written order', () => {
    // `plaintext` would make the code right to left inside an English sentence as well.
    const { container } = render(<Md content={`Call \`${RTL_CODE}\` or \`${LTR_CODE}\` here.`} />);
    const codes = inlineCode(container);
    expect(codes).toHaveLength(2);
    expectIsolatedLtr(codes);
  });

  test('MdCode rendered on its own, outside <Md>', () => {
    const { container } = renderRtl(<MdCode>{RTL_CODE}</MdCode>);
    const codes = inlineCode(container);
    expect(codes).toHaveLength(1);
    expectIsolatedLtr(codes);
  });

  test('MdStream keeps every inline code isolated left to right at every step of a stream, and ends equal to <Md>', () => {
    const content = INLINE_CODE.map(([, markdown]) => markdown).join('\n\n');
    const { container, rerender } = renderRtl(<MdStream content="" {...PARTIALS} />);
    for (let end = 1; end <= content.length; end += 1) {
      rerender(<MdStream content={content.slice(0, end)} {...PARTIALS} />);
      expectIsolatedLtr(inlineCode(container));
    }
    expect(inlineCode(container).map((code) => code.textContent)).toEqual(INLINE_CODE.flatMap(([, , expected]) => expected));
    const expected = renderRtl(<Md content={content} {...PARTIALS} />).container;
    expect(container.innerHTML).toBe(expected.innerHTML);
  });
});

describe('a theme slot or an attribute does not drop the isolation of inline code', () => {
  const CONTENT = `نص \`${RTL_CODE}\` نص`;

  /** The element that holds the code text, whatever tag renders it. */
  const codeElements = (root: ParentNode): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>('*')].filter((el) => el.textContent === RTL_CODE && el.children.length === 0);

  test.each<[string, NonNullable<MdProps['rendererTheme']>]>([
    ['an appearance, a wrapping prop and a class', { mdCode: { primary: true, whitespaceNowrap: true, className: 'mine' } }],
    ['another tag', { mdCode: { tag: 'span' } }],
  ])('rendererTheme.mdCode with %s', (_name, rendererTheme) => {
    const { container } = renderRtl(<Md content={CONTENT} rendererTheme={rendererTheme} />);
    const codes = codeElements(container);
    expect(codes).toHaveLength(1);
    expectIsolatedLtr(codes);
  });

  test('a RendererThemeContext provider that replaces every default (client <Md>)', () => {
    const { container } = renderRtl(
      <RendererThemeContext.Provider value={{ mdCode: { primary: true } }}>
        <ClientMd content={CONTENT} />
      </RendererThemeContext.Provider>,
    );
    const codes = inlineCode(container);
    expect(codes).toHaveLength(1);
    expectIsolatedLtr(codes);
  });

  test('a preset with an mdCode slot (createMd)', () => {
    const Doc = createMd().use({ rendererTheme: { mdCode: { success: true } } });
    const { container } = renderRtl(<Doc content={CONTENT} />);
    const codes = inlineCode(container);
    expect(codes).toHaveLength(1);
    expectIsolatedLtr(codes);
  });

  // A transform hook can give the code tag attributes of its own, a style among them. The code
  // keeps that style and stays isolated.
  const colorCode: MdTransform = (tree) => {
    visit(tree, 'MdCode', (tag) => {
      tag.attributes.style = { color: 'rebeccapurple' };
    });
    return tree;
  };

  test.each<[string, (props: MdProps) => React.ReactElement]>([
    ['<Md>', (props) => <Md {...props} />],
    ['MdStream', (props) => <MdStream {...props} />],
  ])('a style a transform hook gives the code: %s', (_name, renderMd) => {
    const { container } = renderRtl(renderMd({ content: CONTENT, transform: colorCode }));
    const codes = inlineCode(container);
    expect(codes).toHaveLength(1);
    expect(codes[0].style.getPropertyValue('color')).toBe('rebeccapurple');
    expectIsolatedLtr(codes);
  });
});

// A `style` reaches inline code from a `transform` hook or from an app's own `code` node. The code
// keeps a map of CSS properties, with its isolation after it, and drops anything else (see
// styleProps.ts): a string or a number made React throw, and a list wrote `0:color: red` into the
// server markup and threw in a browser's client render, so the document rendered nothing.
describe('a style on inline code that is not a map is dropped, and the document renders', () => {
  browserStyleDeclarations();

  const CONTENT = `قبل \`${RTL_CODE}\` بعد`;

  /** An app's own `code` node, whose transform gives the code a style. */
  const styledCodeNode = (style: unknown) => ({
    ...defaultNodesConfig.code!,
    transform: (node: Node, config: Config) =>
      new Markdoc.Tag('MdCode', { ...node.transformAttributes(config), style }, []),
  });

  const PATHS: Array<[string, (style: unknown) => Partial<MdProps>]> = [
    ['a transform hook', (style) => ({ transform: styleHook(style, 'MdCode') })],
    ["an app's own code node", (style) => ({ config: { nodes: { code: styledCodeNode(style) } } })],
  ];

  const SERVER_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
    ['<Md>', (props) => <Md {...props} />],
    ['MdStream', (props) => <MdStream {...props} />],
  ];

  /** The text around the code is there, and the one inline code reads left to right, isolated. */
  const expectRendered = (root: ParentNode): HTMLElement => {
    expect(root.textContent).toContain('قبل');
    expect(root.textContent).toContain('بعد');
    const codes = inlineCode(root);
    expect(codes.map((code) => code.textContent)).toEqual([RTL_CODE]);
    expectIsolatedLtr(codes);
    return codes[0];
  };

  /** Server markup, read back the way a browser reads it under a right-to-left host. */
  const serverRender = (element: React.ReactElement): HTMLElement => {
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(element);
    }).not.toThrow();
    expect(indexedStyles(html)).toEqual([]);
    const host = document.createElement('div');
    host.setAttribute('dir', 'rtl');
    host.innerHTML = html;
    return host;
  };

  describe.each(PATHS)('given through %s', (_path, styleProps) => {
    describe.each(RENDERERS)('%s', (_name, renderMd) => {
      test.each(STYLES_NOT_A_MAP)('%s: dropped; the code keeps its isolation alone', (_kind, style) => {
        const { container } = renderRtl(renderMd({ content: CONTENT, ...styleProps(style) }));
        const code = expectRendered(container);
        expect(declarationsOf(code)).toEqual({ 'unicode-bidi': 'isolate' });
        expect(indexedStyleKeys(code)).toEqual([]);
      });

      test('a map: kept, and its own `unicode-bidi` gives way to the isolation', () => {
        const style = { color: 'rebeccapurple', unicodeBidi: 'plaintext' };
        const { container } = renderRtl(renderMd({ content: CONTENT, ...styleProps(style) }));
        const code = expectRendered(container);
        expect(declarationsOf(code)).toEqual({ color: 'rebeccapurple', 'unicode-bidi': 'isolate' });
        expect(indexedStyleKeys(code)).toEqual([]);
      });
    });

    describe.each(SERVER_RENDERERS)('server markup of %s', (_name, renderMd) => {
      test.each(STYLES_NOT_A_MAP)('%s: dropped; the code keeps its isolation alone', (_kind, style) => {
        const code = expectRendered(serverRender(renderMd({ content: CONTENT, ...styleProps(style) })));
        expect(code.getAttribute('style')).toMatch(/^unicode-bidi:\s*isolate;?$/);
        expect(declarationsOf(code)).toEqual({ 'unicode-bidi': 'isolate' });
      });

      test('a map: kept, with the isolation after it', () => {
        const style = { color: 'rebeccapurple', unicodeBidi: 'plaintext' };
        const code = expectRendered(serverRender(renderMd({ content: CONTENT, ...styleProps(style) })));
        expect(declarationsOf(code)).toEqual({ color: 'rebeccapurple', 'unicode-bidi': 'isolate' });
      });
    });
  });

  test('MdStream, one character at a time, with a list as the style: every step renders the code isolated, and it ends equal to <Md>', () => {
    const content = INLINE_CODE.map(([, markdown]) => markdown).join('\n\n');
    const props = { transform: styleHook(['color: red'], 'MdCode'), ...PARTIALS };
    const { container, rerender } = renderRtl(<MdStream content="" {...props} />);
    for (let end = 1; end <= content.length; end += 1) {
      rerender(<MdStream content={content.slice(0, end)} {...props} />);
      const codes = inlineCode(container);
      expectIsolatedLtr(codes);
      for (const code of codes) expect(declarationsOf(code)).toEqual({ 'unicode-bidi': 'isolate' });
    }
    expect(inlineCode(container).map((code) => code.textContent)).toEqual(INLINE_CODE.flatMap(([, , expected]) => expected));
    const expected = renderRtl(<Md content={content} {...props} />).container;
    expect(container.innerHTML).toBe(expected.innerHTML);
  });

  test('MdCode rendered on its own, outside <Md>, with a list as the style', () => {
    // A custom renderer in `config.components` may pass on a style it was given.
    const element = React.createElement(MdCode as React.FC<Record<string, unknown>>, { style: ['color: red'] }, RTL_CODE);
    const { container } = renderRtl(element);
    const [code] = inlineCode(container);
    expect(declarationsOf(code)).toEqual({ 'unicode-bidi': 'isolate' });
    expect(indexedStyles(renderToStaticMarkup(element))).toEqual([]);
  });
});

// Why md sets the style: the installed @vaneui/ui stylesheets set `unicode-bidi: plaintext` on
// inline code. If a release of the library drops that rule, the first test fails, and the header
// comment of this file (and the inline style, which then does no harm) can be revisited.
const STYLESHEETS = ['ui.css', 'vars.css'];

interface BidiRule {
  selector: string;
  value: string;
  important: boolean;
}

/** Every rule of a stylesheet that sets `unicode-bidi`, one entry per selector of its list. */
const bidiRules = (file: string): BidiRule[] => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../node_modules/@vaneui/ui/dist', file), 'utf8');
  const rules: BidiRule[] = [];
  postcss.parse(css).walkDecls('unicode-bidi', (decl) => {
    if (decl.parent?.type !== 'rule') return;
    for (const selector of (decl.parent as Rule).selectors) {
      rules.push({ selector, value: decl.value.trim(), important: Boolean(decl.important) });
    }
  });
  return rules;
};

/** Whether a stylesheet selector matches the element; one jsdom cannot read counts as no match. */
const reaches = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
};

describe.each(STYLESHEETS)('the installed @vaneui/ui stylesheet and md code: %s', (file) => {
  const rules = bidiRules(file);
  const plaintext = rules.filter((rule) => rule.value === 'plaintext');

  test('it sets `unicode-bidi: plaintext` on inline code, which ignores `dir`: why md sets `isolate` inline', () => {
    const { container } = renderRtl(<Md content={`نص \`${RTL_CODE}\` نص`} />);
    const [code] = inlineCode(container);
    expect(plaintext.filter((rule) => reaches(code, rule.selector)).map((rule) => rule.selector)).not.toEqual([]);
  });

  test('no rule that reaches inline code sets `unicode-bidi` with !important, so the inline style wins', () => {
    const { container } = renderRtl(<Md content={`نص \`${RTL_CODE}\` نص`} />);
    const [code] = inlineCode(container);
    expect(rules.filter((rule) => rule.important && reaches(code, rule.selector))).toEqual([]);
  });

  // A code block's lines take the direction of its `dir="ltr"` box, unless a `plaintext` rule
  // reaches the box or an element in it.
  test.each(highlighters)('the `plaintext` rule reaches no element of a code block: %s', (_name, props) => {
    const { container } = renderRtl(<Md {...props} />);
    const box = container.querySelector('pre')?.closest('[dir]');
    expect(box).toHaveAttribute('dir', 'ltr');
    const reached = [box!, ...box!.querySelectorAll('*')].filter((element) =>
      plaintext.some((rule) => reaches(element, rule.selector)),
    );
    expect(reached.map((element) => element.outerHTML.slice(0, 80))).toEqual([]);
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

// Text starts where a line of its language starts: on the left in English, on the right in Arabic
// or Hebrew. VaneUI's `textStart` follows the nearest `dir`; a physical `textLeft` (what the text
// components defaulted to before @vaneui/ui 1.14.0) keeps an Arabic paragraph on the far side.
// A side only the Markdown asks for (a table column marked `:--` or `--:`) may be physical.
describe('text in a right-to-left document', () => {
  const START = alignClass('textStart');
  const PHYSICAL = [alignClass('textLeft'), alignClass('textRight')];

  const TEXT = [
    '# عنوان', '## عنوان', '### عنوان', '#### عنوان', '##### عنوان', '###### عنوان',
    '',
    'فقرة **غامق** *مائل* ~~محذوف~~ [رابط](/x).',
    '',
    '> اقتباس',
    '',
    '- بند',
    '',
    '| عمود | آخر |',
    '|---|---|',
    '| خلية | خلية |',
    '',
    '{% partial file="missing" /%}',
    '',
    'نص {% partial file="missing" /%} نص',
    '',
    '```vaneui',
    'Card:',
    '  - Title: عنوان',
    '  - Text: نص',
    '```',
  ].join('\n');
  const props = { parseFrontmatter: parseYamlFrontmatter, components: defaultRegistry };

  // Paragraphs, headings, table cells and the typography md renders inside errors and fences.
  const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, th, td, .vane-text, .vane-title';

  const expectStartAligned = (container: HTMLElement) => {
    const blocks = [...container.querySelectorAll(TEXT_BLOCKS)];
    for (const block of blocks) expect(block).toHaveClass(START);
    const physical = [...container.querySelectorAll('*')].filter((el) => PHYSICAL.some((name) => el.classList.contains(name)));
    expect(physical.map((el) => `${el.tagName}: ${el.textContent}`)).toEqual([]);
    return blocks;
  };

  test('the alignment classes are told apart', () => {
    expect(PHYSICAL).not.toContain(START);
  });

  test('paragraphs, headings, quotes, table cells, errors and fence text start at the reading start', () => {
    const { container } = renderRtl(<Md content={TEXT} {...props} />);
    const blocks = expectStartAligned(container);
    for (const tag of ['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TH', 'TD']) {
      expect(blocks.some((block) => block.tagName === tag)).toBe(true);
    }
    // The block error, the inline error and the fence's Title and Text were among them.
    expect(container.textContent).toMatch(/missing/);
    expect(container.querySelector('.vane-card .vane-title')).toHaveTextContent('عنوان');
  });

  test('MdStream starts the same text at the reading start at every step', () => {
    const { container, rerender } = renderRtl(<MdStream content="" {...props} />);
    for (let end = 1; end <= TEXT.length; end += 5) {
      rerender(<MdStream content={TEXT.slice(0, end)} {...props} />);
      expectStartAligned(container);
    }
    rerender(<MdStream content={TEXT} {...props} />);
    expectStartAligned(container);
  });
});
