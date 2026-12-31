import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { RenderableTreeNode, Tag } from '@markdoc/markdoc';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { untrustedPreset } from '../preset';
import { defaultRegistry } from '../registry';
import { MdStream } from '../stream';
import { headingAnchors, rewriteLinks, type MdTransform } from '../transform';
import type { MdProps } from '../types';
import { parseYamlFrontmatter } from '../yaml';
import { runWithTimeout } from './runWithTimeout';
import { CONTENT_SITES, PARTIALS, clientHtml, failOnConsoleError, sameDom, serverHtml, sitesDocument } from './variableSites';

// App data may hold lists in lists thousands of levels deep. A walk by recursion overflows the stack on them.

const RENDERERS: Array<[name: string, renderMd: (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['<MdStream>', (props) => <MdStream {...props} />],
];

/** `levels` lists around `inner`. */
const nested = (levels: number, inner: unknown = 'deep'): unknown => {
  let value = inner;
  for (let level = 0; level < levels; level++) value = [value];
  return value;
};

const DEEP: Array<[name: string, value: () => unknown]> = [
  ['a text in lists 20,000 deep', () => nested(20_000)],
  ['an empty list in lists 20,000 deep', () => nested(20_000, [])],
  ['a list in lists 200 deep, past what is shown', () => nested(200)],
];

const withValue = (x: unknown, content: string): MdProps => ({ content, config: { variables: { x }, partials: PARTIALS } });

describe('a variable that holds lists nested very deep', () => {
  failOnConsoleError();

  describe.each(DEEP)('%s', (_name, value) => {
    describe.each(RENDERERS)('%s', (_renderer, renderMd) => {
      test.each(CONTENT_SITES.map((site) => [site.name, site] as const))('%s: the rest of the page renders, as with an empty list', (_site, site) => {
        const content = sitesDocument('$x', [site]);
        for (const presets of [[], [untrustedPreset]]) {
          const props = { ...withValue(value(), content), presets };
          for (const html of [clientHtml, serverHtml]) expect(html(renderMd(props))).toBe(html(renderMd({ ...withValue([], content), presets })));
        }
      });
    });

    test('from the frontmatter prop, and put in the page by a transform hook', () => {
      const push: MdTransform = (tree) => {
        ((tree as Tag).children[0] as Tag).children.push(value() as RenderableTreeNode);
        return tree;
      };
      for (const [, renderMd] of RENDERERS) {
        serverHtml(renderMd({ content: 'Before {% $markdoc.frontmatter.x %} after.\n\nThe end.', frontmatter: { x: value() } }));
        serverHtml(renderMd({ content: 'Before.\n\nThe end.', transform: push }));
      }
    });

    test('next to an image', () => {
      const props = withValue(value(), '![icon](i.svg) {% $x %}\n\nThe end.');
      for (const [, renderMd] of RENDERERS) {
        const { container, unmount } = runWithTimeout(() => render(renderMd(props)), 10000);
        expect(container.querySelector('img')).toHaveAttribute('alt', 'icon');
        expect(container).toHaveTextContent('The end.');
        unmount();
        expect(runWithTimeout(() => renderToStaticMarkup(renderMd(props)), 10000)).toMatch(/alt="icon".*The end\./);
      }
    });

    test.each<[name: string, transform: MdTransform, expected: RegExp]>([
      ['headingAnchors()', headingAnchors(), /<h1[^>]* id="heading/],
      ['headingAnchors({ link: true })', headingAnchors({ link: true }), /href="#heading/],
      ['rewriteLinks()', rewriteLinks((href) => `/docs${href}`), /href="\/docs\/x"/],
    ])('with the hook %s, which walks the page', (_hook, transform, expected) => {
      const props = { ...withValue(value(), '# Heading {% $x %}\n\nA [link {% $x %}](/x) and {% $x %}.\n\nThe end.'), transform };
      for (const [, renderMd] of RENDERERS) expect(serverHtml(renderMd(props))).toMatch(expected);
    });

    test('streamed one character at a time, with a vaneui fence after it: every step renders, and it ends equal to <Md>', () => {
      const x = value();
      const base = { ...withValue(x, ''), components: defaultRegistry, parseFrontmatter: parseYamlFrontmatter };
      const content = 'Before {% $x %} after.\n\n- Item {% $x %}\n\n```vaneui\nCard:\n  - Text: In a card\n```\n\nThe end.';
      const { container, rerender } = render(<MdStream {...base} content="" />);
      for (let length = 1; length <= content.length; length++) {
        const written = content.slice(0, length);
        runWithTimeout(() => act(() => rerender(<MdStream {...base} content={written} />)), 10000);
        expect(container.textContent).toContain('Before'.slice(0, length));
        if (written.includes('after.')) expect(container.textContent).toContain('after.');
        if (written.includes('In a card\n')) expect(container.querySelector('.vane-card')).toHaveTextContent('In a card');
      }
      expect(sameDom(container, render(<Md {...base} content={content} />).container)).toBe(true);
    });
  });

  test('an image next to a word in lists stays on the line at every depth the word shows at', () => {
    const shownAt: number[] = [];
    const alone: number[] = [];
    for (const depth of [0, 1, 10, 50, 97, 98, 99, 100, 101, 102]) {
      const { container, unmount } = render(<Md {...withValue(nested(depth, 'word'), '![icon](i.svg) {% $x %}')} />);
      if (container.textContent!.includes('word')) {
        shownAt.push(depth);
        if (!container.querySelector('img')!.classList.contains('inline-block')) alone.push(depth);
      }
      unmount();
    }
    expect(shownAt).toEqual(expect.arrayContaining([0, 1, 10, 50, 97]));
    expect(alone).toEqual([]);
  });
});
