import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import { render } from '@testing-library/react';
import { ComponentKeys } from '@vaneui/ui';
import ts from 'typescript';
import { Md } from '../components/md';
import { MdError } from '../components/errors/MdError';
import { Md as ClientMd, MdStream } from '../client';
import type { MdRendererTheme } from '../rendererTheme';
import { defaultRegistry } from '../registry';
import type { MdProps } from '../types';
import { parseYamlFrontmatter } from '../yaml';

// The look of a document comes from the renderer theme and the stylesheet, so an app can change all of it.

const COMPONENTS: Array<[name: string, Component: React.ComponentType<MdProps>]> = [
  ['<Md>', Md], ['the client <Md>', ClientMd], ['<MdStream>', MdStream],
];

// Also when a test fails half way, or the next one sees this one's warnings.
afterEach(() => jest.restoreAllMocks());

const EVERY_NODE = `---
title: [
---

# Heading *em* **strong** ~~s~~ \`code\` [link](/x) ![image](/i.png)

Text\\
next {% $x y %} line.

> Quote

- a

1. b

---

| a | b |
|---|--:|
| c | d |

\`\`\`js
x
\`\`\`

{% partial file="missing" /%}
`;

describe('the error card', () => {
  const card = (container: HTMLElement) => container.querySelector('.vaneui-md .vane-card')!;

  test.each(COMPONENTS)('takes a class from the renderer theme, by %s', (_name, Component) => {
    const { container } = render(<Component content={'{% partial file="missing" /%}'} rendererTheme={{ mdError: { className: 'mine' } }} />);
    expect(card(container)).toHaveClass('mine', 'vane-card');
  });

  test('takes a class given to it, next to the one from the theme', () => {
    const Loose = MdError as React.FC<Record<string, unknown>>;
    const { container } = render(<Loose className="given">Text</Loose>);
    expect(container.querySelector('.vane-card')).toHaveClass('given');
  });
});

describe('the document', () => {
  const spyOnWarnings = () => jest.spyOn(console, 'warn').mockImplementation(() => {});
  const gapClasses = (container: HTMLElement) => [...container.querySelector('.vaneui-md')!.classList].filter((name) => name.startsWith('gap-'));

  test.each(COMPONENTS)('takes a gap from the renderer theme without a warning, by %s', (_name, Component) => {
    const warn = spyOnWarnings();
    const { container } = render(<Component content="a" rendererTheme={{ mdDocument: { gap: true } }} />);
    expect(gapClasses(container)).toHaveLength(1);
    expect(warn.mock.calls.map(String)).toEqual([]);
  });

  test.each(COMPONENTS)('has no gap by default, and keeps none when a slot sets something else, by %s', (_name, Component) => {
    const warn = spyOnWarnings();
    for (const rendererTheme of [undefined, { mdDocument: { className: 'mine' } }, { mdDocument: { lg: true } }] as Array<MdRendererTheme | undefined>) {
      const { container, unmount } = render(<Component content="a" rendererTheme={rendererTheme} />);
      expect(gapClasses(container)).toEqual([]);
      unmount();
    }
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('no renderer brings a look of its own', () => {
  test('every class on the page is one of the installed @vaneui/ui stylesheet, or a name to style by', () => {
    const uiCss = fs.readFileSync(path.resolve(__dirname, '../../node_modules/@vaneui/ui/dist/ui.css'), 'utf8');
    const { container } = render(<Md content={EVERY_NODE} parseFrontmatter={parseYamlFrontmatter} components={defaultRegistry} />);
    const names = new Set([...container.querySelectorAll('*')].flatMap((element) => [...element.classList]));
    expect(names.size).toBeGreaterThan(30);
    const inStylesheet = (name: string) => uiCss.includes(`.${name.replace(/[^\w-]/g, '\\$&')}`);
    expect([...names].filter((name) => !/^(?:vane-|vaneui-md|language-)/.test(name) && !inStylesheet(name))).toEqual([]);
  });

  const VISUAL = new Set(Object.values(ComponentKeys).flat() as string[]);

  /** What a prop is needed for, when a slot must not take it away. */
  const NEEDED: Record<string, string> = { 'MdTable.tsx overflowXAuto': 'a wide table scrolls in its own box' };

  const sources = (directory: string): string[] =>
    fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(directory, entry.name);
      return entry.isDirectory() ? sources(file) : file.endsWith('.tsx') ? [file] : [];
    });

  test('no visual prop and no class is written on the elements of a renderer', () => {
    const found: string[] = [];
    for (const file of sources(path.resolve(__dirname, '../components'))) {
      const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node): void => {
        if (ts.isJsxAttribute(node)) {
          const name = node.name.getText(source);
          const where = `${path.basename(file)} ${name}`;
          const classText = name === 'className' && node.initializer && ts.isStringLiteral(node.initializer);
          if ((classText || VISUAL.has(name)) && !(where in NEEDED)) found.push(classText ? `${where}=${node.initializer!.getText(source)}` : where);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(found).toEqual([]);
  });
});
