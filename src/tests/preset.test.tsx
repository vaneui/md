import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Md } from '../components/md';
import { Md as ClientMd, MdStream } from '../client';
import { createMd } from '../createMd';
import { mergePresets, untrustedPreset, type MdPreset } from '../preset';
import { parseYamlFrontmatter } from '../yaml';
import type { HighlightFn } from '../renderContext';

const hlA: HighlightFn = (code) => <div data-testid="hlA">{code}</div>;
const hlB: HighlightFn = (code) => <div data-testid="hlB">{code}</div>;

describe('mergePresets', () => {
  it('folds highlight (last wins), merges config, and composes transforms in order', () => {
    const order: string[] = [];
    const p1: MdPreset = { highlight: hlA, tags: { a: 1 }, transform: (t) => { order.push('t1'); return t; } };
    const p2: MdPreset = { highlight: hlB, tags: { b: 2 }, transform: (t) => { order.push('t2'); return t; } };
    const resolved = mergePresets(p1, p2);
    expect(resolved.highlight).toBe(hlB);
    expect(resolved.config?.tags).toEqual({ a: 1, b: 2 });
    resolved.transform!(null as any);
    expect(order).toEqual(['t1', 't2']);
  });

  it('warns in dev on a conflicting key and last wins', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const resolved = mergePresets({ tags: { dup: 1 } }, { tags: { dup: 2 } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tags.dup'));
    expect(resolved.config?.tags).toEqual({ dup: 2 });
    warn.mockRestore();
  });
});

describe('createMd().use() + presets prop', () => {
  it('bakes a highlight preset into a component', () => {
    const Doc = createMd().use({ highlight: hlA });
    render(<Doc content={'```ts\nx\n```'} />);
    expect(screen.getByTestId('hlA')).toBeInTheDocument();
  });

  it('supports the presets prop directly on <Md>', () => {
    render(<Md content={'```ts\nx\n```'} presets={[{ highlight: hlA }]} />);
    expect(screen.getByTestId('hlA')).toBeInTheDocument();
  });

  it('lets an explicit prop win over a preset value', () => {
    const Doc = createMd().use({ highlight: hlA });
    render(<Doc content={'```ts\nx\n```'} highlight={hlB} />);
    expect(screen.queryByTestId('hlA')).toBeNull();
    expect(screen.getByTestId('hlB')).toBeInTheDocument();
  });
});

describe('untrustedPreset', () => {
  const registry = {
    Link: (p: any) => <a data-testid="lnk" href={p.href}>{p.children}</a>,
  };
  const md = ['```vaneui', 'Link:', '  href: ftp://files.example', '  text: Click', '```'].join('\n');

  it('applies strictSanitizePolicy: drops an ftp: href the floor would allow', () => {
    render(
      <Md content={md} presets={[untrustedPreset]} parseFrontmatter={parseYamlFrontmatter} components={registry} />,
    );
    expect(screen.getByTestId('lnk')).not.toHaveAttribute('href');
  });

  it('without the preset, the floor still allows ftp: (only script protocols are blocked)', () => {
    render(<Md content={md} parseFrontmatter={parseYamlFrontmatter} components={registry} />);
    expect(screen.getByTestId('lnk')).toHaveAttribute('href', 'ftp://files.example');
  });
});

describe("a preset's styles", () => {
  afterEach(() => jest.restoreAllMocks());

  /** The first `<style>` element in what a component returns. */
  const styleElement = (node: React.ReactNode): React.ReactElement<Record<string, any>> | undefined => {
    if (Array.isArray(node)) return node.map(styleElement).find(Boolean);
    if (!React.isValidElement<Record<string, any>>(node)) return undefined;
    return node.type === 'style' ? node : styleElement(node.props.children);
  };

  /** The server HTML React 18, in the peer range, writes for it: text escaped, as in any other element. */
  const react18Html = (element: React.ReactElement<Record<string, any>>): string => {
    const raw = element.props.dangerouslySetInnerHTML?.__html;
    const escaped = React.Children.toArray(element.props.children).join('')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
    return `<style>${raw ?? escaped}</style>`;
  };

  const css = '.vaneui-md > p::before { content: "a & \'b\' < c"; }';

  it('reach the browser as they are written, also in the server HTML of React 18', () => {
    const element = styleElement((Md as (props: object) => React.ReactNode)({ content: 'a', presets: [{ styles: css }] }));
    expect(react18Html(element!)).toBe(`<style>${css}</style>`);
  });

  describe.each([['<Md>', Md], ['the client <Md>', ClientMd], ['<MdStream>', MdStream]] as const)('by %s', (_name, Component) => {
    it('are one style element with the css as written, in server HTML and after hydration', () => {
      const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
      const document_ = <Component content="Text." presets={[{ styles: css }, { styles: 'p { color: red; }' }]} />;
      const host = document.createElement('div');
      host.innerHTML = renderToString(document_);
      expect([...host.querySelectorAll('style')].map((style) => style.textContent)).toEqual([`${css}\np { color: red; }`]);
      let root!: Root;
      act(() => {
        root = hydrateRoot(host, document_);
      });
      expect(host.querySelector('style')?.textContent).toBe(`${css}\np { color: red; }`);
      expect(errors).not.toHaveBeenCalled();
      act(() => root.unmount());
    });

    it.each([
      ['a closing tag', 'p { color: red; } </style><script>alert(1)</script>'],
      ['in capitals', 'p { color: red; } </STYLE><img src=x onerror=alert(1)>'],
      ['with a space in it', 'p { color: red; } </style ><script>alert(1)</script>'],
      ['with a slash after it', 'p { color: red; } </style/><script>alert(1)</script>'],
      ['in a string', 'p::before { content: "</style><script>alert(1)</script>"; }'],
      ['twice', '</style></style><script>alert(1)</script>'],
      ['split in two', '</sty</style>le><script>alert(1)</script>'],
    ])('cannot end the style element: %s', (_kind, styles) => {
      const document_ = <Component content="Text." presets={[{ styles }]} />;
      const host = document.createElement('div');
      host.innerHTML = renderToString(document_);
      const { container } = render(document_);
      for (const root of [host, container]) {
        expect(root.querySelectorAll('style')).toHaveLength(1);
        expect(root.querySelectorAll('script, img')).toHaveLength(0);
        expect(root.querySelector('.vaneui-md')?.textContent).toBe('Text.');
        expect(root.querySelector('style')?.nextElementSibling).toBe(root.querySelector('.vaneui-md'));
      }
      // The same bytes on both sides, or React replaces the element when it hydrates.
      expect(host.querySelector('style')?.textContent).toBe(container.querySelector('style')?.textContent);
    });
  });

  it('that try to end the element cannot do so in the server HTML of React 18', () => {
    const styles = 'p { color: red; } </style><script>alert(1)</script>';
    const element = styleElement((Md as (props: object) => React.ReactNode)({ content: 'a', presets: [{ styles }] }));
    const host = document.createElement('div');
    host.innerHTML = react18Html(element!);
    expect(host.children).toHaveLength(1);
    expect(host.querySelector('style')?.textContent).toContain('p { color: red; }');
    expect(react18Html(element!)).not.toContain('&gt;');
  });
});
