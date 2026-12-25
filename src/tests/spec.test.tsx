import React from 'react';
import { render, screen } from '@testing-library/react';
import { renderSpec, expandShorthand, collapseShorthand, sanitizeSpecProps, ComponentRegistry } from '../spec';
import { strictSanitizePolicy, type SanitizePolicy } from '../sanitize';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../components/md';
import { parseYamlFrontmatter } from '../yaml';
import { defaultRegistry } from '../registry';
import { asRegistry } from './asRegistry';
import { untrustedPreset } from '../preset';
import type { MdProps } from '../types';
import { MdStream } from '../stream';
import {
  browserStyleDeclarations,
  declarationsOf,
  indexedStyleKeys,
  indexedStyles,
  KEPT_DECLARATIONS,
  KEPT_STYLE,
  MAPS_WITH_KEYS_REACT_CANNOT_SET,
  STYLE_OF_REACT_VALUE_TYPES,
  STYLE_VALUES_REACT_CANNOT_WRITE,
  unsettableStyleNames,
  unwrittenStyleDeclarations,
  withoutPrototypes,
  withStyleValue,
  yamlStyleWith,
} from './styleProps';

const Plain: React.FC<React.PropsWithChildren<{ 'data-testid'?: string }>> = ({
  children,
  ...rest
}) => <div {...rest}>{children}</div>;

const registry: ComponentRegistry = { Plain };

describe('renderSpec — direct unit tests', () => {
  it('returns null for null spec', () => {
    expect(renderSpec(null, registry)).toBeNull();
  });

  it('returns null for undefined spec', () => {
    expect(renderSpec(undefined, registry)).toBeNull();
  });

  it('returns the string as-is when spec is a string', () => {
    expect(renderSpec('hello', registry)).toBe('hello');
  });

  it('returns null when spec is missing the component field', () => {
    expect(renderSpec({ text: 'no component' } as any, registry)).toBeNull();
  });

  it('returns null when component name is not in the registry', () => {
    expect(renderSpec({ component: 'NotInRegistry' }, registry)).toBeNull();
  });

  it('returns null when component field is not a string', () => {
    expect(renderSpec({ component: 123 } as any, registry)).toBeNull();
  });

  it('returns null for top-level array spec (children must be wrapped)', () => {
    expect(renderSpec([{ component: 'Plain' }] as any, registry)).toBeNull();
  });

  it('returns a valid React element for a registered component', () => {
    const result = renderSpec({ component: 'Plain', text: 'hi' }, registry);
    expect(React.isValidElement(result)).toBe(true);
  });

  it('caps recursion at MAX_DEPTH (17 returns null)', () => {
    // depth parameter is internal; pass it explicitly to verify the cap
    const result = renderSpec({ component: 'Plain' }, registry, { depth: 17 });
    expect(result).toBeNull();
  });

  it('renders a real component tree end-to-end via testing-library', () => {
    const { container } = render(
      <>{renderSpec({ component: 'Plain', text: 'leaf' }, registry)}</>
    );
    expect(container.textContent).toBe('leaf');
  });

  it('expandShorthand runs only at depth 0 — passing depth>0 skips it', () => {
    // At depth 0, shorthand expands and renders.
    const expanded = renderSpec({ 'Plain': 'shorthand' }, registry);
    expect(React.isValidElement(expanded)).toBe(true);

    // At depth>0, shorthand is NOT expanded — the spec lacks `component`, returns null.
    const skipped = renderSpec({ 'Plain': 'shorthand' }, registry, { depth: 1 });
    expect(skipped).toBeNull();
  });

  it('children resolution: array > string > text > none', () => {
    const reg: ComponentRegistry = {
      Plain: ({ children }: any) => <span data-testid="leaf">{children}</span>,
    };

    // Children array wins
    const a = render(
      <>{renderSpec(
        { component: 'Plain', children: [{ component: 'Plain', text: 'x' }], text: 'ignored' } as any,
        reg
      )}</>
    );
    expect(a.container.textContent).toBe('x');
    a.unmount();

    // Children string wins over text
    const b = render(
      <>{renderSpec({ component: 'Plain', children: 'from-children', text: 'ignored' } as any, reg)}</>
    );
    expect(b.container.textContent).toBe('from-children');
    b.unmount();

    // Falls back to text when no children
    const c = render(
      <>{renderSpec({ component: 'Plain', text: 'from-text' }, reg)}</>
    );
    expect(c.container.textContent).toBe('from-text');
  });
});

describe('renderSpec — stable node identity (spec.id → React key)', () => {
  it('uses spec.id as the React key when present', () => {
    const el = renderSpec({ component: 'Plain', id: 42 }, registry) as React.ReactElement;
    expect(el.key).toBe('42');
  });

  it('still passes id through as a prop (components can read it)', () => {
    const el = renderSpec({ component: 'Plain', id: 7 }, registry) as React.ReactElement;
    expect((el.props as Record<string, unknown>).id).toBe(7);
  });

  it('falls back to the positional key when no id is present', () => {
    const el = renderSpec({ component: 'Plain' }, registry) as React.ReactElement;
    expect(el.key).toBeNull();
  });
});

describe('collapseShorthand — inverse of expandShorthand', () => {
  it('collapses a flagged leaf to a shorthand key + string value', () => {
    expect(collapseShorthand({ component: 'Title', xl: true, children: 'Welcome' })).toEqual({
      'Title xl': 'Welcome',
    });
  });

  it('collapses a content-less leaf to a null value', () => {
    expect(collapseShorthand({ component: 'Divider' })).toEqual({ Divider: null });
  });

  it('puts non-boolean props into the map form', () => {
    expect(
      collapseShorthand({ component: 'Button', primary: true, href: '/go', children: 'Go' }),
    ).toEqual({ 'Button primary': { href: '/go', children: 'Go' } });
  });

  it('puts id into the map form', () => {
    expect(collapseShorthand({ component: 'Card', id: 3, children: 'x' })).toEqual({
      Card: { id: 3, children: 'x' },
    });
  });

  it('recursively collapses array children', () => {
    const spec = {
      component: 'Stack',
      children: [
        { component: 'Title', xl: true, children: 'A' },
        { component: 'Text', children: 'B' },
      ],
    };
    expect(collapseShorthand(spec as any)).toEqual({
      Stack: [{ 'Title xl': 'A' }, { Text: 'B' }],
    });
  });

  it('round-trips through expandShorthand (collapse then expand ≡ original)', () => {
    const spec = {
      component: 'Card',
      primary: true,
      href: '/x',
      children: [
        { component: 'Title', xl: true, children: 'Welcome' },
        { component: 'Text', children: 'Done.' },
      ],
    };
    expect(expandShorthand(collapseShorthand(spec as any))).toEqual(spec);
  });
});

describe('sanitizeSpecProps — always-on fence prop hardening', () => {
  it('strips dangerouslySetInnerHTML, event handlers, and ref', () => {
    const out = sanitizeSpecProps({
      dangerouslySetInnerHTML: { __html: '<script>alert(1)</script>' },
      onClick: 'noop',
      onMouseEnter: 'noop',
      ref: 'x',
    });
    expect(out).toEqual({});
  });

  it('drops URL props carrying script-executing protocols', () => {
    expect(sanitizeSpecProps({ href: 'javascript:alert(1)' })).toEqual({});
    expect(sanitizeSpecProps({ src: 'vbscript:msgbox' })).toEqual({});
    expect(sanitizeSpecProps({ src: 'data:text/html,<script>' })).toEqual({});
  });

  it('is case-insensitive and tolerant of leading whitespace on protocols', () => {
    expect(sanitizeSpecProps({ href: '  JavaScript:alert(1)' })).toEqual({});
    expect(sanitizeSpecProps({ href: 'JAVASCRIPT:alert(1)' })).toEqual({});
  });

  it('keeps safe URLs, data:image, and all non-dangerous props', () => {
    expect(
      sanitizeSpecProps({
        href: '/get-started',
        src: 'data:image/png;base64,AAAA',
        primary: true,
        id: 3,
        className: 'x',
      }),
    ).toEqual({
      href: '/get-started',
      src: 'data:image/png;base64,AAAA',
      primary: true,
      id: 3,
      className: 'x',
    });
  });

  it('applies through renderSpec so dangerous props never reach the element', () => {
    const el = renderSpec(
      {
        component: 'Plain',
        dangerouslySetInnerHTML: { __html: '<img src=x onerror=alert(1)>' },
        href: 'javascript:alert(1)',
        primary: true,
      } as any,
      registry,
    ) as React.ReactElement;
    const props = el.props as Record<string, unknown>;
    expect(props.dangerouslySetInnerHTML).toBeUndefined();
    expect(props.href).toBeUndefined();
    expect(props.primary).toBe(true);
  });
});

describe('sanitizeSpecProps — style and className of the wrong type', () => {
  // React throws on a `style` that is not an object, and VaneUI components split `className` as
  // a string, so either one of another type stopped the whole render.
  it('keeps style only as a plain object and className only as text', () => {
    expect(sanitizeSpecProps({ style: 'color: red' })).toEqual({});
    expect(sanitizeSpecProps({ style: 5 })).toEqual({});
    expect(sanitizeSpecProps({ style: ['a'] })).toEqual({});
    expect(sanitizeSpecProps({ style: { color: 'red' } })).toEqual({ style: { color: 'red' } });
    expect(sanitizeSpecProps({ className: { a: 1 } })).toEqual({});
    expect(sanitizeSpecProps({ className: true })).toEqual({});
    expect(sanitizeSpecProps({ className: 5 })).toEqual({});
    expect(sanitizeSpecProps({ className: ['a', 'b', 3, { c: 1 }] })).toEqual({ className: 'a b 3' });
    expect(sanitizeSpecProps({ className: 'x' })).toEqual({ className: 'x' });
  });

  it('applies when a policy lets the prop through on purpose', () => {
    const policy = { ...strictSanitizePolicy, allowedProps: ['style', 'className'] };
    expect(sanitizeSpecProps({ style: 'color: red', className: { a: 1 } }, policy)).toEqual({});
  });

  // React takes a list's indexes for property names: `style="0:color: red"` in server markup, and a
  // browser's client render throws on `element.style[0] = ...` (see styleProps.ts).
  it('drops a style that is a list, of declarations or of maps, with or without a policy', () => {
    const policy = { ...strictSanitizePolicy, allowedProps: ['style'] };
    for (const style of [['color: red'], [{ color: 'red' }], []]) {
      expect(sanitizeSpecProps({ style })).toEqual({});
      expect(sanitizeSpecProps({ style }, policy)).toEqual({});
    }
    expect(sanitizeSpecProps({ style: { color: 'red' } }, policy)).toEqual({ style: { color: 'red' } });
  });

  const WRONG_TYPES: Array<[string]> = [
    ['Text:\n  style: "color: red"\n  text: hi'],
    ['Text:\n  style: 12\n  text: hi'],
    ['Text:\n  style: [color: red]\n  text: hi'],
    ['Text:\n  style:\n    - color: red\n  text: hi'],
    ['Card:\n  style: ["color: red"]\n  children:\n    - Text: inside'],
    ['Text:\n  className: {a: 1}\n  text: hi'],
    ['Text:\n  className: [a, b]\n  text: hi'],
    ['Card:\n  className: 7\n  children:\n    - Text: inside'],
  ];
  const fenceDocument = (fence: string) => `before\n\n\`\`\`vaneui\n${fence}\n\`\`\`\n\nafter`;

  // At the floor, at the untrusted level, and with a policy that lets `style` and `className` through on purpose.
  const LEVELS: Array<[string, Partial<MdProps>]> = [
    ['the floor', {}],
    ['untrustedPreset', { presets: [untrustedPreset] }],
    ['a strict policy that allows style and className', { sanitize: { ...strictSanitizePolicy, allowedProps: ['style', 'className'] } }],
  ];

  describe.each(LEVELS)('%s', (_level, levelProps) => {
    const props = (fence: string) => ({
      content: fenceDocument(fence),
      parseFrontmatter: parseYamlFrontmatter,
      components: defaultRegistry,
      ...levelProps,
    });

    it.each(WRONG_TYPES)('a fence with %j renders, and so does the rest of the document', (fence) => {
      let html = '';
      expect(() => {
        html = renderToStaticMarkup(<Md {...props(fence)} />);
      }).not.toThrow();
      expect(html).toContain('before');
      expect(html).toContain('after');
      expect(html).toMatch(/>(hi|inside)</);
      expect(indexedStyles(html)).toEqual([]);
    });

    describe('in a client render, where a browser throws on a list as a style', () => {
      browserStyleDeclarations();

      it.each(WRONG_TYPES)('a fence with %j renders, and so does the rest of the document', (fence) => {
        const { container } = render(<Md {...props(fence)} />);
        expect(container.textContent).toContain('before');
        expect(container.textContent).toContain('after');
        expect(container.textContent).toMatch(/hi|inside/);
        for (const element of container.querySelectorAll('*')) {
          expect(indexedStyleKeys(element)).toEqual([]);
          expect(declarationsOf(element)).not.toHaveProperty('color');
        }
      });
    });
  });
});

// Shared by the two describes below: a style map with keys React cannot set, and one with values it cannot write.

/** A strict policy that lets `style` through on purpose. */
const styleAllowed = { ...strictSanitizePolicy, allowedProps: ['style'] };

/** Fails the tests of the enclosing `describe` on a `console.error`, which is how React reports a style it cannot apply. */
const failOnConsoleError = (): void => {
  let consoleError: jest.SpyInstance;
  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => consoleError.mockRestore());
};

/** A Card and the Text inside it, each with the `style` written `style` in YAML, between two paragraphs. */
const styledFenceDocument = (style: string) =>
  [
    'before',
    '',
    '```vaneui',
    'Card:',
    `  style: ${style}`,
    '  children:',
    '    - Text:',
    `        style: ${style}`,
    '        text: hi',
    '```',
    '',
    'after',
  ].join('\n');

// The levels that let `style` through: the floor, and a strict policy that allows it on purpose.
// `untrustedPreset` drops `style`. A parser that returns maps without a prototype reaches the
// sanitizer through `expandShorthand`, which copies every map.
const STYLE_LEVELS: Array<[string, Partial<MdProps>]> = [
  ['the floor', { parseFrontmatter: parseYamlFrontmatter }],
  ['a strict policy that allows style', { parseFrontmatter: parseYamlFrontmatter, sanitize: styleAllowed }],
  ['the floor, with a parser that returns maps without a prototype', { parseFrontmatter: (raw: string) => withoutPrototypes(parseYamlFrontmatter(raw)) as Record<string, unknown> }],
];

/** The document is there, and the Card and the Text each have exactly `KEPT_DECLARATIONS`. */
const expectStyledFence = (root: HTMLElement) => {
  expect(root.textContent).toContain('before');
  expect(root.textContent).toContain('after');
  const styled = [...root.querySelectorAll('*')].filter((element) => {
    expect(indexedStyleKeys(element)).toEqual([]);
    return 'color' in declarationsOf(element);
  });
  expect(styled.map((element) => [element.textContent?.trim(), declarationsOf(element)])).toEqual([
    ['hi', KEPT_DECLARATIONS],
    ['hi', KEPT_DECLARATIONS],
  ]);
};

// A map React cannot apply (see styleProps.ts): YAML reads `style: {hasOwnProperty: 1}` and
// `style: {0: red}` in a fence into maps that passed the sanitizer as they were. React's client render
// threw "styles.hasOwnProperty is not a function" on the first, a browser threw on `element.style[0] =`
// for the second, and server markup got `has-own-property:1px` and `0:red`. Those keys are dropped and
// the declarations next to them are kept, at every level that lets `style` through.
describe('sanitizeSpecProps — a style map with keys React cannot set', () => {
  failOnConsoleError();

  it.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)(
    '%s: dropped, the other declarations kept, and the map given is left as it was',
    (_kind, map) => {
      for (const policy of [undefined, styleAllowed]) {
        const style = { ...map };
        expect(sanitizeSpecProps({ style }, policy)).toEqual({ style: KEPT_STYLE });
        expect(style).toEqual(map);
      }
    },
  );

  // A YAML parser makes no map without a prototype, but a custom `parseFrontmatter` or an app that
  // calls sanitizeSpecProps itself can pass one, and React's client render threw on it
  // ("styles.hasOwnProperty is not a function").
  describe('a map without a prototype comes back as a style React applies, with its declarations', () => {
    const STYLES: Array<[string, Record<string, unknown>]> = [
      ['only declarations', { ...KEPT_STYLE }],
      ...MAPS_WITH_KEYS_REACT_CANNOT_SET,
    ];

    describe('in a client render', () => {
      browserStyleDeclarations();

      it.each(STYLES)('%s', (_kind, map) => {
        for (const policy of [undefined, styleAllowed]) {
          const { style } = sanitizeSpecProps({ style: withoutPrototypes(map) }, policy);
          expect(style).toEqual(KEPT_STYLE);
          const { container, unmount } = render(<div data-testid="styled" style={style as React.CSSProperties} />);
          const element = container.querySelector('[data-testid="styled"]') as HTMLElement;
          expect(declarationsOf(element)).toEqual(KEPT_DECLARATIONS);
          expect(indexedStyleKeys(element)).toEqual([]);
          unmount();
        }
      });
    });

    it.each(STYLES)('%s, in server markup', (_kind, map) => {
      for (const policy of [undefined, styleAllowed]) {
        const { style } = sanitizeSpecProps({ style: withoutPrototypes(map) }, policy);
        const html = renderToStaticMarkup(<div style={style as React.CSSProperties} />);
        expect(unsettableStyleNames(html)).toEqual([]);
        const host = document.createElement('div');
        host.innerHTML = html;
        expect(declarationsOf(host.firstElementChild as HTMLElement)).toEqual(KEPT_DECLARATIONS);
      }
    });
  });

  /** A Card and the Text inside it, each with the map as its `style`, between two paragraphs. */
  const fenceDocument = (map: Record<string, unknown>) => styledFenceDocument(JSON.stringify(map));
  const LEVELS = STYLE_LEVELS;
  const expectStyled = expectStyledFence;

  describe.each(LEVELS)('a vaneui fence at %s', (_level, levelProps) => {
    const props = (map: Record<string, unknown>): MdProps => ({
      content: fenceDocument(map),
      components: defaultRegistry,
      ...levelProps,
    });

    it('a map React applies keeps its declarations (control)', () => {
      const html = renderToStaticMarkup(<Md {...props({ ...KEPT_STYLE })} />);
      const host = document.createElement('div');
      host.innerHTML = html;
      expectStyled(host);
    });

    it.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)('%s: dropped in server markup; the other declarations kept', (_kind, map) => {
      let html = '';
      expect(() => {
        html = renderToStaticMarkup(<Md {...props(map)} />);
      }).not.toThrow();
      expect(unsettableStyleNames(html)).toEqual([]);
      const host = document.createElement('div');
      host.innerHTML = html;
      expectStyled(host);
    });

    describe('in a client render', () => {
      browserStyleDeclarations();

      it.each(MAPS_WITH_KEYS_REACT_CANNOT_SET)('%s: dropped; the other declarations kept, and the document renders', (_kind, map) => {
        const { container } = render(<Md {...props(map)} />);
        expectStyled(container);
      });
    });
  });

  describe('MdStream', () => {
    browserStyleDeclarations();

    it('one character at a time: every step renders without those keys and no error card, the styled Text stays once shown, and it ends equal to <Md>', () => {
      const [, map] = MAPS_WITH_KEYS_REACT_CANNOT_SET[MAPS_WITH_KEYS_REACT_CANNOT_SET.length - 1];
      const content = fenceDocument(map);
      const rest = { parseFrontmatter: parseYamlFrontmatter, components: defaultRegistry };
      const { container, rerender } = render(<MdStream content="" {...rest} />);
      let shown = false;
      for (let end = 1; end <= content.length; end += 1) {
        rerender(<MdStream content={content.slice(0, end)} {...rest} />);
        expect(container.textContent).not.toMatch(/parse error|Error:/);
        const styledText = [...container.querySelectorAll('p')].some(
          (element) => element.textContent === 'hi' && declarationsOf(element).color === 'red',
        );
        if (shown) expect(styledText).toBe(true);
        shown ||= styledText;
        for (const element of container.querySelectorAll('*')) expect(indexedStyleKeys(element)).toEqual([]);
      }
      expect(shown).toBe(true);
      expectStyled(container);
      const expected = render(<Md content={content} {...rest} />).container;
      // The same DOM; a style set on an update may come after the other attributes.
      if (!container.isEqualNode(expected)) expect(container.innerHTML).toBe(expected.innerHTML);
    });
  });
});

// A map React can set, with a declaration whose value React cannot write (see styleProps.ts). YAML
// reads `style: {width: {toString: 1}}`, `[{toString: 1}]`, `{a: 1}`, `[red, blue]`, `.nan` and
// `.inf` in a fence, and the sanitizer passed them on at every level that lets `style` through: React
// threw "Cannot convert object to primitive value" on the first ones, on the server and in a client
// render, so the whole document rendered nothing, and wrote the others as `[object Object]`,
// `red,blue`, `NaNpx` and `Infinitypx`. An app that calls sanitizeSpecProps itself can pass any value
// (a symbol, a function, an object without a prototype), and what it returns reaches React as it is.
// Each such declaration is dropped with its key, the declarations next to it are kept, and the
// declarations of React's own value types (a string, a finite number, a boolean, `null`,
// `undefined`) are kept as they are.
describe('sanitizeSpecProps — a style map with values React cannot write', () => {
  failOnConsoleError();

  it.each(STYLE_VALUES_REACT_CANNOT_WRITE)(
    '$kind: dropped, the other declarations kept, and the map given is left as it was',
    ({ value }) => {
      for (const policy of [undefined, styleAllowed]) {
        const style = withStyleValue(value);
        expect(sanitizeSpecProps({ style }, policy)).toEqual({ style: KEPT_STYLE });
        expect(style).toEqual(withStyleValue(value));

        // The same map without a prototype, as a custom parser may return it.
        const bare = Object.assign(Object.create(null) as Record<string, unknown>, withStyleValue(value));
        expect(sanitizeSpecProps({ style: bare }, policy)).toEqual({ style: KEPT_STYLE });
        expect({ ...bare }).toEqual(withStyleValue(value));
      }
    },
  );

  it("React's own value types are kept as they are (control)", () => {
    for (const policy of [undefined, styleAllowed]) {
      expect(sanitizeSpecProps({ style: { ...STYLE_OF_REACT_VALUE_TYPES } }, policy)).toEqual({ style: STYLE_OF_REACT_VALUE_TYPES });
    }
  });

  describe('the style it returns renders with the other declarations', () => {
    describe('in a client render', () => {
      browserStyleDeclarations();

      it.each(STYLE_VALUES_REACT_CANNOT_WRITE)('$kind', ({ value }) => {
        for (const policy of [undefined, styleAllowed]) {
          const { style } = sanitizeSpecProps({ style: withStyleValue(value) }, policy);
          const { container, unmount } = render(<div data-testid="styled" style={style as React.CSSProperties} />);
          const element = container.querySelector('[data-testid="styled"]') as HTMLElement;
          expect(declarationsOf(element)).toEqual(KEPT_DECLARATIONS);
          unmount();
        }
      });
    });

    it.each(STYLE_VALUES_REACT_CANNOT_WRITE)('$kind, in server markup', ({ value }) => {
      for (const policy of [undefined, styleAllowed]) {
        const { style } = sanitizeSpecProps({ style: withStyleValue(value) }, policy);
        let html = '';
        expect(() => {
          html = renderToStaticMarkup(<div style={style as React.CSSProperties} />);
        }).not.toThrow();
        expect(unwrittenStyleDeclarations(html)).toEqual([]);
        const host = document.createElement('div');
        host.innerHTML = html;
        expect(declarationsOf(host.firstElementChild as HTMLElement)).toEqual(KEPT_DECLARATIONS);
      }
    });
  });

  /** The values of `STYLE_VALUES_REACT_CANNOT_WRITE` that YAML in a fence can write. */
  const YAML_STYLE_VALUES = STYLE_VALUES_REACT_CANNOT_WRITE.filter((value) => value.yaml !== undefined);

  it('YAML reads each value as written', () => {
    expect(YAML_STYLE_VALUES.map(({ kind }) => kind)).toEqual([
      'a map whose own toString is a number',
      'a map whose own toString is null',
      'a list holding such a map',
      'a map',
      'a list of strings',
      'NaN',
      'Infinity',
      '-Infinity',
    ]);
    for (const { yaml, value } of YAML_STYLE_VALUES) {
      expect(parseYamlFrontmatter(`style: ${yamlStyleWith(yaml!)}`)).toEqual({ style: withStyleValue(value) });
    }
  });

  describe.each(STYLE_LEVELS)('a vaneui fence at %s', (_level, levelProps) => {
    const props = (yaml: string): MdProps => ({
      content: styledFenceDocument(yamlStyleWith(yaml)),
      components: defaultRegistry,
      ...levelProps,
    });

    it.each(YAML_STYLE_VALUES)('$kind: dropped in server markup; the other declarations kept', ({ yaml }) => {
      let html = '';
      expect(() => {
        html = renderToStaticMarkup(<Md {...props(yaml!)} />);
      }).not.toThrow();
      expect(unwrittenStyleDeclarations(html)).toEqual([]);
      const host = document.createElement('div');
      host.innerHTML = html;
      expectStyledFence(host);
    });

    describe('in a client render', () => {
      browserStyleDeclarations();

      it.each(YAML_STYLE_VALUES)('$kind: dropped; the other declarations kept, and the document renders', ({ yaml }) => {
        const { container } = render(<Md {...props(yaml!)} />);
        expectStyledFence(container);
      });
    });
  });

  // `untrustedPreset` lets no `style` through, so these values never reach React there (control).
  describe('a vaneui fence with untrustedPreset, which drops style whole (control)', () => {
    const props = (yaml: string): MdProps => ({
      content: styledFenceDocument(yamlStyleWith(yaml)),
      parseFrontmatter: parseYamlFrontmatter,
      components: defaultRegistry,
      presets: [untrustedPreset],
    });

    /** The document and both texts are there, and no element has a declaration of the map. */
    const expectUnstyled = (root: HTMLElement) => {
      expect(root.textContent).toContain('before');
      expect(root.textContent).toContain('after');
      expect(root.textContent).toContain('hi');
      for (const element of root.querySelectorAll('*')) {
        expect(declarationsOf(element)).not.toHaveProperty('color');
        expect(declarationsOf(element)).not.toHaveProperty('--bad');
      }
    };

    it.each(YAML_STYLE_VALUES)('$kind, in server markup', ({ yaml }) => {
      let html = '';
      expect(() => {
        html = renderToStaticMarkup(<Md {...props(yaml!)} />);
      }).not.toThrow();
      expect(unwrittenStyleDeclarations(html)).toEqual([]);
      const host = document.createElement('div');
      host.innerHTML = html;
      expectUnstyled(host);
    });

    describe('in a client render', () => {
      browserStyleDeclarations();

      it.each(YAML_STYLE_VALUES)('$kind', ({ yaml }) => {
        const { container } = render(<Md {...props(yaml!)} />);
        expectUnstyled(container);
      });
    });
  });

  describe('MdStream', () => {
    browserStyleDeclarations();

    it('one character at a time: every step renders without those declarations and no error card, the styled Text stays once shown, and it ends equal to <Md>', () => {
      const content = styledFenceDocument(yamlStyleWith(YAML_STYLE_VALUES[0].yaml!));
      const rest = { parseFrontmatter: parseYamlFrontmatter, components: defaultRegistry };
      const { container, rerender } = render(<MdStream content="" {...rest} />);
      let shown = false;
      for (let end = 1; end <= content.length; end += 1) {
        rerender(<MdStream content={content.slice(0, end)} {...rest} />);
        expect(container.textContent).not.toMatch(/parse error|Error:/);
        const styledText = [...container.querySelectorAll('p')].some(
          (element) => element.textContent === 'hi' && declarationsOf(element).color === 'red',
        );
        if (shown) expect(styledText).toBe(true);
        shown ||= styledText;
        for (const element of container.querySelectorAll('*')) expect(declarationsOf(element)).not.toHaveProperty('--bad');
      }
      expect(shown).toBe(true);
      expectStyledFence(container);
      const expected = render(<Md content={content} {...rest} />).container;
      // The same DOM; a style set on an update may come after the other attributes.
      if (!container.isEqualNode(expected)) expect(container.innerHTML).toBe(expected.innerHTML);
    });
  });
});

describe('SanitizePolicy — configurable tightening over the floor', () => {
  it('allowedProtocols drops URL schemes not on the list, keeps relative URLs', () => {
    const policy = { allowedProtocols: ['https:'] };
    expect(sanitizeSpecProps({ href: 'https://ok.example' }, policy)).toEqual({ href: 'https://ok.example' });
    expect(sanitizeSpecProps({ href: 'http://no.example' }, policy)).toEqual({});
    expect(sanitizeSpecProps({ href: '/relative' }, policy)).toEqual({ href: '/relative' });
  });

  it('blockedProps strips extra prop names beyond the floor', () => {
    expect(sanitizeSpecProps({ foo: 1, bar: 2 }, { blockedProps: ['foo'] })).toEqual({ bar: 2 });
  });

  it('allowComponents narrows which components may render', () => {
    expect(renderSpec({ component: 'Plain' }, registry, { sanitize: { allowComponents: ['Other'] } })).toBeNull();
    const el = renderSpec({ component: 'Plain' }, registry, { sanitize: { allowComponents: ['Plain'] } });
    expect(React.isValidElement(el)).toBe(true);
  });

  it('a policy composes with the always-on floor (dangerous props still stripped)', () => {
    const out = sanitizeSpecProps(
      { href: 'javascript:alert(1)', onClick: 'x', keep: true },
      { allowedProtocols: ['https:'] },
    );
    expect(out).toEqual({ keep: true });
  });
});

describe('sanitizeSpecProps — the floor in every spelling', () => {
  it('drops srcDoc, httpEquiv, dangerouslySetInnerHTML and ref whatever their casing or separators', () => {
    const out = sanitizeSpecProps({
      srcDoc: '<p>x</p>',
      srcdoc: '<p>x</p>',
      SRCDOC: '<p>x</p>',
      httpEquiv: 'refresh',
      'http-equiv': 'refresh',
      'HTTP-EQUIV': 'refresh',
      dangerouslysetinnerhtml: { __html: 'x' },
      Ref: 'x',
      keep: 1,
    });
    expect(out).toEqual({ keep: 1 });
  });

  it('drops every on* prop in any casing, and keeps props that only contain "on"', () => {
    const out = sanitizeSpecProps({
      onClick: 'x',
      onclick: 'x',
      ONCLICK: 'x',
      OnLoad: 'x',
      'on-click': 'x',
      onfoo: 'x',
      tone: 'calm',
      icon: 'star',
      on: true,
    });
    expect(out).toEqual({ tone: 'calm', icon: 'star', on: true });
  });

  it('honours tag only for inert element names and returns it in lower case', () => {
    expect(sanitizeSpecProps({ tag: 'section' })).toEqual({ tag: 'section' });
    expect(sanitizeSpecProps({ tag: 'H2' })).toEqual({ tag: 'h2' });
    for (const tag of ['script', 'SCRIPT', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input',
      'button', 'template', 'svg', 'math', 'my-widget', '', 'constructor', '__proto__', 'toString']) {
      expect(sanitizeSpecProps({ tag })).toEqual({});
    }
    expect(sanitizeSpecProps({ tag: { toString: 'div' } })).toEqual({});
    expect(sanitizeSpecProps({ tag: ['div'] })).toEqual({});
    expect(sanitizeSpecProps({ tag: 1 })).toEqual({});
  });

  it('never copies a __proto__ key onto the result or its prototype', () => {
    const props = JSON.parse('{"__proto__": {"dangerouslySetInnerHTML": {"__html": "x"}, "polluted": true}, "keep": 1}');
    const out = sanitizeSpecProps(props);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(['keep']);
    expect((out as any).polluted).toBeUndefined();
    expect((out as any).dangerouslySetInnerHTML).toBeUndefined();
  });
});

describe('SanitizePolicy — allow-list mode and widening it on purpose', () => {
  it('strictSanitizePolicy turns allow-list mode on', () => {
    expect(strictSanitizePolicy.knownPropsOnly).toBe(true);
    expect(strictSanitizePolicy.allowedProtocols).toEqual(['http:', 'https:', 'mailto:', 'tel:']);
  });

  it('knownPropsOnly passes boolean props, content, listed attributes and aria-*, and drops the rest', () => {
    const out = sanitizeSpecProps(
      {
        primary: true,
        lg: true,
        fontBold: false,
        children: 'c',
        text: 't',
        href: '/a',
        src: '/a.png',
        alt: 'alt',
        title: 'title',
        value: 3,
        max: 9,
        colSpan: 2,
        rowSpan: 2,
        scope: 'col',
        width: 10,
        height: 10,
        rel: 'nofollow',
        'aria-label': 'label',
        'aria-hidden': true,
        tag: 'section',
        style: { position: 'fixed' },
        className: 'fixed',
        id: 'x',
        name: 'x',
        htmlFor: 'x',
        'data-x': 'x',
        'aria-Label': 'x',
        'aria-': 'x',
        HREF: '/a',
        unknown: 1,
        constructor: 'x',
        toString: 'x',
      },
      { knownPropsOnly: true },
    );
    expect(out).toEqual({
      primary: true,
      lg: true,
      fontBold: false,
      children: 'c',
      text: 't',
      href: '/a',
      src: '/a.png',
      alt: 'alt',
      title: 'title',
      value: 3,
      max: 9,
      colSpan: 2,
      rowSpan: 2,
      scope: 'col',
      width: 10,
      height: 10,
      rel: 'nofollow',
      'aria-label': 'label',
      'aria-hidden': true,
    });
  });

  it('knownPropsOnly keeps only window targets', () => {
    const policy = { knownPropsOnly: true };
    expect(sanitizeSpecProps({ target: '_blank' }, policy)).toEqual({ target: '_blank' });
    expect(sanitizeSpecProps({ target: '_self' }, policy)).toEqual({ target: '_self' });
    expect(sanitizeSpecProps({ target: 'checkout-frame' }, policy)).toEqual({});
    expect(sanitizeSpecProps({ target: 'checkout-frame' })).toEqual({ target: 'checkout-frame' });
  });

  it('drops the opener keyword from rel at every level, in any spelling, and keeps the others', () => {
    const levels = [undefined, strictSanitizePolicy, { ...strictSanitizePolicy, allowedProps: ['rel'] }];
    for (const policy of levels) {
      expect(sanitizeSpecProps({ target: '_blank', rel: 'opener' }, policy)).toEqual({ target: '_blank' });
      expect(sanitizeSpecProps({ rel: 'OPENER' }, policy)).toEqual({});
      expect(sanitizeSpecProps({ rel: 'nofollow Opener\texternal' }, policy)).toEqual({ rel: 'nofollow external' });
      expect(sanitizeSpecProps({ rel: '  noopener  ' }, policy)).toEqual({ rel: 'noopener' });
      expect(sanitizeSpecProps({ rel: 'noopener noreferrer' }, policy)).toEqual({ rel: 'noopener noreferrer' });
    }
    // The floor passes other spellings and lists, so it reads them as the attribute would.
    expect(sanitizeSpecProps({ REL: 'opener', Rel: 'me opener' })).toEqual({ Rel: 'me' });
    expect(sanitizeSpecProps({ rel: ['opener'] })).toEqual({});
    // React writes a list as its comma-joined text: `x, opener` would end in the opener keyword.
    expect(sanitizeSpecProps({ rel: ['x', ' opener'] })).toEqual({ rel: 'x,' });
    expect(sanitizeSpecProps({ rel: { toString: () => 'opener' } })).toEqual({});
  });

  it('allowedProps passes extra props with any value, but never past the floor', () => {
    const policy = {
      ...strictSanitizePolicy,
      allowedProps: ['className', 'items', 'onClick', 'srcDoc', 'dangerouslySetInnerHTML', 'ref'],
    };
    const out = sanitizeSpecProps(
      {
        className: 'mine',
        items: [1, 2],
        onClick: 'x',
        srcDoc: 'x',
        dangerouslySetInnerHTML: { __html: 'x' },
        ref: 'x',
        id: 'dropped',
      },
      policy,
    );
    expect(out).toEqual({ className: 'mine', items: [1, 2] });
  });

  it('allowedProps has no effect outside allow-list mode, where unknown props pass anyway', () => {
    expect(sanitizeSpecProps({ a: 1, b: 2 }, { allowedProps: ['a'] })).toEqual({ a: 1, b: 2 });
  });

  it('blockedProps wins over allowedProps and the known list', () => {
    const policy = { knownPropsOnly: true, allowedProps: ['className'], blockedProps: ['className', 'href'] };
    expect(sanitizeSpecProps({ className: 'x', href: '/a', title: 't' }, policy)).toEqual({ title: 't' });
  });

  it('allowedTags replaces the built-in tag list, and re-enables tag in allow-list mode', () => {
    const policy = { allowedTags: ['section', 'form', 'my-widget', 'script', 'iframe', 'svg'] };
    expect(sanitizeSpecProps({ tag: 'section' }, policy)).toEqual({ tag: 'section' });
    expect(sanitizeSpecProps({ tag: 'form' }, policy)).toEqual({ tag: 'form' });
    expect(sanitizeSpecProps({ tag: 'my-widget' }, policy)).toEqual({ tag: 'my-widget' });
    expect(sanitizeSpecProps({ tag: 'div' }, policy)).toEqual({});
    for (const tag of ['script', 'SCRIPT', 'iframe', 'svg']) expect(sanitizeSpecProps({ tag }, policy)).toEqual({});

    expect(sanitizeSpecProps({ tag: 'section' }, { knownPropsOnly: true })).toEqual({});
    expect(sanitizeSpecProps({ tag: 'section' }, { knownPropsOnly: true, allowedTags: ['section'] })).toEqual({ tag: 'section' });
    expect(sanitizeSpecProps({ tag: 'div' }, { knownPropsOnly: true, allowedTags: ['section'] })).toEqual({});
  });

  it('listing "tag" in allowedProps re-enables it with the built-in tag list', () => {
    const policy = { knownPropsOnly: true, allowedProps: ['tag'] };
    expect(sanitizeSpecProps({ tag: 'section' }, policy)).toEqual({ tag: 'section' });
    expect(sanitizeSpecProps({ tag: 'script' }, policy)).toEqual({});
    expect(sanitizeSpecProps({ tag: 'form' }, policy)).toEqual({});
  });

  it('a widened strict policy renders className and a listed tag through renderSpec', () => {
    const policy = { ...strictSanitizePolicy, allowedProps: ['className'], allowedTags: ['section'] };
    const { container } = render(
      <>{renderSpec({ Plain: { tag: 'section', className: 'mine', id: 'x', style: { color: 'red' }, children: 'hi' } }, registry, { sanitize: policy })}</>,
    );
    const el = container.firstElementChild as HTMLElement;
    expect(el.className).toBe('mine');
    expect(el).not.toHaveAttribute('id');
    expect(el).not.toHaveAttribute('style');
    expect(el).toHaveAttribute('tag', 'section');
  });
});

describe('sanitizeSpecProps — URL props', () => {
  const DANGEROUS = [
    'javascript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\rscript:alert(1)',
    'j\ta\nv\ra\tscript:alert(1)',
    'javascript\t:alert(1)',
    '\x01javascript:alert(1)',
    '\x00javascript:alert(1)',
    '\x1f \t\n javascript:alert(1)',
    'JaVa\tScRiPt:alert(1)',
    '\u00a0javascript:alert(1)',
    '\u2028javascript:alert(1)',
    '\ufeffjavascript:alert(1)',
    'vb\tscript:msgbox(1)',
    'd\tata:text/html,<script>alert(1)</script>',
    '\x01data:text/html;base64,PHNjcmlwdD4=',
    'data:text\t/html,<svg onload=alert(1)>',
  ];
  const URL_ATTRIBUTES = [
    'href', 'src', 'srcSet', 'srcset', 'imageSrcSet', 'poster', 'action', 'formAction', 'formaction', 'xlinkHref',
    'xlink:href', 'ping', 'cite', 'background', 'data', 'codeBase', 'manifest', 'longDesc', 'HREF', 'Src',
  ];

  it.each(DANGEROUS.map((url) => [JSON.stringify(url), url]))('drops %s from href, with and without a policy', (_label, url) => {
    expect(sanitizeSpecProps({ href: url })).toEqual({});
    expect(sanitizeSpecProps({ href: url }, { allowedProtocols: ['https:'] })).toEqual({});
    expect(sanitizeSpecProps({ href: url }, strictSanitizePolicy)).toEqual({});
  });

  it.each(URL_ATTRIBUTES.map((name) => [name]))('checks the URL in %s', (name) => {
    expect(sanitizeSpecProps({ [name]: 'java\tscript:alert(1)' })).toEqual({});
    expect(sanitizeSpecProps({ [name]: '\x01javascript:alert(1)' })).toEqual({});
    expect(sanitizeSpecProps({ [name]: 'data:text/html,x' })).toEqual({});
    expect(sanitizeSpecProps({ [name]: 'https://example.com/a' })).toEqual({ [name]: 'https://example.com/a' });
    expect(sanitizeSpecProps({ [name]: 'ftp://example.com/a' }, { allowedProtocols: ['https:'] })).toEqual({});
    expect(sanitizeSpecProps({ [name]: '/relative' }, { allowedProtocols: ['https:'] })).toEqual({ [name]: '/relative' });
  });

  it('checks every candidate of srcSet and every URL of ping', () => {
    expect(sanitizeSpecProps({ srcSet: '/a.png 1x, /b.png 2x' })).toEqual({ srcSet: '/a.png 1x, /b.png 2x' });
    expect(sanitizeSpecProps({ srcSet: '/a.png 1x, java\tscript:alert(1) 2x' })).toEqual({});
    expect(sanitizeSpecProps({ srcSet: 'https://a.example/a.png 1x, ftp://b.example/b.png 2x' }, { allowedProtocols: ['https:'] })).toEqual({});
    expect(sanitizeSpecProps({ ping: 'https://a.example/p https://b.example/p' })).toEqual({ ping: 'https://a.example/p https://b.example/p' });
    expect(sanitizeSpecProps({ ping: 'https://a.example/p javascript:alert(1)' })).toEqual({});
  });

  it('reads an array or object the way an attribute would, as its string form', () => {
    expect(sanitizeSpecProps({ href: ['javascript:alert(1)'] })).toEqual({});
    expect(sanitizeSpecProps({ href: ['java\tscript:alert(1)'] })).toEqual({});
    expect(sanitizeSpecProps({ src: [['data:text/html,x']] })).toEqual({});
    expect(sanitizeSpecProps({ href: { toString: 'not a function' } })).toEqual({});
    expect(sanitizeSpecProps({ data: [1, 2, 3], src: ['/a.png'] })).toEqual({ data: [1, 2, 3], src: ['/a.png'] });
    expect(sanitizeSpecProps({ data: { rows: 2 } })).toEqual({ data: { rows: 2 } });
    expect(sanitizeSpecProps({ href: 5, src: true, action: null })).toEqual({ href: 5, src: true, action: null });
  });

  it('keeps the value as written when the URL is allowed', () => {
    expect(sanitizeSpecProps({ href: ' https://example.com/a b ' })).toEqual({ href: ' https://example.com/a b ' });
    expect(sanitizeSpecProps({ href: 'ht\ttps://example.com' }, { allowedProtocols: ['https:'] })).toEqual({ href: 'ht\ttps://example.com' });
    expect(sanitizeSpecProps({ href: '\x01mailto:a@example.com' }, strictSanitizePolicy)).toEqual({ href: '\x01mailto:a@example.com' });
    expect(sanitizeSpecProps({ href: '//example.com/a', src: 'a.png', cite: '#note', action: '?q=java script:' }, strictSanitizePolicy)).toEqual({
      href: '//example.com/a',
      src: 'a.png',
    });
    expect(sanitizeSpecProps({ cite: '#note', action: '?q=javascript:alert(1)', poster: './javascript:x' })).toEqual({
      cite: '#note',
      action: '?q=javascript:alert(1)',
      poster: './javascript:x',
    });
    expect(sanitizeSpecProps({ src: 'data:image/png;base64,AAAA', href: 'DATA:IMAGE/gif;base64,AAAA' })).toEqual({
      src: 'data:image/png;base64,AAAA',
      href: 'DATA:IMAGE/gif;base64,AAAA',
    });
  });

  it('a long run of whitespace before a scheme is checked in linear time', () => {
    const start = performance.now();
    expect(sanitizeSpecProps({ href: `${' \t'.repeat(200_000)}javascript:alert(1)` })).toEqual({});
    expect(sanitizeSpecProps({ srcSet: `${','.repeat(200_000)}javascript:alert(1)` })).toEqual({});
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

// `as` is the new name of the `tag` prop: the next minor of `@vaneui/ui` adds it to every component (`tag`
// keeps working, and `as` wins when both are given). `sanitizeSpecProps` checked `tag` alone and
// passed `as` on like any prop it does not know, so with that `@vaneui/ui` a fence's `as: script` would
// render a <script>. The two names are one prop: the same check, under the name it was written in.

/** Element names the `tag` prop takes at the floor. */
const SAFE_ELEMENTS = [
  'div', 'p', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'blockquote', 'figure', 'pre', 'details', 'summary',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'a', 'code', 'em', 'kbd', 'mark', 'small', 'span', 'strong', 'time', 'img',
];

/** Element names it never takes at the floor, and strings that name no element. */
const REFUSED_NAMES = [
  'script', 'SCRIPT', 'Script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'link', 'meta', 'base',
  'template', 'noscript', 'slot', 'portal', 'fencedframe', 'html', 'head', 'body', 'title', 'svg', 'math',
  'form', 'input', 'button', 'textarea', 'select', 'option', 'fieldset',
  'my-widget', 'Card', '', ' ', ' section', 'section ', 'sec\ntion', 'section script', 'section>', 'constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty',
];

/** Values that are not strings: from YAML (class instances from its explicit tags), or from an app that calls the function itself. */
const NOT_NAMES: ReadonlyArray<[string, unknown]> = [
  ['null', null],
  ['undefined', undefined],
  ['true', true],
  ['false', false],
  ['a number', 1],
  ['zero', 0],
  ['NaN', NaN],
  ['a map', { a: 1 }],
  ['an empty map', {}],
  ['a map whose toString is an element name', { toString: 'section' }],
  ['a map whose toString gives an element name', { toString: () => 'section' }],
  ['a map without a prototype', Object.create(null)],
  ['a list holding a safe element', ['section']],
  ['a list holding a forbidden element', ['script']],
  ['an empty list', []],
  ['a map shaped like a Markdoc tag', { $$mdtype: 'Tag', name: 'script', attributes: {}, children: ['alert(1)'] }],
  ['a Date', new Date(0)],
  ['a Set', new Set(['section'])],
  ['a Map', new Map([['section', 1]])],
  ['binary data', new Uint8Array([115])],
  ['a String object', Object('section')],
  ['a symbol', Symbol('section')],
  ['a function', () => null],
  ['a React element', <script key="x" />],
  ['a React component', React.forwardRef(() => null)],
];

describe('sanitizeSpecProps — `as` is checked like `tag`', () => {
  it.each(SAFE_ELEMENTS)('keeps as: %s, under the name `as`', (name) => {
    expect(sanitizeSpecProps({ as: name })).toEqual({ as: name });
  });

  it('returns it in lower case', () => {
    expect(sanitizeSpecProps({ as: 'H2' })).toEqual({ as: 'h2' });
    expect(sanitizeSpecProps({ as: 'Section' })).toEqual({ as: 'section' });
    expect(sanitizeSpecProps({ as: 'BLOCKQUOTE' })).toEqual({ as: 'blockquote' });
  });

  it.each(REFUSED_NAMES.map((name) => [JSON.stringify(name), name]))('drops as: %s', (_label, name) => {
    expect(sanitizeSpecProps({ as: name, keep: 1 })).toEqual({ keep: 1 });
  });

  it.each(NOT_NAMES)('drops an `as` that is %s', (_kind, value) => {
    const out = sanitizeSpecProps({ as: value, keep: 1 });
    expect(Object.keys(out)).toEqual(['keep']);
  });

  it.each([
    [{ tag: 'section', as: 'script' }, { tag: 'section' }],
    [{ as: 'script', tag: 'section' }, { tag: 'section' }],
    [{ tag: 'script', as: 'section' }, { as: 'section' }],
    [{ as: 'section', tag: 'script' }, { as: 'section' }],
    [{ tag: 'H2', as: 'H3' }, { tag: 'h2', as: 'h3' }],
    [{ tag: 'script', as: 'iframe' }, {}],
    [{ tag: 'section', as: null }, { tag: 'section' }],
    [{ tag: 'section', as: true }, { tag: 'section' }],
    [{ tag: ['section'], as: 'section' }, { as: 'section' }],
  ] as Array<[Record<string, unknown>, Record<string, unknown>]>)('checks each on its own when both are given: %j gives %j', (props, expected) => {
    const copy = { ...props };
    const out = sanitizeSpecProps(props);
    expect(out).toEqual(expected);
    // `toEqual` ignores a key that holds `undefined`, which `as` would still win with.
    expect(Object.keys(out).sort()).toEqual(Object.keys(expected).sort());
    expect(props).toEqual(copy);
  });

  // The same rules at every level: whatever `tag` gives, `as` gives under its own name.
  const LEVELS: ReadonlyArray<[string, SanitizePolicy | undefined]> = [
    ['no policy', undefined],
    ['an empty policy', {}],
    ['allowedProtocols only', { allowedProtocols: ['https:'] }],
    ['allowedTags', { allowedTags: ['section', 'form', 'my-widget', 'script', 'iframe', 'svg'] }],
    ['an empty allowedTags', { allowedTags: [] }],
    ['strictSanitizePolicy', strictSanitizePolicy],
    ['untrustedPreset', untrustedPreset.sanitize],
    ['strictSanitizePolicy with allowedTags', { ...strictSanitizePolicy, allowedTags: ['section', 'form', 'script'] }],
    ['strictSanitizePolicy with allowedProps: ["tag"]', { ...strictSanitizePolicy, allowedProps: ['tag'] }],
    ['strictSanitizePolicy with both names in allowedProps', { ...strictSanitizePolicy, allowedProps: ['tag', 'as'] }],
    ['blockedProps: ["tag"]', { blockedProps: ['tag'] }],
    ['blockedProps with both names', { blockedProps: ['tag', 'as'] }],
  ];

  it.each(LEVELS)('gives what the same `tag` gives, with %s', (_level, policy) => {
    const values: unknown[] = [...SAFE_ELEMENTS, 'H2', ...REFUSED_NAMES, ...NOT_NAMES.map(([, value]) => value)];
    const differing = values.flatMap((value) => {
      const byTag = sanitizeSpecProps({ tag: value }, policy);
      const byAs = sanitizeSpecProps({ as: value }, policy);
      const expected = 'tag' in byTag ? { as: byTag.tag } : {};
      const same = Object.keys(byAs).join() === Object.keys(expected).join() && Object.is(byAs.as, expected.as);
      return same ? [] : [[String(typeof value === 'object' && value !== null ? 'an object' : typeof value === 'symbol' ? 'a symbol' : value), byAs]];
    });
    expect(differing).toEqual([]);
  });
});

describe('SanitizePolicy — `tag` and `as` are one prop', () => {
  it('allow-list mode drops both', () => {
    for (const policy of [{ knownPropsOnly: true }, strictSanitizePolicy, untrustedPreset.sanitize]) {
      expect(sanitizeSpecProps({ tag: 'section', as: 'section', title: 't' }, policy)).toEqual({ title: 't' });
    }
  });

  it('allowedTags replaces the built-in list for both, and re-enables both in allow-list mode', () => {
    const allowedTags = ['section', 'form', 'my-widget', 'script', 'iframe', 'svg'];
    for (const policy of [{ allowedTags }, { knownPropsOnly: true, allowedTags }]) {
      expect(sanitizeSpecProps({ as: 'section' }, policy)).toEqual({ as: 'section' });
      expect(sanitizeSpecProps({ as: 'FORM' }, policy)).toEqual({ as: 'form' });
      expect(sanitizeSpecProps({ as: 'my-widget' }, policy)).toEqual({ as: 'my-widget' });
      expect(sanitizeSpecProps({ as: 'div' }, policy)).toEqual({});
      expect(sanitizeSpecProps({ tag: 'form', as: 'section' }, policy)).toEqual({ tag: 'form', as: 'section' });
      // The floor: never honoured, even when listed.
      for (const name of ['script', 'SCRIPT', 'iframe', 'svg']) expect(sanitizeSpecProps({ as: name }, policy)).toEqual({});
    }
  });

  it.each([['tag'], ['as']])('listing "%s" in allowedProps re-enables both, with the built-in list', (name) => {
    const policy = { ...strictSanitizePolicy, allowedProps: [name] };
    expect(sanitizeSpecProps({ tag: 'section' }, policy)).toEqual({ tag: 'section' });
    expect(sanitizeSpecProps({ as: 'section' }, policy)).toEqual({ as: 'section' });
    expect(sanitizeSpecProps({ tag: 'H2', as: 'H3' }, policy)).toEqual({ tag: 'h2', as: 'h3' });
    for (const value of ['script', 'iframe', 'form', 'constructor', 1, true, null, ['section'], { a: 1 }]) {
      expect(sanitizeSpecProps({ tag: value, as: value }, policy)).toEqual({});
    }
  });

  it.each([['tag'], ['as']])('listing "%s" in blockedProps drops both, at the floor and when the policy re-enables them', (name) => {
    for (const policy of [
      { blockedProps: [name] },
      { blockedProps: [name], allowedTags: ['section'] },
      { ...strictSanitizePolicy, blockedProps: [name], allowedTags: ['section'] },
      { ...strictSanitizePolicy, blockedProps: [name], allowedProps: ['tag'] },
      { ...strictSanitizePolicy, blockedProps: [name], allowedProps: ['as'] },
    ]) {
      expect(sanitizeSpecProps({ tag: 'section' }, policy)).toEqual({});
      expect(sanitizeSpecProps({ as: 'section' }, policy)).toEqual({});
      expect(sanitizeSpecProps({ tag: 'section', as: 'section', title: 't' }, policy)).toEqual({ title: 't' });
    }
  });

  it('blocking or allowing another prop changes neither name', () => {
    expect(sanitizeSpecProps({ tag: 'section', as: 'article' }, { blockedProps: ['className'] })).toEqual({ tag: 'section', as: 'article' });
    expect(sanitizeSpecProps({ tag: 'section', as: 'article' }, { knownPropsOnly: true, allowedProps: ['className'] })).toEqual({});
  });
});

describe('renderSpec — `as` on components that render it', () => {
  const elementOf = (spec: Record<string, unknown>, sanitize?: SanitizePolicy): string | undefined => {
    const { container, unmount } = render(<>{renderSpec(spec, asRegistry, { sanitize })}</>);
    expect(container.textContent).toBe('Body');
    const name = container.firstElementChild?.tagName.toLowerCase();
    unmount();
    return name;
  };

  it('renders a safe element, and the default one for a forbidden or unusable name', () => {
    expect(elementOf({ component: 'Card', as: 'section', text: 'Body' })).toBe('section');
    expect(elementOf({ component: 'Card', tag: 'article', as: 'section', text: 'Body' })).toBe('section');
    expect(elementOf({ component: 'Card', as: 'iframe', text: 'Body' })).toBe('div');
    expect(elementOf({ component: 'Card', tag: 'article', as: 'iframe', text: 'Body' })).toBe('article');
    expect(elementOf({ component: 'Card', as: { a: 1 }, text: 'Body' })).toBe('div');
    expect(elementOf({ 'Card as': { text: 'Body' } })).toBe('div');
  });

  it('a widened strict policy renders a listed element', () => {
    const policy = { ...strictSanitizePolicy, allowedTags: ['section'] };
    expect(elementOf({ component: 'Card', as: 'section', text: 'Body' }, policy)).toBe('section');
    expect(elementOf({ component: 'Card', as: 'article', text: 'Body' }, policy)).toBe('div');
    expect(elementOf({ component: 'Card', as: 'section', text: 'Body' }, strictSanitizePolicy)).toBe('div');
  });
});
