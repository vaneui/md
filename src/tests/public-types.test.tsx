import React from 'react';
import { render } from '@testing-library/react';
import type ts from 'typescript';
import { Md } from '../components/md';
import type { MdRendererTheme } from '../rendererTheme';
import { typeErrors, typeProgram } from './typeProgram';

// What an app writes against the public types compiles, and what does nothing does not.

const HEAD = `import Markdoc, { type Schema } from '@markdoc/markdoc';
import { Md, defaultNodesConfig, type MdConfig, type MdRendererTheme } from '../index';
export { Markdoc, Md, defaultNodesConfig };
export type { MdConfig, MdRendererTheme, Schema };
`;

/** The slots whose renderer wraps a VaneUI component, with Markdown that renders each. */
const SLOTS: Record<string, string> = {
  mdBlockquote: '> a',
  mdFence: '```js\nx\n```',
  mdError: '{% partial file="missing" /%}',
  mdDocument: 'a',
  mdCode: '`a`',
  mdEm: '*a*',
  mdStrong: '**a**',
  mdS: '~~a~~',
  mdParagraph: 'a',
  mdErrorInline: 'a {% $x y %}',
  mdHeading: '# a',
  mdItem: '- a',
  mdLink: '[a](/x)',
  mdList: '- a',
  mdHr: '---',
  mdImage: '![a](/x.png)',
  mdTable: '| a |\n|---|\n| b |',
  mdThead: '| a |\n|---|\n| b |',
  mdTbody: '| a |\n|---|\n| b |',
  mdTr: '| a |\n|---|\n| b |',
  mdTh: '| a |\n|---|\n| b |',
  mdTd: '| a |\n|---|\n| b |',
};

const ACCEPTED: Array<[name: string, source: string]> = [
  ["a node that spreads Markdoc's own", "export const config: MdConfig = { nodes: { heading: { ...Markdoc.nodes.heading, render: 'MdHeading' } } };"],
  ['a node typed as a Markdoc Schema', "const fence: Schema = { render: 'MyFence', attributes: { language: { type: String } } };\nexport const config: MdConfig = { nodes: { fence } };"],
  ['an attribute that is not rendered', "export const config: MdConfig = { nodes: { heading: { render: 'MdHeading', attributes: { t: { type: String, render: false } } } } };"],
  ['a node that spreads a default of the package', "export const config: MdConfig = { nodes: { fence: { ...defaultNodesConfig.fence, render: 'MyFence' } } };"],
  ['a transform with typed arguments', "export const config: MdConfig = { nodes: { paragraph: { transform: (node, config) => new Markdoc.Tag('p', node.transformAttributes(config), node.transformChildren(config)) } } };"],
  ['an attribute with matches and a list of types', "export const config: MdConfig = { nodes: { item: { render: 'MdItem', attributes: { kind: { type: [String, Number], matches: ['a'], errorLevel: 'warning' } } } } };"],
  ['the config on <Md>', "const fence: Schema = { render: 'MyFence' };\nexport const element = <Md content=\"a\" config={{ nodes: { fence } }} />;"],
];

const REJECTED: Array<[name: string, source: string]> = [
  ['a render that is a number', 'export const config: MdConfig = { nodes: { heading: { render: 5 } } };'],
  ['a node that is text', "export const config: MdConfig = { nodes: { heading: 'h1' } };"],
  ['a node Markdown does not have', "export const config: MdConfig = { nodes: { headline: { render: 'MdHeading' } } };"],
];

const slotSource = (slot: string) => `export const theme: MdRendererTheme = { ${slot}: { tag: 'section' } };`;

let program: ts.Program;
const fileOf = (name: string) => `virtual-${name.replace(/\W+/g, '-')}.tsx`;

beforeAll(() => {
  const cases = [...ACCEPTED, ...REJECTED, ...Object.keys(SLOTS).map((slot): [string, string] => [slot, slotSource(slot)])];
  cases.push(['mdText', slotSource('mdText')]);
  program = typeProgram({
    'virtual-head.tsx': HEAD,
    ...Object.fromEntries(cases.map(([name, source]) => [
      fileOf(name),
      `import { Markdoc, Md, defaultNodesConfig, type MdConfig, type MdRendererTheme, type Schema } from './virtual-head';\nvoid [Markdoc, Md, defaultNodesConfig];\nexport type Used = [MdConfig, MdRendererTheme, Schema];\n${source}\n`,
    ])),
  });
}, 60000);

describe('config.nodes', () => {
  test.each(ACCEPTED)('takes %s', (name) => {
    expect(typeErrors(program, fileOf(name))).toEqual([]);
  });

  test.each(REJECTED)('refuses %s', (name) => {
    expect(typeErrors(program, fileOf(name))).not.toEqual([]);
  });
});

describe('`tag` in a slot of the renderer theme', () => {
  const works = (slot: string): boolean => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { container, unmount } = render(<Md content={SLOTS[slot]} rendererTheme={{ [slot]: { tag: 'section' } } as MdRendererTheme} />);
    const found = container.querySelector('section') !== null;
    unmount();
    errors.mockRestore();
    return found;
  };

  test('some slots take it, or this test checks nothing', () => {
    expect(works('mdBlockquote')).toBe(true);
  });

  test.each(Object.keys(SLOTS))('%s: the type offers it exactly where it changes the element', (slot) => {
    const errors = typeErrors(program, fileOf(slot));
    expect(errors.length === 0 ? 'offered' : 'not offered').toBe(works(slot) ? 'offered' : 'not offered');
  });

  test('mdText, which no node renders by default, does not offer it', () => {
    expect(typeErrors(program, fileOf('mdText'))).not.toEqual([]);
  });
});
