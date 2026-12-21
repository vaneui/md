import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import Markdoc, { type RenderableTreeNode } from '@markdoc/markdoc';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { composeTransforms, headingAnchors, type MdTransform } from '../transform';
import { untrustedPreset } from '../preset';
import { parseYamlFrontmatter } from '../yaml';
import type { MdProps } from '../types';
import { TAG_SHAPE_PAYLOADS } from './fencePayloads';
import { runWithTimeout } from './runWithTimeout';
import { FORBIDDEN_SELECTOR, expectInert, failOnConsoleError, normalize, sameDom } from './variableSites';

// What a `transform` hook returns is rendered as it is. A hook that returns a copy of the tree made
// with JSON (`JSON.parse(JSON.stringify(tree))`) or with `structuredClone` returns plain objects in
// place of Markdoc's tags: `{$$mdtype: "Tag", name, attributes, children}`, which is what data shaped
// like a tag looks like too. 1.7.0 rendered such a copy as tags (and so rendered data shaped like a
// tag); since tag shapes are made inert, the copy's root became an empty map, and React threw
// "Objects are not valid as a React child (found: object with keys {})": the whole document rendered
// nothing, under `<Md>`, the client `Md` and `MdStream`, in client and server markup. A hook that
// returns `{}`, or a spread copy of the root tag, threw the same.
//
// The document never throws: whatever the hook returns renders, as nothing, as text, or as an error
// card naming the cause (not pinned). The copy's plain objects stay data, never tags: data shaped
// like a tag that a hook adds to the copy renders no forbidden element or attribute. A hook that
// builds real tags again from the copy (`new Markdoc.Tag(...)`) renders the document as before.

/** A document with most of the nodes Markdown has, ending in "The end.". */
const DOCUMENT = [
  '# Title',
  'Paragraph with *em*, **strong**, `code` and [a link](/x).',
  '- One\n- Two',
  '| A | B |\n|---|---|\n| 1 | 2 |',
  '```js\nconst a = 1;\n```',
  '> Quote',
  'The end.',
].join('\n\n');

/** The tree as JSON gives it back: plain objects in place of tags. */
const jsonCopy = (tree: RenderableTreeNode): RenderableTreeNode => JSON.parse(JSON.stringify(tree));

/**
 * The tree as `structuredClone` gives it back in a browser: lists and plain objects of each object's
 * own keys, class instances (a Markdoc tag) included. jsdom has no `structuredClone`, so the copy is
 * made here the way it does it.
 */
const structuredCopy = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(structuredCopy);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, structuredCopy(item)]));
};

/** Real tags again, built with `Markdoc.Tag` from a copy's plain objects. */
const rebuild = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(rebuild);
  if (typeof value !== 'object' || value === null) return value;
  const node = value as { $$mdtype?: unknown; name: string; attributes: Record<string, unknown>; children: unknown[] };
  if (node.$$mdtype !== 'Tag') return value;
  return new Markdoc.Tag(node.name, node.attributes, rebuild(node.children) as RenderableTreeNode[]);
};

/** A value's YAML text as JavaScript, as `parseYamlFrontmatter` reads it. */
const valueOf = (yaml: string): unknown => parseYamlFrontmatter(`x: ${yaml}`).x;

const COPIES: Array<[name: string, hook: MdTransform]> = [
  ['a JSON copy of the tree', jsonCopy],
  ['a copy of the tree as structuredClone makes it', (tree) => structuredCopy(tree) as RenderableTreeNode],
  ['headingAnchors(), then a JSON copy, through composeTransforms', composeTransforms([headingAnchors(), jsonCopy])!],
  ['a spread copy of the root tag', (tree) => ({ ...(tree as object) }) as RenderableTreeNode],
];

/** Roots that are no tag, as a hook can return them. React threw on a map; the others rendered before the change. */
const OTHER_ROOTS: Array<[name: string, hook: MdTransform]> = [
  ['an empty map', () => ({}) as unknown as RenderableTreeNode],
  ['a map', () => ({ a: 1 }) as unknown as RenderableTreeNode],
  ['null (passes before the change)', () => null as unknown as RenderableTreeNode],
  ['undefined (passes before the change)', () => undefined as unknown as RenderableTreeNode],
  ['a string (passes before the change)', () => 'Text from a hook. The end.' as unknown as RenderableTreeNode],
  ['a number (passes before the change)', () => 42 as unknown as RenderableTreeNode],
  ['a list of tags (passes before the change)', (tree) => [tree, new Markdoc.Tag('p', {}, ['Added.'])] as unknown as RenderableTreeNode],
  ['a list holding a tag and a JSON copy of it (passes before the change)', (tree) => [tree, jsonCopy(tree)] as unknown as RenderableTreeNode],
  ['an empty list (passes before the change)', () => [] as unknown as RenderableTreeNode],
];

type Renderer = [name: string, renderMd: (props: MdProps) => React.ReactElement];

const RENDERERS: Renderer[] = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const LEVELS: Array<[name: string, props: Partial<MdProps>]> = [
  ['the default config', {}],
  ['untrustedPreset', { presets: [untrustedPreset] }],
];

/** Renders `element` in a client render and as server markup: nothing throws, nothing forbidden shows. Returns both markups. */
const renders = (element: React.ReactElement): { client: string; server: string } =>
  runWithTimeout(() => {
    const { container, unmount } = render(element);
    expectInert(container);
    const client = normalize(container.innerHTML);
    unmount();
    let server = '';
    expect(() => {
      server = renderToStaticMarkup(element);
    }).not.toThrow();
    const host = document.createElement('div');
    host.innerHTML = server;
    expectInert(host);
    return { client, server: normalize(server) };
  }, 10000);

/** Feeds `MdStream` the document one character at a time: no step throws or shows a forbidden element. */
const streams = (props: MdProps): HTMLElement => {
  const content = props.content;
  const { container, rerender } = render(<MdStream {...props} content="" />);
  const found: Array<[number, string]> = [];
  for (let end = 1; end <= content.length; end += 1) {
    runWithTimeout(() => act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />)), 10000);
    for (const element of container.querySelectorAll(FORBIDDEN_SELECTOR)) found.push([end, element.outerHTML.slice(0, 60)]);
  }
  expect(found).toEqual([]);
  return container;
};

describe('a transform hook that returns a copy of the tree', () => {
  failOnConsoleError();

  describe.each(LEVELS)('with %s', (_levelName, level) => {
    describe.each(RENDERERS)('%s', (_rendererName, renderMd) => {
      test.each(COPIES)('%s: the document renders without an error, client and server markup', (_name, transform) => {
        renders(renderMd({ ...level, content: DOCUMENT, transform }));
      });
    });
  });

  test.each(COPIES)('%s: MdStream renders every step of the document streamed one character at a time', (_name, transform) => {
    streams({ content: DOCUMENT, transform, presets: [untrustedPreset] });
  });

  describe("the copy's tags are data: data shaped like a tag that the hook adds to the copy renders no forbidden element or attribute", () => {
    /** A JSON copy with `value` added to the root's children and to the first paragraph's. */
    const addTo = (value: unknown): MdTransform => (tree) => {
      const copy = jsonCopy(tree) as unknown as { children: unknown[] };
      copy.children.push(value);
      const paragraph = copy.children.find((child) => (child as { name?: unknown })?.name === 'MdParagraph') as { children: unknown[] } | undefined;
      paragraph?.children.push(value);
      return copy as unknown as RenderableTreeNode;
    };

    test.each(TAG_SHAPE_PAYLOADS.map((payload) => [payload.name, payload.yaml] as const))('%s (client and server markup of <Md>, the client <Md> and MdStream)', (_name, yaml) => {
      for (const [, renderMd] of RENDERERS) renders(renderMd({ content: DOCUMENT, transform: addTo(valueOf(yaml)), presets: [untrustedPreset] }));
    });
  });

  describe('a hook that builds real tags again from the copy renders the document as without the hook (passes before the change)', () => {
    const CASES: Array<[name: string, plain: MdTransform | undefined, rebuilt: MdTransform]> = [
      ['from a JSON copy', undefined, (tree) => rebuild(jsonCopy(tree)) as RenderableTreeNode],
      ['from a structuredClone copy', undefined, (tree) => rebuild(structuredCopy(tree)) as RenderableTreeNode],
      ['after headingAnchors()', headingAnchors(), composeTransforms([headingAnchors(), (tree) => rebuild(jsonCopy(tree)) as RenderableTreeNode])!],
    ];

    describe.each(RENDERERS)('%s', (_rendererName, renderMd) => {
      test.each(CASES)('%s: client and server markup', (_name, plain, rebuilt) => {
        const expected = renders(renderMd({ content: DOCUMENT, transform: plain }));
        const received = renders(renderMd({ content: DOCUMENT, transform: rebuilt }));
        expect(received).toEqual(expected);
        expect(received.server).toMatch(/<h1[^>]*>Title<\/h1>/);
        expect(received.server).toContain('The end.');
      });
    });

    test.each(CASES)('%s: MdStream streamed one character at a time ends equal to <Md>', (_name, plain, rebuilt) => {
      const container = streams({ content: DOCUMENT, transform: rebuilt });
      const reference = render(<Md content={DOCUMENT} transform={plain} />);
      expect(sameDom(container, reference.container)).toBe(true);
    });
  });
});

describe('a transform hook that returns a root that is no tag', () => {
  failOnConsoleError();

  describe.each(RENDERERS)('%s', (_rendererName, renderMd) => {
    test.each(OTHER_ROOTS)('%s: the document renders without an error, client and server markup', (_name, transform) => {
      renders(renderMd({ content: DOCUMENT, transform }));
    });
  });

  test.each(OTHER_ROOTS)('%s: MdStream renders every step of the document streamed one character at a time', (_name, transform) => {
    streams({ content: DOCUMENT, transform });
  });

  test('a list of real tags renders them (passes before the change)', () => {
    const transform = OTHER_ROOTS.find(([name]) => name.startsWith('a list of tags'))![1];
    for (const [, renderMd] of RENDERERS) {
      const { client, server } = renders(renderMd({ content: DOCUMENT, transform }));
      for (const html of [client, server]) {
        expect(html).toMatch(/<h1[^>]*>Title<\/h1>/);
        expect(html).toContain('The end.');
        expect(html).toContain('<p>Added.</p>');
      }
    }
  });
});
