/** @jest-environment node */
import React from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { Md } from '../components/md';
import { defaultRegistry } from '../registry';
import { parseYamlFrontmatter } from '../yaml';
import { untrustedPreset } from '../preset';
import { strictSanitizePolicy } from '../sanitize';
import { MdStream } from '../stream';
import { asRegistry } from './asRegistry';
import {
  AS_PAYLOADS,
  fence,
  FORBIDDEN_ELEMENTS,
  INHERITED_KEYS,
  markupWithOpener,
  OPENER_PAYLOADS,
  PAYLOADS,
  PLAIN_DATA_YAML,
  TAG_SHAPE_PAYLOADS,
} from './fencePayloads';

// What a fence may produce in server-rendered HTML, where a <script> or an
// <iframe srcdoc> in the markup runs as soon as the browser parses it.

const LEVELS = [
  ['floor (no policy)', undefined],
  ['untrusted level (untrustedPreset)', [untrustedPreset]],
] as const;

const FORBIDDEN_MARKUP = new RegExp(`<(?:${FORBIDDEN_ELEMENTS.join('|')})[\\s/>]|\\s(?:srcdoc|http-equiv|httpequiv|on[a-z]+)=`, 'i');

describe.each(LEVELS)('vaneui fence payloads, server-rendered HTML, %s', (_level, presets) => {
  const html = (yaml: string, renderer: (el: React.ReactElement) => string = renderToStaticMarkup) =>
    renderer(<Md content={fence(yaml)} parseFrontmatter={parseYamlFrontmatter} components={defaultRegistry} presets={presets as any} />);

  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  test.each(PAYLOADS.map((p) => [p.name, p]))('%s renders no forbidden element or attribute', (_name, { yaml, warns }) => {
    expect(html(yaml)).not.toMatch(FORBIDDEN_MARKUP);
    expect(html(yaml, renderToString)).not.toMatch(FORBIDDEN_MARKUP);
    if (!warns) expect(errorSpy).not.toHaveBeenCalled();
  });

  test.each(OPENER_PAYLOADS.map((p) => [p.name, p]))('%s: the link never keeps the opener', (_name, { yaml }) => {
    const out = html(yaml);
    expect(out).toMatch(/<a [^>]*href="https:\/\/example\.com\/"/);
    expect(markupWithOpener(out)).toEqual([]);
    expect(markupWithOpener(html(yaml, renderToString))).toEqual([]);
  });

  test('the script payload renders its text as escaped paragraph content', () => {
    const out = html('Text:\n  tag: script\n  children: "alert(document.domain)</script><script>alert(2)"');
    expect(out).toMatch(/<p [^>]*>alert\(document\.domain\)&lt;\/script&gt;&lt;script&gt;alert\(2\)<\/p>/);
  });

  test.each(INHERITED_KEYS.map((key) => [key]))('tag: %s falls back to the default element', (key) => {
    expect(html(`Text:\n  tag: ${key}\n  children: still here`)).toMatch(/<p [^>]*>still here<\/p>/);
  });
});

// `as` is the new name of `tag` in the next minor of `@vaneui/ui`, and wins over it: a fence with
// `as: script` wrote `<script>` into the server HTML of components that render their `as`
// (`asRegistry`), since the floor checked `tag` alone. The installed `@vaneui/ui` writes a passed
// `as` as an attribute, so there a dropped one leaves none.

describe.each(LEVELS)('vaneui fence payloads on components that render their `as`, server-rendered HTML, %s', (_level, presets) => {
  const props = { parseFrontmatter: parseYamlFrontmatter, components: asRegistry, presets: presets as any };

  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  describe.each([
    ['<Md>', Md],
    ['MdStream', MdStream],
  ] as const)('%s', (_renderer, Renderer) => {
    test.each(PAYLOADS.map((p) => [p.name, p]))('%s renders no forbidden element or attribute, and the document renders', (_name, { yaml, warns }) => {
      for (const renderer of [renderToStaticMarkup, renderToString]) {
        let out = '';
        expect(() => {
          out = renderer(<Renderer content={`${fence(yaml)}\n\nAfter the fence.`} {...props} />);
        }).not.toThrow();
        expect(out).not.toMatch(FORBIDDEN_MARKUP);
        expect(out).toContain('After the fence.');
      }
      if (!warns) expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  test('the script payload renders its text as escaped paragraph content', () => {
    const out = renderToStaticMarkup(
      <Md content={fence('Text:\n  as: script\n  children: "alert(document.domain)</script><script>alert(2)"')} {...props} />,
    );
    expect(out).toMatch(/<p [^>]*>alert\(document\.domain\)&lt;\/script&gt;&lt;script&gt;alert\(2\)<\/p>/);
  });

  test.each(INHERITED_KEYS.map((key) => [key]))('as: %s falls back to the default element', (key) => {
    const out = renderToStaticMarkup(<Md content={fence(`Text:\n  as: ${key}\n  children: still here`)} {...props} />);
    expect(out).toMatch(/<p [^>]*>still here<\/p>/);
  });
});

describe('vaneui fence `as` at the floor, server-rendered HTML', () => {
  const html = (yaml: string, components = asRegistry) =>
    renderToStaticMarkup(<Md content={fence(yaml)} parseFrontmatter={parseYamlFrontmatter} components={components} />);

  test.each([
    ['a safe name', 'as: article', 'article'],
    ['a safe name in upper case, written in lower case', 'as: ARTICLE', 'article'],
    ['a safe `as` next to a safe `tag`', 'tag: section\n  as: article', 'article'],
    ['a forbidden `as` next to a safe `tag`', 'tag: section\n  as: script', 'section'],
    ['a safe `as` next to a forbidden `tag`', 'tag: script\n  as: article', 'article'],
  ])('%s', (_name, lines, element) => {
    expect(html(`Card:\n  ${lines}\n  children: Body`)).toMatch(new RegExp(`<${element} [^>]*class="[^"]*vane-card[^>]*>Body</${element}>`));
  });

  test('the installed @vaneui/ui writes no attribute for an `as` that was dropped', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const written = AS_PAYLOADS.flatMap(({ name, yaml }) =>
      [...html(yaml, defaultRegistry).matchAll(/\sas="([^"]*)"/g)].map((match) => `${name}: as="${match[1]}"`),
    );
    // A safe `as` next to a forbidden `tag` stays: a harmless attribute here.
    expect(written.filter((entry) => !entry.endsWith('as="section"'))).toEqual([]);
    errorSpy.mockRestore();
  });
});

describe('vaneui fence, server-rendered HTML, trusted documents', () => {
  test('className, id, style and a safe tag render as before', () => {
    const out = renderToStaticMarkup(
      <Md
        content={fence('Card:\n  tag: article\n  id: intro\n  className: mine\n  style:\n    maxWidth: 320px\n  children: Body')}
        parseFrontmatter={parseYamlFrontmatter}
        components={defaultRegistry}
      />,
    );
    const article = /<article [^>]*>Body<\/article>/.exec(out)?.[0];
    expect(article).toMatch(/ id="intro"/);
    expect(article).toMatch(/class="[^"]*\bmine\b[^"]*"/);
    expect(article).toMatch(/style="max-width:320px"/);
  });
});

describe.each(LEVELS)('URL props in a vaneui fence, server-rendered HTML, %s', (_level, presets) => {
  const URLS = ['"java\\tscript:alert(1)"', '"\\x01javascript:alert(1)"', '"java\\nscript:alert(1)"', '"  JAVASCRIPT:alert(1)"', '"vb\\tscript:x"', '"d\\tata:text/html,x"'];

  test.each(URLS.map((url) => [url]))('href: %s never reaches the markup', (url) => {
    const out = renderToStaticMarkup(
      <Md
        content={fence(`Col:\n  - Button:\n      href: ${url}\n      text: go\n  - Link:\n      href: ${url}\n      text: go\n  - Img:\n      src: ${url}\n      alt: x`)}
        parseFrontmatter={parseYamlFrontmatter}
        components={defaultRegistry}
        presets={presets as any}
      />,
    );
    expect(out).not.toMatch(/\s(?:href|src)=/i);
    expect(out).not.toMatch(/script:|data:/i);
  });
});

// Data that only looks like a Markdoc tag (`TAG_SHAPE_PAYLOADS`), read from the frontmatter with the
// README's untrusted setup: Markdoc's renderer made an element of it, so the script payload wrote
// `<script>alert(1)</script>` into the server HTML. It renders as nothing, like plain data.

describe.each([
  ...LEVELS,
  ['sanitize: strictSanitizePolicy', undefined, strictSanitizePolicy],
] as const)('data that looks like a Markdoc tag in the frontmatter, server-rendered HTML, %s', (_level, presets, sanitize?) => {
  const html = (yaml: string, renderer: (el: React.ReactElement) => string = renderToStaticMarkup) =>
    renderer(
      <Md
        content={`---\nx: ${yaml}\n---\n\nBefore {% $markdoc.frontmatter.x %} after.\n\n{% $markdoc.frontmatter.x %}\n\n## Anchor {% id=$markdoc.frontmatter.x %}\n\nThe end.`}
        parseFrontmatter={parseYamlFrontmatter}
        presets={presets as any}
        sanitize={sanitize}
      />,
    );

  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  test.each(TAG_SHAPE_PAYLOADS.map((p) => [p.name, p.yaml]))('%s renders no forbidden element or attribute, and as plain data', (_name, yaml) => {
    for (const renderer of [renderToStaticMarkup, renderToString]) {
      let out = '';
      expect(() => {
        out = html(yaml, renderer);
      }).not.toThrow();
      expect(out).not.toMatch(FORBIDDEN_MARKUP);
      expect(out).not.toMatch(/\[object |evil\.example|javascript:/);
      expect(out).toBe(html(PLAIN_DATA_YAML, renderer));
    }
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
