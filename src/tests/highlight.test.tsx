import React from 'react';
import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../components/md';
import { Md as ClientMd, MdStream } from '../client';
import { defaultRegistry } from '../registry';
import { parseYamlFrontmatter } from '../yaml';
import type { HighlightFn } from '../renderContext';

const fakeHighlight: HighlightFn = (code, language) => (
  <div data-testid="hl" data-lang={language ?? ''}>{code}</div>
);

describe('highlight hook', () => {
  it('renders code fences through the highlight hook when provided', () => {
    const md = ['```ts', 'const x = 1;', '```'].join('\n');
    render(<Md content={md} highlight={fakeHighlight} />);
    const hl = screen.getByTestId('hl');
    expect(hl).toHaveAttribute('data-lang', 'ts');
    expect(hl.textContent).toContain('const x = 1;');
  });

  it('falls back to a plain <pre> when no hook is provided', () => {
    const md = ['```ts', 'const x = 1;', '```'].join('\n');
    const { container } = render(<Md content={md} />);
    expect(screen.queryByTestId('hl')).toBeNull();
    expect(container.querySelector('pre')).toBeInTheDocument();
  });

  it('does not route vaneui fences through the highlight hook', () => {
    const md = ['```vaneui', 'Text: Hi', '```'].join('\n');
    render(
      <Md
        content={md}
        highlight={fakeHighlight}
        parseFrontmatter={parseYamlFrontmatter}
        components={{ Text: ({ children }: any) => <p data-testid="vaneui-text">{children}</p> }}
      />,
    );
    expect(screen.queryByTestId('hl')).toBeNull();
    expect(screen.getByTestId('vaneui-text')).toHaveTextContent('Hi');
  });

  it('lets a config.components.MdFence override win over the hook', () => {
    const md = ['```ts', 'x', '```'].join('\n');
    const CustomFence = ({ content }: any) => <div data-testid="custom-fence">{content}</div>;
    render(
      <Md content={md} highlight={fakeHighlight} config={{ components: { MdFence: CustomFence } }} />,
    );
    expect(screen.queryByTestId('hl')).toBeNull();
    expect(screen.getByTestId('custom-fence')).toHaveTextContent('x');
  });
});

describe('the rest of the fence info reaches the highlighter as meta', () => {
  /** What the highlighter was called with, by every way to render a document. */
  const callsFor = (content: string, props: Partial<React.ComponentProps<typeof Md>> = {}) => {
    const all: unknown[][][] = [];
    for (const Component of [Md, ClientMd, MdStream]) {
      const calls: unknown[][] = [];
      const highlight: HighlightFn = (...args) => {
        calls.push([args[0], args[1], args[2]]);
        return <pre>{args[0]}</pre>;
      };
      const { container, unmount } = render(<Component content={content} highlight={highlight} {...props} />);
      expect(container.querySelectorAll('[meta], [title]')).toHaveLength(0);
      unmount();
      renderToStaticMarkup(<Component content={content} highlight={highlight} {...props} />);
      expect(calls.length).toBeGreaterThan(1);
      for (const call of calls) expect(call).toEqual(calls[0]);
      all.push([calls[0]]);
    }
    expect(all[1]).toEqual(all[0]);
    expect(all[2]).toEqual(all[0]);
    return all[0][0];
  };

  it.each([
    ['a title and lines', '```js title="x" {1,3}\na\n```', 'title="x" {1,3}'],
    ['a tilde fence', '~~~js showLineNumbers\na\n~~~', 'showLineNumbers'],
    ['more spaces around it', '```js   title="a b"   \na\n```', 'title="a b"'],
    ['spaces inside it', '```js a  b\na\n```', 'a  b'],
    ['with an annotation after it', '```js title="x" {% id="code" %}\na\n```', 'title="x"'],
    ['in a list item', '- ```js {2}\n  a\n  ```', '{2}'],
    ['in a quote', '> ```js {2}\n> a\n> ```', '{2}'],
    ['in a partial', '{% partial file="code" /%}', '{2}'],
    ['a template literal', '```js title=${a}\na\n```', 'title=${a}'],
  ])('%s', (_name, content, meta) => {
    expect(callsFor(content, { config: { partials: { code: '```js {2}\na\n```' } } })).toEqual(['a\n', 'js', meta]);
  });

  it.each([
    ['a language alone', '```js\na\n```', 'js'],
    ['a language and spaces', '```js  \na\n```', 'js'],
    ['an annotation alone', '```js {% id="code" %}\na\n```', 'js'],
    ['no info at all', '```\na\n```', undefined],
  ])('%s has none', (_name, content, language) => {
    const [code, given, meta] = callsFor(content);
    expect([code, given || undefined, meta]).toEqual(['a\n', language, undefined]);
  });

  it('an annotation next to it still applies to the code block', () => {
    const { container } = render(<Md content={'```js title="x" {% id="code" %}\na\n```'} highlight={fakeHighlight} />);
    expect(container.querySelector('#code')).toContainElement(screen.getByTestId('hl'));
  });

  it('with tagSyntax={false} it is the info as written', () => {
    expect(callsFor('```js title="x" {% a %}\na\n```', { tagSyntax: false })).toEqual(['a\n', 'js', 'title="x" {% a %}']);
  });

  it('is text or nothing, whatever an annotation sets', () => {
    for (const value of ['{a: 1}', '[1]', '5', 'true', 'null']) {
      const [, , meta] = callsFor(`\`\`\`js {% meta=${value} %}\na\n\`\`\``);
      expect(typeof meta).toMatch(/^(?:string|undefined)$/);
    }
  });

  it('reaches a highlighter from a preset, and a custom MdFence', () => {
    const highlight = jest.fn(((code) => <pre>{code}</pre>) as HighlightFn);
    render(<Md content={'```js {2}\na\n```'} presets={[{ highlight }]} />);
    expect(highlight).toHaveBeenCalledWith('a\n', 'js', '{2}');

    const seen: unknown[] = [];
    const CustomFence = ({ language, meta }: { language?: string; meta?: string }) => {
      seen.push([language, meta]);
      return null;
    };
    render(<Md content={'```js {2}\na\n```'} config={{ components: { MdFence: CustomFence } }} />);
    expect(seen).toEqual([['js', '{2}']]);
  });

  it('is left out of the page without a highlighter, and of a vaneui fence', () => {
    const plain = render(<Md content={'```js title="x"\na\n```'} />).container;
    expect(plain.innerHTML).toBe(render(<Md content={'```js\na\n```'} />).container.innerHTML);

    const props = { parseFrontmatter: parseYamlFrontmatter, components: defaultRegistry };
    const spec = render(<Md {...props} content={'```vaneui title="x"\nText: Hi\n```'} />).container;
    expect(spec.innerHTML).toBe(render(<Md {...props} content={'```vaneui\nText: Hi\n```'} />).container.innerHTML);
    expect(spec.textContent).toBe('Hi');
  });

  it('a change of the meta alone highlights the block again in a stream', () => {
    const calls: unknown[] = [];
    const highlight: HighlightFn = (code, _language, meta) => {
      calls.push(meta);
      return <pre>{code}</pre>;
    };
    const { rerender } = render(<MdStream content={'```js {1}\na\n```'} highlight={highlight} />);
    rerender(<MdStream content={'```js {2}\na\n```'} highlight={highlight} />);
    expect(calls).toEqual(['{1}', '{2}']);
  });
});
