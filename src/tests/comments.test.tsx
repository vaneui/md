import React from 'react';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../components/md';
import { Md as ClientMd, MdStream } from '../client';
import { resolveIncludes } from '../include';
import { untrustedPreset } from '../preset';
import { parseMarkdown } from '../tags';
import { headingAnchors } from '../transform';
import type { MdProps } from '../types';
import { parseYamlFrontmatter } from '../yaml';
import { runWithTimeout } from './runWithTimeout';
import { failOnConsoleError, normalize } from './variableSites';

// What a Markdown file holds for its author and not for its reader: HTML comments and a byte order mark.

failOnConsoleError();

const COMPONENTS: Array<[name: string, Component: React.ComponentType<MdProps>]> = [
  ['<Md>', Md], ['the client <Md>', ClientMd], ['<MdStream>', MdStream],
];

/** The document without the blanks a reader does not see: a removed comment may leave the space on both its sides. */
const shown = (html: string): string => normalize(html).replace(/\s+/g, ' ').replace(/ ?(<\/?(?:p|h\d|li|td|th|div)\b[^>]*>) ?/g, '$1');

const htmlOf = (Component: React.ComponentType<MdProps>, props: MdProps): string[] => {
  const { container, unmount } = render(<Component {...props} />);
  const client = shown(container.innerHTML);
  unmount();
  return [client, shown(renderToStaticMarkup(<Component {...props} />))];
};

const partials = { 'note.md': 'Partial <!-- secret --> text.\n\n<!-- secret -->\n\nPartial end.', 'plain.md': 'Partial text.\n\nPartial end.' };

/** A document with comments, and the same document as its reader sees it. */
const COMMENTS: Array<[name: string, source: string, reader: string]> = [
  ['between two blocks', 'a\n\n<!-- secret -->\n\nb', 'a\n\nb'],
  ['over several lines', 'a\n\n<!--\nsecret\n  secret\n-->\n\nb', 'a\n\nb'],
  ['with a blank line inside', 'a\n\n<!-- secret\n\nsecret -->\n\nb', 'a\n\nb'],
  ['with Markdown inside', 'a\n\n<!--\n# secret\n\n- secret\n\n> secret\n-->\n\nb', 'a\n\nb'],
  ['with a code fence inside', 'a\n\n<!--\n```js\nsecret\n-->\n\nb', 'a\n\nb'],
  ['with tag syntax inside', 'a\n\n<!-- {% partial file="missing" /%} {% if %} {% $secret -->\n\nb', 'a\n\nb'],
  ['at the start of the document', '<!-- secret -->\n\n# Title', '# Title'],
  ['at the end of the document', 'a\n\n<!-- secret -->', 'a'],
  ['as the whole document', '<!-- secret -->', ''],
  ['two in a row', 'a\n\n<!-- secret -->\n<!-- secret -->\n\nb', 'a\n\nb'],
  ['in a sentence', 'a <!-- secret --> b', 'a b'],
  ['in a sentence, over two lines', 'a <!-- secret\nsecret --> b', 'a b'],
  ['twice in a sentence', 'a <!-- secret --> b <!-- secret --> c', 'a b c'],
  ['at the end of a line', 'a <!-- secret -->\nb', 'a\nb'],
  ['with markup inside, in a sentence', 'a <!-- **secret** [x](/y) `z` {% $q %} --> b', 'a b'],
  ['in bold text', '**a <!-- secret --> b**', '**a b**'],
  ['in a heading', '## Title <!-- secret -->', '## Title'],
  ['in a list item', '- a <!-- secret -->\n- b', '- a\n- b'],
  ['on a line of its own in a list item', '- a\n\n  <!-- secret -->\n\n  b', '- a\n\n  b'],
  ['in a quote', '> a <!-- secret -->\n>\n> b', '> a\n>\n> b'],
  ['on a line of its own in a quote', '> a\n>\n> <!-- secret -->\n>\n> b', '> a\n>\n> b'],
  ['in a table cell', '| a <!-- secret --> | b |\n|---|---|\n| c | d <!-- secret --> |', '| a | b |\n|---|---|\n| c | d |'],
  ['in link text', '[a <!-- secret --> b](/x)', '[a b](/x)'],
  // Text next to a comment is the reader's, wherever the comment stands on the line.
  ['before text on its line', '<!-- secret --> visible **text**', 'visible **text**'],
  ['before text on its line, over two lines', '<!-- secret\nsecret --> visible **text**\nnext', 'visible **text**\nnext'],
  ['before text in a list item', '- <!-- secret --> a\n- b', '- a\n- b'],
  ['before text in a quote', '> <!-- secret --> a', '> a'],
  ['around text', '<!-- secret --> a <!-- secret --> b', 'a b'],
];

describe('HTML comments are not shown', () => {
  describe.each(COMPONENTS)('by %s', (_name, Component) => {
    test.each(COMMENTS)('%s', (_case, source, reader) => {
      for (const level of [{}, { presets: [untrustedPreset] }, ...(source.includes('{%') ? [] : [{ tagSyntax: false }])]) {
        const actual = htmlOf(Component, { content: source, ...level });
        expect(actual.join('')).not.toContain('secret');
        expect(actual).toEqual(htmlOf(Component, { content: reader, ...level }));
      }
    });

    test('in a partial', () => {
      const document = (file: string) => `{% partial file="${file}" /%}\n\nInline {% partial file="${file}" /%}`;
      const inline = { 'note.md': 'Partial <!-- secret --> text.', 'plain.md': 'Partial text.' };
      expect(htmlOf(Component, { content: '{% partial file="note.md" /%}', config: { partials } }))
        .toEqual(htmlOf(Component, { content: '{% partial file="plain.md" /%}', config: { partials } }));
      expect(htmlOf(Component, { content: document('note.md'), config: { partials: inline } }))
        .toEqual(htmlOf(Component, { content: document('plain.md'), config: { partials: inline } }));
    });

    test('with tagSyntax={false}, tag syntax around a comment stays as text', () => {
      const [html] = htmlOf(Component, { content: '{% $x %} <!-- secret {% $y %} --> b', tagSyntax: false });
      expect(html).toContain('{% $x %} b');
      expect(html).not.toMatch(/secret|\$y/);
    });

    test.each([
      ['a code block', '```html\n<!-- shown -->\n<p>a</p>\n```'],
      ['a code block over several lines', '```html\n<!--\nshown\n\n-->\n```'],
      ['a tilde code block in a list item', '- a\n\n  ~~~\n  <!-- shown -->\n  ~~~'],
      ['inline code', 'Write `<!-- shown -->` here.'],
      ['an escaped comment', 'a \\<!-- shown --> b'],
    ])('%s still shows its comment', (_case, content) => {
      for (const html of htmlOf(Component, { content })) {
        expect(html).toContain('&lt;!--');
        expect(html).toContain('shown');
        expect(html).toMatch(/shown.*--&gt;/);
      }
    });

    test.each([
      ['on its own line', 'a\n\n<!-- open\n\n## b\n\nc'],
      ['in a sentence', 'a <!-- open\n\n## b\n\nc'],
      ['in a list item', '- a <!-- open\n- b\n\nc'],
      ['next to an arrow', 'a <!-- open -> b\n\nc'],
    ])('one that never ends, %s, hides nothing', (_case, content) => {
      for (const html of htmlOf(Component, { content })) {
        const text = html.replace(/<[^>]*>/g, ' ');
        expect(text).toContain('&lt;!-- open');
        for (const word of ['a', 'b', 'c']) if (new RegExp(`\\b${word}\\b`).test(content)) expect(text).toMatch(new RegExp(`\\b${word}\\b`));
      }
    });
  });

  test('a value that holds a comment keeps it: it is data, not Markdown', () => {
    const content = '---\ntitle: "a <!-- b --> c"\n---\n\nTitle: {% $markdoc.frontmatter.title %}.';
    const { container } = render(<Md content={content} parseFrontmatter={parseYamlFrontmatter} />);
    expect(container.textContent).toBe('Title: a <!-- b --> c.');
  });

  test('a comment in a heading is no part of its id', () => {
    const { container } = render(<Md content={'## Set up <!-- secret -->'} transform={headingAnchors()} />);
    expect(container.querySelector('h2')).toHaveProperty('id', 'set-up');
  });

  test('a fence inside a comment does not keep the includes after it from being resolved', () => {
    const source = '<!--\n```\n-->\n\n{% include "a.md" /%}';
    const resolved = resolveIncludes(source, { filePath: '/docs/index.md', root: '/docs', readFile: () => 'Included.' });
    expect(resolved).toContain('Included.');
  });

  // Untrusted Markdown must not hang the page: Markdoc's own comment rules look for the end from every opener.
  test.each([
    ['in one paragraph', '<!-- a '.repeat(20000)],
    ['on lines of their own', '<!-- a\n'.repeat(20000)],
    ['in blocks of their own', '<!-- a\n\n'.repeat(10000)],
    ['in list items', '- <!-- a\n'.repeat(5000)],
  ])('comments that never end are read in linear time, %s', (_case, content) => {
    expect(() => runWithTimeout(() => parseMarkdown(content), 2500)).not.toThrow();
  });

  // In a stream the parser also asks of every opener whether its item or quote is over.
  test.each([
    ['in one list item that is over', `- a\n\n${'  <!-- b\n'.repeat(40000)}end`],
    ['in paragraphs of one list item that is over', `- a\n\n${'  <!-- b\n\n'.repeat(20000)}end`],
    ['in list items of their own', `${'- <!-- a\n'.repeat(20000)}end`],
    ['in one quote that is over', `${'> <!-- a\n'.repeat(40000)}# end`],
    ['in an item and in an item in it, by turns', `- a\n${'  - <!-- b\n  <!-- c\n'.repeat(10000)}end`],
  ])('comments that never end take MdStream at most 3 times as long to read as <Md>, %s', (_case, content) => {
    const fastest = (streaming: boolean) =>
      Math.min(
        ...[1, 2, 3].map(() =>
          runWithTimeout(() => {
            const start = performance.now();
            parseMarkdown(content, { streaming });
            return performance.now() - start;
          }, 5000),
        ),
      );
    const md = fastest(false);
    expect(fastest(true) / md).toBeLessThan(3);
  });
});

describe('a comment in a stream', () => {
  const steps = (content: string, visit: (text: string, length: number) => void) => {
    const { container, rerender } = render(<MdStream content="" />);
    for (let length = 1; length <= content.length; length++) {
      rerender(<MdStream content={content.slice(0, length)} />);
      visit(container.textContent ?? '', length);
    }
    expect(shown(container.innerHTML)).toBe(htmlOf(Md, { content })[0]);
  };

  test.each([
    ['between two blocks', 'Before.\n\n<!-- secret note\nsecret -->\n\nAfter.'],
    ['in a sentence', 'Before <!-- secret --> after.'],
    ['in a list item', '- Before <!-- secret -->\n- After'],
    ['at the start', '<!-- secret -->\n\n# After'],
    ['on lines of its own in a list item', '- Before\n- <!-- secret\n  secret -->\n- After'],
    ['over a list in a list item', '- Before\n- <!-- secret\n  - secret -->\n- After'],
    ['over a line that goes on without indentation, in a list item', '- <!-- secret\nsecret -->\n- After'],
    ['on lines of its own in a quote', '> <!-- secret\n> secret -->\n>\n> After'],
    ['over a line that goes on without its marker, in a quote', '> <!-- secret\nsecret -->\n\nAfter'],
    ['in a list item in a quote', '> - <!-- secret\n>   secret -->\n> - After'],
  ])('%s: its words never show while it is written', (_case, content) => {
    steps(content, (text, length) => {
      if (/<!--|\bs/.test(text)) throw new Error(`After ${length} characters the page shows ${JSON.stringify(text)}`);
    });
  });

  test('a code block shows its comment while it is written', () => {
    const content = '```html\n<!-- shown -->\n<p>a</p>\n```\n\nAfter.';
    steps(content, (text, length) => {
      const written = content.slice(0, length);
      if (written.includes('<!-- shown -->')) expect(text).toContain('<!-- shown -->');
    });
  });

  // `¦` stands where the item or the quote of the comment is over: no `-->` after it can end the comment.
  const CONTAINER_ENDS: Array<[name: string, source: string]> = [
    ['the next item', '- a\n- <!-- note\n-¦ b\n- c'],
    ['the next item, before a last line without a line break', '- <!-- note\n-¦ b'],
    ['the next item of a numbered list', '1. <!-- note\n2.¦ b\n3. c'],
    ['the next item of a nested list', '- a\n  - <!-- note\n  -¦ b\n- c'],
    ['the next item of the list around it', '- a\n  - <!-- note\n-¦ b\n- c'],
    ['the next item, after a paragraph of its own item', '- a\n\n  <!-- note\n-¦ b'],
    ['the next item, after a list in the comment', '- <!-- note\n  - note\n-¦ b'],
    ['the next item of a list in a quote', '> - <!-- note\n> -¦ b\n> - c'],
    ['the next item, after a quote in the item', '- > <!-- note\n-¦ b\n- c'],
    ['a heading after a list', '- <!-- note\n#¦ b\nc'],
    ['a code block after a list', '- <!-- note\n```¦js\nb\n```'],
    ['a quote after a list', '- <!-- note\n>¦ b'],
    ['a list after a quote', '> <!-- note\n-¦ b\n- c'],
    ['a heading after a quote', '> <!-- note\n> note\n#¦ b\nc'],
    ['a list in a condition', '{% if true %}\n- <!-- note\n-¦ b\n{% /if %}'],
  ];

  /** The elements without their attributes, for a message that can be read. */
  const bare = (html: string): string => html.replace(/<(\/?[a-z]\w*)(?:"[^"]*"|[^">])*>/g, '<$1>');

  test.each(CONTAINER_ENDS)('one that can no longer end, since its list item or quote is over, reads as in <Md>: %s', (_case, marked) => {
    const end = marked.indexOf('¦');
    const content = marked.replace('¦', '');
    const wrong: string[] = [];
    for (const level of [{}, { presets: [untrustedPreset] }, ...(content.includes('{%') ? [] : [{ tagSyntax: false }])]) {
      const { container, rerender, unmount } = render(<MdStream content="" {...level} />);
      for (let length = 1; length <= content.length; length++) {
        const written = content.slice(0, length);
        rerender(<MdStream content={written} {...level} />);
        const html = shown(container.innerHTML);
        if (length < end) {
          // The end of the comment may still come.
          if (written.includes('<!--') && /&lt;!--|note/.test(html)) wrong.push(`${JSON.stringify(written)} shows ${bare(html)}`);
          continue;
        }
        // A marker alone may still become the text of a lazy line, or the start of `-->`.
        if (!/\w/.test(content.slice(end, length))) continue;
        const [client, server] = htmlOf(Md, { content: written, ...level });
        if (html !== client) wrong.push(`${JSON.stringify(written)} shows ${bare(html)}, not ${bare(client)}`);
        if (length === content.length && htmlOf(MdStream, { content, ...level })[1] !== server) wrong.push('the server markup differs');
      }
      unmount();
    }
    expect(wrong.slice(0, 2)).toEqual([]);
  });

  test('two that never end, in two items: the first is text once its item is over, the second is still hidden', () => {
    const { container, rerender } = render(<MdStream content={'- <!-- first\n- <!-- second'} />);
    expect([...container.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['<!-- first', '']);
    rerender(<MdStream content={'- <!-- first\n- <!-- second\n- third'} />);
    expect([...container.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['<!-- first', '<!-- second', 'third']);
  });

  test.each([
    ['before a heading and a list', '<!-- note\n# note\n- note\n- note\n\n', 'After.'],
    ['in a list item, before a blank line in the item', '- a\n- <!-- note\n\n', '  b\n- c'],
  ])('one that never ends is hidden until the next blank line, %s', (_case, hidden, rest) => {
    const { container, rerender } = render(<MdStream content="" />);
    for (let length = hidden.indexOf('<!--') + 4; length < hidden.length; length++) {
      rerender(<MdStream content={hidden.slice(0, length)} />);
      expect(container.textContent).not.toMatch(/<!--|note/);
    }
    for (let length = hidden.length; length <= hidden.length + rest.length; length++) {
      const content = (hidden + rest).slice(0, length);
      rerender(<MdStream content={content} />);
      expect(shown(container.innerHTML)).toBe(htmlOf(Md, { content })[0]);
    }
  });

  test('one that never ends hides no later paragraph', () => {
    const content = 'Before <!-- open\n\nSecond.\n\nThird.';
    steps(content, (text, length) => {
      expect(text).toContain('Before'.slice(0, length));
      if (content.slice(0, length).includes('Second.')) expect(text).toContain('Second.');
    });
  });
});

describe('a byte order mark', () => {
  const BOM = '\uFEFF';
  const DOCUMENTS: Array<[name: string, source: string]> = [
    ['a heading', '# Title\n\nText.'],
    ['a list', '- a\n- b'],
    ['a code block', '```js\nx\n```'],
    ['a quote', '> a'],
    ['a table', '| a |\n|---|\n| b |'],
    ['a paragraph', 'Text.'],
    ['frontmatter', '---\ntitle: T\n---\n\n# {% $markdoc.frontmatter.title %}'],
  ];

  describe.each(COMPONENTS)('is not part of the first line, by %s', (_name, Component) => {
    test.each(DOCUMENTS)('%s', (_case, content) => {
      const props = { parseFrontmatter: parseYamlFrontmatter };
      expect(htmlOf(Component, { ...props, content: BOM + content })).toEqual(htmlOf(Component, { ...props, content }));
    });

    test('with tagSyntax={false} and in a partial', () => {
      expect(htmlOf(Component, { content: `${BOM}# Title`, tagSyntax: false })).toEqual(htmlOf(Component, { content: '# Title', tagSyntax: false }));
      const content = '{% partial file="x" /%}';
      expect(htmlOf(Component, { content, config: { partials: { x: `${BOM}# Title` } } }))
        .toEqual(htmlOf(Component, { content, config: { partials: { x: '# Title' } } }));
    });
  });

  test('only the first one goes: text keeps the ones an author wrote', () => {
    const { container } = render(<Md content={`${BOM}a${BOM}b`} />);
    expect(container.textContent).toBe(`a${BOM}b`);
  });
});
