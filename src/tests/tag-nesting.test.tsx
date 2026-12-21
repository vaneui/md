import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import Markdoc, { type Node } from '@markdoc/markdoc';
import OldMarkdoc from 'markdoc-0.5.10';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { untrustedPreset } from '../preset';
import { splitBlocks } from '../splitBlocks';
import { defaultTagsConfig } from '../config/default-config';
import { parseMarkdown } from '../tags';
import { guardInlineNesting, tokenize, VALUE_DEPTH_MESSAGE, type Token } from '../tokenizer';
import { runWithTimeout } from './runWithTimeout';
import { sameDom } from './variableSites';

// More than 100 unclosed inline tags in one paragraph used to loop forever in
// the Markdown tokenizer. Every call that could loop runs under a watchdog, so
// a regression fails these tests instead of hanging the run.

const COUNTS = [100, 101, 500, 5000];
const tags = (count: number) => '{% a %}'.repeat(count);

/** Runs `fn` under the watchdog and returns its result and the time it took. */
function timed<T>(fn: () => T): { result: T; ms: number } {
  const start = performance.now();
  const result = runWithTimeout(fn);
  return { result, ms: performance.now() - start };
}

describe('many unclosed inline tags in one paragraph', () => {
  test.each(COUNTS)('parseMarkdown returns for %i tags', (count) => {
    const { result: ast, ms } = timed(() => parseMarkdown(`before ${tags(count)} after`));
    expect(ms).toBeLessThan(1000);
    expect(ast.type).toBe('document');
    expect(ast.children).toHaveLength(1);
    expect(ast.children[0].type).toBe('paragraph');
  });

  test.each(COUNTS)('<Md> renders %i tags, showing the tags past the nesting limit as text', (count) => {
    const { result, ms } = timed(() => render(<Md content={`before ${tags(count)} after`} />));
    expect(ms).toBeLessThan(1000);
    const text = result.container.textContent ?? '';
    expect(text.startsWith('before ')).toBe(true);
    expect(text.endsWith(' after')).toBe(true);
    // The first 99 tags open (and render nothing, `a` is not a known tag); the rest stay visible.
    const shown = text.match(/\{% a %\}/g) ?? [];
    expect(shown).toHaveLength(Math.max(0, count - 99));
  });

  test('Markdown after the paragraph still renders', () => {
    const { result } = timed(() => render(<Md content={`${tags(500)}\n\n## Next\n\nLast *paragraph*.`} />));
    expect(result.container.querySelector('h2')?.textContent).toBe('Next');
    expect(result.container.querySelector('em')?.textContent).toBe('paragraph');
  });

  test('inline formatting keeps working inside a paragraph that reached the limit', () => {
    const { result } = timed(() => render(<Md content={`${tags(150)} **bold** and \`code\``} />));
    expect(result.container.querySelector('strong')?.textContent).toBe('bold');
    expect(result.container.querySelector('code')?.textContent).toBe('code');
  });

  test('tags inside link text and in a heading, a list item and a table cell return too', () => {
    const source = [
      `# ${tags(150)}`,
      '',
      `- ${tags(150)}`,
      '',
      `[${tags(150)} label](/somewhere)`,
      '',
      '| a |',
      '|---|',
      `| ${tags(150)} |`,
    ].join('\n');
    const { result, ms } = timed(() => render(<Md content={source} />));
    expect(ms).toBeLessThan(1000);
    expect(result.container.querySelector('h1')).not.toBeNull();
    expect(result.container.querySelector('li')).not.toBeNull();
    expect(result.container.querySelector('a')).toHaveAttribute('href', '/somewhere');
    expect(result.container.querySelector('td')).not.toBeNull();
  });

  test('closed tags are not limited: 500 tag pairs in one paragraph all parse as tags', () => {
    const { result } = timed(() => render(<Md content={'{% a %}x{% /a %} '.repeat(500)} />));
    expect(result.container.textContent).not.toContain('{%');
    expect(result.container.textContent?.match(/x/g)).toHaveLength(500);
  });

  test.each([101, 5000])('MdStream renders %i tags', (count) => {
    const { result, ms } = timed(() => render(<MdStream content={`before ${tags(count)} after\n\nNext block.`} />));
    expect(ms).toBeLessThan(1000);
    expect(result.container.textContent).toContain('before ');
    expect(result.container.textContent).toContain('Next block.');
  });

  test.each([101, 5000])('a Markdown-string partial with %i tags renders', (count) => {
    const { result, ms } = timed(() =>
      render(<Md content={'Intro.\n\n{% partial file="many" /%}\n\nOutro.'} config={{ partials: { many: `inside ${tags(count)}` } }} />),
    );
    expect(ms).toBeLessThan(1000);
    expect(result.container.textContent).toContain('inside ');
    expect(result.container.textContent).toContain('Outro.');
  });

  test('100 unclosed block-level tags and more return as well', () => {
    const { result, ms } = timed(() => render(<Md content={`Intro.\n\n${'{% a %}\n\n'.repeat(500)}`} />));
    expect(ms).toBeLessThan(1000);
    expect(result.container.textContent).toContain('Intro.');
  });
});

describe('many unclosed block tags', () => {
  // Each block tag left open raises the block nesting level, and at the limit (100) the Markdown
  // tokenizer skipped every line left, so the rest of the document disappeared without an error.
  const source = (count: number) => `Intro.\n\n${'{% a %}\n\n'.repeat(count)}Tail paragraph.\n\n## Heading after\n\nLast *one*.`;

  test.each([99, 100, 101, 500])('the Markdown after %i unclosed block tags still renders', (count) => {
    const { result, ms } = timed(() => render(<Md content={source(count)} />));
    expect(ms).toBeLessThan(3000);
    const text = result.container.textContent ?? '';
    expect(text).toContain('Intro.');
    expect(text).toContain('Tail paragraph.');
    expect(result.container.querySelector('h2')?.textContent).toBe('Heading after');
    expect(result.container.querySelector('em')?.textContent).toBe('one');
  });

  test('up to 99 open block tags parse as they did, and later ones become paragraphs', () => {
    expect(JSON.stringify(parseMarkdown(source(99)))).toBe(JSON.stringify(Markdoc.parse(source(99))));
    const count = (node: Node): number =>
      (node.type === 'tag' && node.tag === 'a' ? 1 : 0) + node.children.reduce((sum, child) => sum + count(child), 0);
    const blockTags = (node: Node): number =>
      (node.type === 'tag' && !node.inline ? 1 : 0) + node.children.reduce((sum, child) => sum + blockTags(child), 0);
    const ast = parseMarkdown(source(150));
    expect(count(ast)).toBe(150);
    expect(blockTags(ast)).toBe(99);
  });

  test('a block tag still ends a paragraph and closes as before', () => {
    const ast = parseMarkdown('Para\n{% a %}\ninside\n{% /a %}\nafter');
    expect(ast.children.map((node) => node.type)).toEqual(['paragraph', 'tag', 'paragraph']);
  });

  test('MdStream and a Markdown-string partial keep the rest too', () => {
    const stream = timed(() => render(<MdStream content={source(150)} />)).result;
    expect(stream.container.querySelector('h2')?.textContent).toBe('Heading after');
    const partial = timed(() =>
      render(<Md content={'{% partial file="many" /%}\n\nOutro.'} config={{ partials: { many: source(150) } }} />),
    ).result;
    expect(partial.container.textContent).toContain('Tail paragraph.');
    expect(partial.container.textContent).toContain('Outro.');
  });
});

describe('deeply nested emphasis', () => {
  // The tokenizer caps tags and links but not emphasis: `**` repeated 2,000 times around a word
  // nested 2,000 elements, and parsing or transforming them overflowed the call stack.
  const nested = (markup: string, count: number) => `${markup.repeat(count)}x${markup.repeat(count)}`;

  test.each([
    ['**', 100],
    ['**', 101],
    ['**', 2000],
    ['**', 10000],
    ['*', 3000],
    ['_', 3000],
    ['~~', 3000],
  ])('<Md> renders %j nested %i times, the levels past 100 as the characters that wrote them', (markup, count) => {
    const { result, ms } = timed(() => render(<Md content={`before ${nested(markup, count)} after`} />));
    expect(ms).toBeLessThan(4000);
    const text = result.container.textContent ?? '';
    // No character is lost: the markup past the cap shows, the rest became elements.
    expect(text.replace(/[*_~]/g, '')).toBe('before x after');
    const elements = result.container.querySelectorAll('strong, em, s');
    const delimiters = (text.length - 'before x after'.length) / markup.length;
    expect(elements.length).toBeLessThanOrEqual(100);
    if (markup.length === 2) {
      expect(elements).toHaveLength(Math.min(count, 100));
      expect(delimiters).toBe(2 * Math.max(0, count - 100));
    } else {
      // A run of single `*` or `_` pairs up as strong (`**`) with an em inside when the count is odd.
      expect(elements).toHaveLength(100);
    }
  });

  test('emphasis up to 100 levels deep parses exactly as before', () => {
    const doc = `a ${nested('**', 100)} b ${nested('*', 50)}`;
    expect(JSON.stringify(parseMarkdown(doc))).toBe(JSON.stringify(Markdoc.parse(doc)));
  });

  test('in a heading, link text, a list item, a table cell, MdStream and a partial', () => {
    const deep = nested('**', 2000);
    const doc = [`# ${deep}`, '', `[${deep}](/x)`, '', `- ${deep}`, '', '| a |', '|---|', `| ${deep} |`, '', 'End.'].join('\n');
    for (const element of [
      <Md key="md" content={doc} />,
      <MdStream key="stream" content={doc} />,
      <Md key="partial" content={'{% partial file="deep" /%}'} config={{ partials: { deep: doc } }} />,
    ]) {
      const { result } = timed(() => render(element));
      expect(result.container.querySelector('a')).toHaveAttribute('href', '/x');
      expect(result.container.textContent).toContain('End.');
    }
  });
});

describe('the tokenizer guard on a Markdoc release that still has the endless loop', () => {
  // `markdoc-0.5.10` is the last release with the loop, installed under an alias for this test only.
  const text = (tokens: Token[]): string =>
    tokens.map((token) => (token.children ? text(token.children) : token.type === 'text' ? token.content ?? '' : '')).join('');
  const count = (tokens: Token[], type: string): number =>
    tokens.reduce((sum, token) => sum + (token.type === type ? 1 : 0) + (token.children ? count(token.children, type) : 0), 0);

  test('the package depends on a release without the loop', () => {
    const range: string = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).dependencies['@markdoc/markdoc'];
    const patch = /^\^0\.5\.(\d+)$/.exec(range);
    expect(patch).not.toBeNull();
    expect(Number(patch![1])).toBeGreaterThanOrEqual(11);
  });

  test('without the guard that release never returns (control)', () => {
    expect(() => runWithTimeout(() => new OldMarkdoc.Tokenizer().tokenize(`${tags(101)} after`), 500)).toThrow(/timed out/);
  });

  test.each(COUNTS)('with the guard it returns for %i tags, leaving the tags past the limit as text', (n) => {
    const tokenizer = guardInlineNesting(new OldMarkdoc.Tokenizer());
    const { result: tokens, ms } = timed(() => tokenizer.tokenize(`before ${tags(n)} after`));
    expect(ms).toBeLessThan(1000);
    expect(count(tokens, 'tag_open')).toBe(Math.min(n, 99));
    expect(text(tokens)).toBe(`before ${tags(Math.max(0, n - 99))} after`);
  });

  test('the guarded release and the current one read the tags the same way', () => {
    const old = guardInlineNesting(new OldMarkdoc.Tokenizer());
    const current = guardInlineNesting(new Markdoc.Tokenizer());
    for (const source of [`before ${tags(150)} *after*`, `[${tags(150)} label](/x) tail`, `${tags(98)}{% b /%}{% $v %}{% c %}{% d %}{% /c %}`]) {
      const a = timed(() => old.tokenize(source)).result;
      const b = timed(() => current.tokenize(source)).result;
      expect(count(a, 'tag_open')).toBe(count(b, 'tag_open'));
      expect(count(a, 'tag_close')).toBe(count(b, 'tag_close'));
      expect(text(a)).toBe(text(b));
    }
  });

  test('closing tags still close at the limit, so the level can come back down', () => {
    const tokenizer = guardInlineNesting(new OldMarkdoc.Tokenizer());
    const source = `${tags(99)}{% a %}${'{% /a %}'.repeat(99)} {% b %}x{% /b %}`;
    const tokens = timed(() => tokenizer.tokenize(source)).result;
    // The 100th opening tag is text; the 99 closing tags close, and tags work again after them.
    expect(count(tokens, 'tag_open')).toBe(100);
    expect(count(tokens, 'tag_close')).toBe(100);
    expect(text(tokens)).toBe('{% a %} x');
  });

  test('tags in link text, an image label and a table cell return', () => {
    const tokenizer = guardInlineNesting(new OldMarkdoc.Tokenizer());
    const source = [`[${tags(150)} label](/x) tail`, '', `![${tags(150)}](/a.png)`, '', '| a |', '|---|', `| ${tags(150)} |`].join('\n');
    const { ms } = timed(() => tokenizer.tokenize(source));
    expect(ms).toBeLessThan(1000);
  });

  test('a tokenizer of an unknown shape is returned unchanged', () => {
    for (const shape of [{}, { parser: {} }, { parser: { inline: { ruler: { __rules__: [] } } } }, { parser: { inline: { ruler: { __rules__: [{ name: 'containers', fn: () => true }] } } } }]) {
      const before = JSON.stringify(shape);
      expect(guardInlineNesting(shape)).toBe(shape);
      expect(JSON.stringify(shape)).toBe(before);
    }
  });
});

// Values nested deep in tag syntax. Markdoc's tag parser and its `resolve` walk a list, a map or a
// function call by recursion, so plain Markdown nesting one thousands of levels deep overflowed the
// stack: the tag parser at about 5,000 levels (in `parseMarkdown`, before any transform), `resolve`
// during `Markdoc.transform` from about 1,500 (a list as an annotation or a partial's `variables`, a
// map as a function argument or an annotation, nested function calls), and the whole document threw
// "Maximum call stack size exceeded", with `untrustedPreset` too. A tag nested too deep renders a tag
// syntax error in its place, as unreadable tag syntax does (`MdErrorInline` where the tag is inline,
// `MdError` on its own line), whose text says it is nested too deep, and the rest of the document
// renders. Nesting of 50 levels works as before. Where the limit sits between them is not pinned.

describe('values nested deep in tag syntax', () => {
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => errorSpy.mockRestore());

  const deepList = (depth: number) => `${'['.repeat(depth)}1${']'.repeat(depth)}`;
  const deepMap = (depth: number) => `${'{a: '.repeat(depth)}1${'}'.repeat(depth)}`;
  const deepCalls = (depth: number) => `${'not('.repeat(depth)}true${')'.repeat(depth)}`;

  /** Error components that name themselves, so a test finds the error a tag renders wherever it is. */
  const BlockError = ({ children }: { children?: React.ReactNode }) => <div data-testid="block-error">{children}</div>;
  const InlineError = ({ children }: { children?: React.ReactNode }) => <span data-testid="inline-error">{children}</span>;

  /** What every document here can use: the error components, a partial, and an app's own tag. */
  const config = {
    components: { MdError: BlockError, MdErrorInline: InlineError },
    partials: { p: 'Partial {% $a %} body.' },
    tags: { note: { render: 'aside', attributes: { title: { type: Array } } } },
  };

  /** The words an error about nesting says. */
  const NESTING = /nest|depth|deep/i;

  /** Where the over-deep tag is: inline in the element `within` matches, or on its own line. */
  type Place = { inline: string } | 'block';

  const CASES: Array<[name: string, markdown: string, place: Place]> = [
    ['a heading annotation holding a list nested 2,000 deep', `## Heading {% id=${deepList(2000)} %}`, { inline: 'h2' }],
    ['a heading annotation holding a map nested 3,000 deep', `## Heading {% id=${deepMap(3000)} %}`, { inline: 'h2' }],
    ['a paragraph annotation holding a map nested 3,000 deep', `Paragraph text {% title=${deepMap(3000)} %}`, { inline: 'p:not(:last-child)' }],
    ['a function argument holding a map nested 3,000 deep', `Text {% default(${deepMap(3000)}, "x") %} more`, { inline: 'p:not(:last-child)' }],
    ["a partial's variables holding a list nested 1,000 deep", `{% partial file="p" variables={a: ${deepList(1000)}} /%}`, 'block'],
    ["a partial's variables holding a list nested 2,000 deep", `{% partial file="p" variables={a: ${deepList(2000)}} /%}`, 'block'],
    ['function calls nested 4,000 deep in a condition', `{% if equals(${deepCalls(4000)}, true) %}\nInside.\n{% /if %}`, 'block'],
    ['function calls nested 4,000 deep, inline', `Text {% ${deepCalls(4000)} %} more`, { inline: 'p:not(:last-child)' }],
    ["an attribute of an app's own tag holding a list nested 2,000 deep", `{% note title=${deepList(2000)} %}\nBody.\n{% /note %}`, 'block'],
    ['a list nested 10,000 deep, which the tag parser overflowed on', `Text {% default(${deepList(10000)}, "x") %} more`, { inline: 'p:not(:last-child)' }],
    ['a heading annotation holding a list nested 100,000 deep', `## Heading {% id=${deepList(100000)} %}`, { inline: 'h2' }],
  ];

  /** The document: the case, then a paragraph that must still render. */
  const documentOf = (markdown: string) => `${markdown}\n\nAfter.`;

  /** Renders `element` under the watchdog in under two seconds, and checks the error and the paragraph after it. */
  const expectNestingError = (element: React.ReactElement, place: Place, message: RegExp = NESTING) => {
    const { result, ms } = timed(() => render(element));
    expect(ms).toBeLessThan(2000);
    const { container } = result;
    expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toContain('After.');
    const errors = [...container.querySelectorAll('[data-testid="block-error"], [data-testid="inline-error"]')];
    expect(errors.length).toBeGreaterThan(0);
    if (place === 'block') {
      const error = container.querySelector('[data-testid="block-error"]');
      expect(error).not.toBeNull();
      expect(error?.closest('p, h1, h2, li, td, th, a')).toBeNull();
      expect(error?.textContent).toMatch(message);
    } else {
      const error = container.querySelector(`${place.inline} [data-testid="inline-error"]`);
      expect(error).not.toBeNull();
      expect(error?.textContent).toMatch(message);
      expect(container.querySelector('p [data-testid="block-error"], h2 [data-testid="block-error"]')).toBeNull();
    }
    result.unmount();
  };

  test.each([
    ['inline', `Text {% foo bar= %} more`, { inline: 'p:not(:last-child)' }],
    ['on its own line', `{% foo bar= %}`, 'block'],
  ] as Array<[string, string, Place]>)('the harness finds unreadable tag syntax %s (control, passes before the change)', (_name, markdown, place) => {
    expectNestingError(<Md content={documentOf(markdown)} config={config} />, place, /Tag syntax error/);
    expectNestingError(<Md content={documentOf(markdown)} config={config} presets={[untrustedPreset]} />, place, /Tag syntax error/);
  });

  describe.each(CASES)('%s', (_name, markdown, place) => {
    test('<Md> returns quickly, renders an error about the nesting in place of the tag, and the paragraph after it', () => {
      expectNestingError(<Md content={documentOf(markdown)} config={config} />, place);
    });

    test('the same with untrustedPreset', () => {
      expectNestingError(<Md content={documentOf(markdown)} config={config} presets={[untrustedPreset]} />, place);
    });

    test('MdStream renders the same', () => {
      expectNestingError(<MdStream content={documentOf(markdown)} config={config} />, place);
    });

    test('in a Markdown-string partial, the partial and the document after it render', () => {
      const content = 'Intro.\n\n{% partial file="deep" /%}\n\nAfter.';
      const partials = { ...config.partials, deep: `${markdown}\n\nPartial after.` };
      const { result, ms } = timed(() => render(<Md content={content} config={{ ...config, partials }} />));
      expect(ms).toBeLessThan(2000);
      const text = [...result.container.querySelectorAll('p')].map((p) => p.textContent);
      expect(text).toEqual(expect.arrayContaining(['Intro.', 'Partial after.', 'After.']));
      const error = result.container.querySelector('[data-testid="block-error"], [data-testid="inline-error"]');
      expect(error?.textContent).toMatch(NESTING);
    });

    test('server markup returns and holds the error and the paragraph after it (default error components, untrustedPreset)', () => {
      const { result: html, ms } = timed(() => renderToStaticMarkup(<Md content={documentOf(markdown)} presets={[untrustedPreset]} />));
      expect(ms).toBeLessThan(2000);
      expect(html).toMatch(/<p[^>]*>After\.<\/p>/);
      expect(html.replace(/<[^>]*>/g, '')).toMatch(NESTING);
    });
  });

  test.each([
    ['a heading annotation holding a list nested 2,000 deep', `## Heading {% id=${deepList(2000)} %}`],
    ['function calls nested 4,000 deep in a condition', `{% if equals(${deepCalls(4000)}, true) %}\nInside.\n{% /if %}`],
  ])('%s, fed to MdStream in pieces of 97 characters: every step returns quickly with the paragraph before it, and it ends equal to <Md>', (_name, markdown) => {
    const content = `Before.\n\n${documentOf(markdown)}`;
    const { container, rerender } = render(<MdStream content="" config={config} />);
    for (let end = 97; end < content.length + 97; end += 97) {
      const { ms } = timed(() => act(() => rerender(<MdStream content={content.slice(0, end)} config={config} />)));
      expect([end, ms < 2000]).toEqual([end, true]);
      expect([end, container.querySelector('p')?.textContent]).toEqual([end, 'Before.']);
    }
    const reference = timed(() => render(<Md content={content} config={config} />)).result;
    expect(sameDom(container, reference.container)).toBe(true);
    expect(container.querySelector('[data-testid="block-error"], [data-testid="inline-error"]')?.textContent).toMatch(NESTING);
  });

  test('an unclosed list 100,000 deep returns quickly and renders an error in place of the tag', () => {
    expectNestingError(
      <Md content={documentOf(`Text {% default(${'['.repeat(100000)}) %} more`)} config={config} />,
      { inline: 'p:not(:last-child)' },
      /Tag syntax error|nest|depth|deep/i,
    );
  });

  describe('nesting 50 levels deep works as before (passes before the change)', () => {
    test('a heading annotation holding a list nested 50 deep: the id is dropped like any list id, with no error', () => {
      for (const element of [
        <Md key="md" content={documentOf(`## Heading {% id=${deepList(50)} %}`)} config={config} />,
        <MdStream key="stream" content={documentOf(`## Heading {% id=${deepList(50)} %}`)} config={config} />,
      ]) {
        const { result } = timed(() => render(element));
        const heading = result.container.querySelector('h2');
        expect(heading).toHaveTextContent('Heading');
        expect(heading?.hasAttribute('id')).toBe(false);
        expect(result.container.querySelector('[data-testid]')).toBeNull();
        result.unmount();
      }
    });

    test('function calls nested 50 deep resolve: not() 50 times over true is true, 51 times false', () => {
      for (const [depth, shown] of [
        [50, true],
        [51, false],
      ] as const) {
        const { result } = timed(() => render(<Md content={documentOf(`{% if equals(${deepCalls(depth)}, true) %}\nInside.\n{% /if %}`)} config={config} />));
        expect(result.container.textContent?.includes('Inside.')).toBe(shown);
        expect(result.container.textContent).toContain('After.');
        expect(result.container.querySelector('[data-testid]')).toBeNull();
        result.unmount();
      }
    });

    test("a map nested 50 deep as a function argument, and a list nested 50 deep as a partial's variables: no error", () => {
      const content = documentOf(`Text {% default(${deepMap(50)}, "x") %} more\n\n{% partial file="p" variables={a: ${deepList(50)}} /%}`);
      for (const element of [<Md key="md" content={content} config={config} />, <MdStream key="stream" content={content} config={config} />]) {
        const { result } = timed(() => render(element));
        const text = result.container.textContent ?? '';
        expect(text).toContain('Text');
        expect(text).toContain('more');
        expect(text).toContain('Partial');
        expect(text).toContain('body.');
        expect(result.container.querySelector('[data-testid]')).toBeNull();
        result.unmount();
      }
    });

    test('a document with values nested 50 deep parses exactly as Markdoc.parse reads it', () => {
      const doc = [
        `## Heading {% id=${deepList(50)} %}`,
        `Text {% default(${deepMap(50)}, "x") %} more`,
        `{% if equals(${deepCalls(50)}, true) %}\nInside.\n{% /if %}`,
        `{% partial file="p" variables={a: ${deepList(50)}} /%}`,
      ].join('\n\n');
      expect(JSON.stringify(parseMarkdown(doc))).toBe(JSON.stringify(Markdoc.parse(doc)));
    });
  });
});

// Values nested deep in tag syntax inside a code block. Markdoc reads tags in a fence's info (an
// annotation such as ```` ```js {% id=... %} ````) and in its content (variables and functions a code
// block fills in) with the same tag parser, by recursion, so in 1.7.0 a tag in fence content nested
// 20,000 deep, `{% default([[...3,000 deep...]], 1) %}` in fence content, or a fence info annotation
// 3,000 or 20,000 deep threw "Maximum call stack size exceeded", and the whole document rendered
// nothing (the parse itself threw at 20,000 levels, so `parseMarkdown` and `splitBlocks` did too).
// As the CHANGELOG and the README say: the document renders, the code block shows its content as it
// is written, an annotation nested that deep is left out (the code block keeps its language), and
// `Markdoc.validate` reports a `fence-tag-error` on the fence for the info and a parse error for the
// tag in the content, as it does for other tag syntax the parser cannot read there.

describe('values nested deep in tag syntax inside a code block', () => {
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => errorSpy.mockRestore());

  const deepList = (depth: number) => `${'['.repeat(depth)}1${']'.repeat(depth)}`;

  /** Error components that name themselves: a code block shows no error card for the tags it holds. */
  const BlockError = ({ children }: { children?: React.ReactNode }) => <div data-testid="block-error">{children}</div>;
  const InlineError = ({ children }: { children?: React.ReactNode }) => <span data-testid="inline-error">{children}</span>;
  const config = { components: { MdError: BlockError, MdErrorInline: InlineError } };

  /** The words an error about nesting says. */
  const NESTING = /nest|depth|deep/i;

  interface FenceCase {
    name: string;
    /** The whole fence, opening and closing lines included. */
    fence: string;
    /** The code the block shows: its content as written. */
    code: string;
    /** Where the over-deep tag is: the fence's info line or its content. */
    place: 'info' | 'content';
  }

  const contentCase = (name: string, tag: string): FenceCase => {
    const code = `const before = 1;\n${tag}\nconst after = 2;\n`;
    return { name, fence: `\`\`\`js\n${code}\`\`\``, code, place: 'content' };
  };
  const infoCase = (name: string, depth: number): FenceCase => {
    const code = 'const a = 1;\n';
    return { name, fence: `\`\`\`js {% id=${deepList(depth)} %}\n${code}\`\`\``, code, place: 'info' };
  };

  const CASES: FenceCase[] = [
    contentCase('a tag in the content holding a list nested 20,000 deep', `{% x=${deepList(20000)} %}`),
    contentCase('a function argument in the content holding a list nested 3,000 deep', `{% default(${deepList(3000)}, 1) %}`),
    infoCase('an info annotation holding a list nested 3,000 deep', 3000),
    infoCase('an info annotation holding a list nested 20,000 deep', 20000),
  ];

  /** The document: a paragraph, the fence, then a paragraph that must still render. */
  const documentOf = (fence: string) => `Before.\n\n${fence}\n\nAfter.`;

  /** The code block of a rendered document: its code, its language, and the name of the box that scrolls it. */
  const codeBlockOf = (root: Element) => {
    const blocks = root.querySelectorAll('pre code');
    expect(blocks).toHaveLength(1);
    return {
      text: blocks[0].textContent,
      className: blocks[0].getAttribute('class'),
      label: root.querySelector('[role="group"]')?.getAttribute('aria-label'),
    };
  };

  /** What every render of a case shows: the code as written, in a `js` block, no error card, no id, the paragraphs around it. */
  const expectCodeAsWritten = (root: Element, { code }: FenceCase) => {
    expect(codeBlockOf(root)).toEqual({ text: code, className: 'language-js', label: 'Code, js' });
    expect([...root.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Before.', 'After.']);
    expect(root.querySelector('[data-testid="block-error"], [data-testid="inline-error"]')).toBeNull();
    // The over-deep annotation is left out: nothing it would set reaches the page.
    expect(root.querySelector('[id]')).toBeNull();
  };

  test('the harness: shallow tag syntax the parser cannot read in a fence shows as written, with no error card (control, passes before the change)', () => {
    const fence = '```js {% foo= %}\nconst before = 1;\n{% foo bar= %}\nconst after = 2;\n```';
    const { result } = timed(() => render(<Md content={documentOf(fence)} config={config} />));
    expect(codeBlockOf(result.container)).toEqual({ text: 'const before = 1;\n{% foo bar= %}\nconst after = 2;\n', className: 'language-js', label: 'Code, js' });
    expect(result.container.querySelector('[data-testid]')).toBeNull();
    const errors = Markdoc.validate(parseMarkdown(documentOf(fence)), { tags: defaultTagsConfig }).map(({ type, error }) => [type, error.id]);
    expect(errors).toEqual(expect.arrayContaining([['fence', 'fence-tag-error'], ['error', 'parse-error']]));
  });

  describe.each(CASES.map((fenceCase) => [fenceCase.name, fenceCase] as const))('%s', (_name, fenceCase) => {
    const content = documentOf(fenceCase.fence);

    test('<Md> returns quickly and shows the code as written, in a js block, and the paragraphs around it', () => {
      const { result, ms } = timed(() => render(<Md content={content} config={config} />));
      expect(ms).toBeLessThan(2000);
      expectCodeAsWritten(result.container, fenceCase);
    });

    test('the same with untrustedPreset', () => {
      const { result, ms } = timed(() => render(<Md content={content} config={config} presets={[untrustedPreset]} />));
      expect(ms).toBeLessThan(2000);
      expectCodeAsWritten(result.container, fenceCase);
    });

    test('the client Md renders the same', () => {
      const { result, ms } = timed(() => render(<ClientMd content={content} config={config} />));
      expect(ms).toBeLessThan(2000);
      expectCodeAsWritten(result.container, fenceCase);
    });

    test('MdStream renders the same, equal to <Md>', () => {
      const { result, ms } = timed(() => render(<MdStream content={content} config={config} />));
      expect(ms).toBeLessThan(2000);
      expectCodeAsWritten(result.container, fenceCase);
      const reference = timed(() => render(<Md content={content} config={config} />)).result;
      expect(sameDom(result.container, reference.container)).toBe(true);
    });

    test('server markup returns and holds the code as written (default components and untrustedPreset)', () => {
      for (const element of [<Md key="md" content={content} />, <Md key="untrusted" content={content} presets={[untrustedPreset]} />, <MdStream key="stream" content={content} />]) {
        const { result: html, ms } = timed(() => renderToStaticMarkup(element));
        expect(ms).toBeLessThan(2000);
        const host = document.createElement('div');
        host.innerHTML = html;
        expectCodeAsWritten(host, fenceCase);
      }
    });

    test(`Markdoc.validate on the parsed document reports ${fenceCase.place === 'info' ? "a fence-tag-error on the fence" : 'a parse error for the tag'}, with a message about the nesting`, () => {
      const { result: ast, ms } = timed(() => parseMarkdown(content));
      expect(ms).toBeLessThan(2000);
      const errors = timed(() => Markdoc.validate(ast, { tags: defaultTagsConfig })).result;
      const expected = fenceCase.place === 'info' ? { type: 'fence', id: 'fence-tag-error' } : { type: 'error', id: 'parse-error' };
      const found = errors.filter(({ type, error }) => type === expected.type && error.id === expected.id);
      expect(found).toHaveLength(1);
      expect(found[0].error.message).toMatch(NESTING);
    });

    test('splitBlocks returns the three blocks, the fence as written', () => {
      const { result: blocks, ms } = timed(() => splitBlocks(content));
      expect(ms).toBeLessThan(2000);
      expect(blocks.map((block) => block.trim())).toEqual(['Before.', fenceCase.fence, 'After.']);
    });

    test('fed to MdStream in pieces: every step returns quickly with the paragraph before it, the code shown so far is the start of the code as written, and it ends equal to <Md>', () => {
      // About 60 steps for each case: pieces of 97 characters for the cases 3,000 deep, larger ones for 20,000.
      const piece = content.length > 20000 ? 997 : 97;
      const { container, rerender } = render(<MdStream content="" config={config} />);
      for (let end = piece; end < content.length + piece; end += piece) {
        const { ms } = timed(() => act(() => rerender(<MdStream content={content.slice(0, end)} config={config} />)));
        expect([end, ms < 2000]).toEqual([end, true]);
        expect([end, container.querySelector('p')?.textContent]).toEqual([end, 'Before.']);
        const code = container.querySelector('pre code')?.textContent ?? '';
        expect([end, fenceCase.code.startsWith(code)]).toEqual([end, true]);
      }
      expectCodeAsWritten(container, fenceCase);
      const reference = timed(() => render(<Md content={content} config={config} />)).result;
      expect(sameDom(container, reference.container)).toBe(true);
    });
  });

  // The same fences one level down: Markdoc's core rule reads every fence of the document, in a list
  // item and a quote too, and a Markdown-string partial is parsed the same way.
  const nested = (prefix: string, rest: string, fence: string) =>
    fence
      .split('\n')
      .map((line, index) => `${index === 0 ? prefix : rest}${line}`)
      .join('\n');
  const deepContent = CASES[0];
  const deepInfo = CASES[3];

  test.each([
    ['a tag in the content 20,000 deep, in a list item', nested('- ', '  ', deepContent.fence), deepContent.code],
    ['an info annotation 20,000 deep, in a list item', nested('- ', '  ', deepInfo.fence), deepInfo.code],
    ['a tag in the content 20,000 deep, in a quote', nested('> ', '> ', deepContent.fence), deepContent.code],
    ['an info annotation 20,000 deep, in a quote', nested('> ', '> ', deepInfo.fence), deepInfo.code],
  ])('%s: <Md>, the client Md, MdStream and server markup show the code as written, and the paragraphs around it', (_name, block, code) => {
    const content = documentOf(block);
    for (const element of [
      <Md key="md" content={content} config={config} />,
      <Md key="untrusted" content={content} config={config} presets={[untrustedPreset]} />,
      <ClientMd key="client" content={content} config={config} />,
      <MdStream key="stream" content={content} config={config} />,
    ]) {
      const { result, ms } = timed(() => render(element));
      expect(ms).toBeLessThan(2000);
      expectCodeAsWritten(result.container, { name: '', fence: block, code, place: 'content' });
      result.unmount();
    }
    const host = document.createElement('div');
    host.innerHTML = timed(() => renderToStaticMarkup(<Md content={content} presets={[untrustedPreset]} />)).result;
    expectCodeAsWritten(host, { name: '', fence: block, code, place: 'content' });
  });

  test.each([
    ['a tag in the content 20,000 deep', deepContent],
    ['an info annotation 20,000 deep', deepInfo],
  ])('%s in a Markdown-string partial: the partial and the document after it render, the code as written', (_name, fenceCase) => {
    const content = 'Before.\n\n{% partial file="deep" /%}\n\nAfter.';
    const { result, ms } = timed(() => render(<Md content={content} config={{ ...config, partials: { deep: `${fenceCase.fence}\n\nPartial after.` } }} />));
    expect(ms).toBeLessThan(2000);
    expect(codeBlockOf(result.container)).toEqual({ text: fenceCase.code, className: 'language-js', label: 'Code, js' });
    expect([...result.container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Before.', 'Partial after.', 'After.']);
  });

  test('values nested 50 deep in a fence parse exactly as Markdoc.parse reads them, and render as before (passes before the change)', () => {
    const doc = documentOf(`\`\`\`js {% process=false %}\nx\n\`\`\`\n\n\`\`\`js\nconst before = 1;\n{% default(${deepList(50)}, 1) %}\nconst after = 2;\n\`\`\``);
    expect(JSON.stringify(parseMarkdown(doc))).toBe(JSON.stringify(Markdoc.parse(doc)));
    const info = documentOf(`\`\`\`js {% id=${deepList(50)} %}\nconst a = 1;\n\`\`\``);
    expect(JSON.stringify(parseMarkdown(info))).toBe(JSON.stringify(Markdoc.parse(info)));
    expect(Markdoc.validate(parseMarkdown(info), { tags: defaultTagsConfig }).map(({ error }) => error.id)).not.toContain('fence-tag-error');
  });
});

// Tag openers whose tag ends far down. A line that opens a tag (`{% $a0`) and has no `%}` of its own
// makes Markdoc look for the end of the tag further down the source: the first `%}` after it, here
// on the last line. Every later line's `{%` is inside that tag, so the guard for values nested deep
// in tag syntax counts its `{` as a level: past 100 of them the tag counts as nested too deep. Where
// the tag opens a variable (`$`), Markdoc's block rule declines the line (a variable is never a block
// tag) after the same search, and the line is read as a paragraph. The sources below are the ones
// the timing tests further down use, at any count.

/** Lines in `prefix` (none, a list item, a quote) that each open a variable, and a last line with the `%}` they all end at. */
const variableLinesOf = (prefix: string, close: string) => (count: number) =>
  `${Array.from({ length: count }, (_, index) => `${prefix}{% $a${index}`).join('\n')}\n${close}`;
/** `{% $aN` on each line, then `%}` on a line of its own. */
const variableLines = variableLinesOf('', '%}');
/** `- {% $aN` in each list item, then `%}` on a line of its own (the last item's lazy line). */
const variableItems = variableLinesOf('- ', '%}');
/** `> {% $aN` on each line of a quote, then `> %}`. */
const variableQuote = variableLinesOf('> ', '> %}');
/** `{%{%` on each line, then `"%}`: the `"` opens a string that holds the `%}`, so no opener ends. */
const doubleOpeners = (count: number) => `${Array.from({ length: count }, () => '{%{%').join('\n')}\n"%}`;

describe('tag openers whose tag ends far down tokenize as Markdoc reads them, with the depth error past 100 levels (passes before the change)', () => {
  const plain = new Markdoc.Tokenizer();
  const deepList = (depth: number) => `${'['.repeat(depth)}1${']'.repeat(depth)}`;

  type Place = 'block' | 'inline';

  /**
   * The package's tokens next to a plain `Markdoc.Tokenizer`'s for `source`. Each error token the
   * depth guard wrote (`VALUE_DEPTH_MESSAGE`) is swapped for the token Markdoc wrote at the same
   * place (its own parse error, or the tag), and where it was is listed: everything else must be
   * the same token for token.
   */
  const againstMarkdoc = (source: string) => {
    const depthErrors: Place[] = [];
    const swap = (ours: Token[], theirs: Token[] | undefined, place: Place): unknown[] =>
      ours.map((token, index) => {
        const message = (token.meta as { error?: { message?: unknown } } | undefined)?.error?.message;
        if (token.type === 'error' && message === VALUE_DEPTH_MESSAGE) {
          depthErrors.push(place);
          return theirs?.[index];
        }
        if (!Array.isArray(token.children)) return token;
        return { ...token, children: swap(token.children, theirs?.[index]?.children ?? undefined, 'inline') };
      });
    const theirs = runWithTimeout(() => plain.tokenize(source), 60000);
    const ours = JSON.stringify(swap(runWithTimeout(() => tokenize(source), 60000), theirs, 'block'));
    const markdoc = JSON.stringify(theirs);
    let at = 0;
    while (at < ours.length && ours[at] === markdoc[at]) at++;
    const near = (text: string) => text.slice(Math.max(0, at - 80), at + 80);
    const difference = at === ours.length && at === markdoc.length ? null : { at, ours: near(ours), markdoc: near(markdoc) };
    return { difference, depthErrors };
  };

  // Lines in which a tag opens a variable and ends at the `%}` on the last line. Up to 101 lines, the
  // tag that opens on the first line holds at most 100 later openers: no depth error. From 102 lines
  // on it holds more, and where the lines make one paragraph (plain lines, a quote) its inline tag
  // reports the depth error. In list items each item's paragraph holds its own line alone.
  const FAR_SOURCES: Array<[name: string, source: (count: number) => string, inlineDepthError: boolean]> = [
    ['lines that each open a variable, then %}', variableLines, true],
    ['list items that each open a variable, then %}', variableItems, false],
    ['quote lines that each open a variable, then > %}', variableQuote, true],
    ['lines of {%{%, then "%}', doubleOpeners, false],
  ];

  describe.each(FAR_SOURCES)('%s', (_name, makeSource, inlineDepthError) => {
    test.each([3, 50, 100, 101])('%i lines tokenize exactly as a plain Markdoc.Tokenizer reads them', (count) => {
      expect(againstMarkdoc(makeSource(count))).toEqual({ difference: null, depthErrors: [] });
    });

    const past = inlineDepthError
      ? "the paragraph's tag, which holds more than 100 later openers, reporting the depth error"
      : 'with no depth error (no tag a paragraph reads holds more than 100 openers)';
    test.each([102, 150, 1000])(`%i lines tokenize as a plain Markdoc.Tokenizer reads them, ${past}`, (count) => {
      expect(againstMarkdoc(makeSource(count))).toEqual({ difference: null, depthErrors: inlineDepthError ? ['inline'] : [] });
    });
  });

  test('a block tag whose tag holds 101 later openers reports the depth error on its own line; 100 tokenize as Markdoc reads them', () => {
    // No `$`: Markdoc's block rule reads the lines as one block tag, up to the `%}` on the last line.
    const blockTagLines = (count: number) => `${Array.from({ length: count }, (_, index) => `{% a${index}`).join('\n')}\n%}\n\nAfter.`;
    expect(againstMarkdoc(blockTagLines(101))).toEqual({ difference: null, depthErrors: [] });
    expect(againstMarkdoc(blockTagLines(102))).toEqual({ difference: null, depthErrors: ['block'] });
    const error = tokenize(blockTagLines(102))[0];
    expect([error.type, error.map]).toEqual(['error', [0, 103]]);
  });

  test.each([
    ['a self-closing tag on its own line', (value: string) => `{% note x=${value} /%}`, 'block'],
    ['a variable on its own line', (value: string) => `{% $a x=${value} %}`, 'inline'],
    ['a variable in a list item', (value: string) => `- {% $a x=${value} %}`, 'inline'],
    ['a variable in a quote', (value: string) => `> {% $a x=${value} %}`, 'inline'],
    ['a variable in a paragraph', (value: string) => `Text {% $a x=${value} %} more`, 'inline'],
  ] as Array<[string, (value: string) => string, Place]>)('%s holding a list nested 101 deep reports the depth error; 100 deep tokenizes as Markdoc reads it', (_name, line, place) => {
    const documentOf = (depth: number) => `Before.\n\n${line(deepList(depth))}\n\nAfter.`;
    expect(againstMarkdoc(documentOf(100))).toEqual({ difference: null, depthErrors: [] });
    expect(againstMarkdoc(documentOf(101))).toEqual({ difference: null, depthErrors: [place] });
  });
});

// Unclosed tag openers. Markdoc looks for the end of a tag that opens with `{%`, and an opener
// that never closes makes it scan to the end of the source, once per opener: a cost that grows with
// the square of the source, which Markdoc's own parse has. 1.7.0 added nothing to it. The guard for
// values nested deep in tag syntax, added after 1.7.0, scanned each unclosed opener to the end of the
// source as well, before Markdoc did, so the same source took twice to three times as long: 20,000
// lines of `{% aN` rendered in 22.0s where 1.7.0 took 10.6s, `splitBlocks` on them took 20.7s against
// 9.1s, `{% x ` 20,000 times in one paragraph 13.4s against 6.1s, and a code block holding 20,000
// lines of `{% aN` 23.0s against 10.2s.
//
// Openers whose tag ends far down cost the same search. On lines that each open a variable
// (`{% $aN`) with a `%}` on the last line, Markdoc's block rule searches for the end of each line's
// tag and declines the line (a variable is no block tag). Where that tag counted as nested too deep
// (more than 100 later openers inside it), the guard asked Markdoc's rule once whether it read the
// line as a block tag and, when the rule said no, asked it again, which repeated the whole search: in plain
// Node `splitBlocks` on 5,000 such lines took 4.72s where 1.7.0 took 2.00s (`Markdoc.parse` 2.02s),
// 10,000 lines 15.64s against 6.59s, the same in list items and in quotes, and in Jest
// `parseMarkdown` took 2.5 to 2.6 times as long as `Markdoc.parse`. On lines of `{%{%` with a `"%}`
// at the end (a string that holds the `%}`, so no opener ends), the guard's own search for the end
// took 1.31 times as long as 1.7.0 in plain Node and 4.1 times as long in Jest, whose code runs in a
// `vm` context, where a `Math.max` call per bracket in that search is slow.
//
// These tests hold the package to the cost of Markdoc's own scan: on the same source, `parseMarkdown`
// and `splitBlocks` take at most 1.5 times as long as `Markdoc.parse` (the median of three runs, each
// under the watchdog). Timing tests: they compare two times taken on the same machine one after the
// other, but can still fail under heavy load; run them alone before treating a failure as a
// regression.

describe('timing: tag openers that never close, or close far down, cost no more than Markdoc.parse spends on them (timing test, run alone before treating a failure as a regression)', () => {
  const COUNT = 5000;
  const RUNS = 3;
  const RATIO = 1.5;

  const linesOf = (count: number) => Array.from({ length: count }, (_, index) => `{% a${index}`).join('\n');
  const inlineOf = (count: number) => `Text ${'{% x '.repeat(count)}`;
  const fenceOf = (count: number) => `\`\`\`js\n${linesOf(count)}\n\`\`\`\n\nAfter.`;

  /** Sources of lines: `parseMarkdown` and `splitBlocks` are timed on each. */
  const LINE_SOURCES: Array<[name: string, source: (count: number) => string]> = [
    ['5,000 lines that each open a tag and never close it', linesOf],
    ['5,000 lines that each open a variable ({% $aN), then %} on the last line', variableLines],
    ['5,000 list items that each open a variable (- {% $aN), then %} on the last line', variableItems],
    ['5,000 quote lines that each open a variable (> {% $aN), then > %} on the last line', variableQuote],
    ['5,000 lines of {%{%, then "%} on the last line', doubleOpeners],
  ];

  const SOURCES: Array<[name: string, source: (count: number) => string]> = [
    ...LINE_SOURCES,
    ['5,000 unclosed openers in one paragraph', inlineOf],
    ['a code block holding 5,000 lines of unclosed openers', fenceOf],
  ];

  /** The median time `fn` and `reference` take on `source`, run one after the other, each under the watchdog. */
  const medians = (source: string, fn: (source: string) => unknown, reference: (source: string) => unknown) => {
    const ours: number[] = [];
    const theirs: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      theirs.push(timed(() => runWithTimeout(() => reference(source), 60000)).ms);
      ours.push(timed(() => runWithTimeout(() => fn(source), 60000)).ms);
    }
    const median = (times: number[]) => times.slice().sort((a, b) => a - b)[Math.floor(times.length / 2)];
    return { ours: median(ours), theirs: median(theirs) };
  };

  /** Fails when `fn` takes more than `RATIO` times as long as `Markdoc.parse` on the same source. */
  const expectAtMostMarkdocsCost = (makeSource: (count: number) => string, fn: (source: string) => unknown) => {
    // Warm up both on a small source, so neither run pays for compiling the code.
    medians(makeSource(COUNT / 10), fn, (source) => Markdoc.parse(source));
    const { ours, theirs } = medians(makeSource(COUNT), fn, (source) => Markdoc.parse(source));
    expect({ ours: Math.round(ours), markdoc: Math.round(theirs), slower: ours > theirs * RATIO }).toEqual({
      ours: Math.round(ours),
      markdoc: Math.round(theirs),
      slower: false,
    });
  };

  test.each(SOURCES)('%s: parseMarkdown takes at most 1.5 times as long as Markdoc.parse', (_name, makeSource) => {
    // The source parses as Markdoc reads it.
    expect(JSON.stringify(parseMarkdown(makeSource(50)))).toBe(JSON.stringify(Markdoc.parse(makeSource(50))));
    expectAtMostMarkdocsCost(makeSource, (source) => parseMarkdown(source));
  }, 180000);

  test.each(LINE_SOURCES)('%s: splitBlocks takes at most 1.5 times as long as Markdoc.parse', (_name, makeSource) => {
    expectAtMostMarkdocsCost(makeSource, (source) => splitBlocks(source));
  }, 180000);
});
