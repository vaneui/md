import type React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '@testing-library/react';
import { FORBIDDEN_ATTRIBUTES, FORBIDDEN_ELEMENTS } from './fencePayloads';
import { runWithTimeout } from './runWithTimeout';

// Shared by the tests of untrusted variable data (tag-shape-data.test.tsx, class-instance-data.test.tsx)
// and of what a `transform` hook returns (transform-result.test.tsx): the places the Markdown reads a
// variable, and the checks every rendered document passes.

/** Fails the test on a `console.error`, which is how React reports an element or a value it cannot render. */
export const failOnConsoleError = (): void => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => spy.mockRestore());
};

/** Ids from `useId` differ between two roots. */
export const normalize = (html: string): string => html.replace(/«r[0-9a-z]+»/g, '«id»').replace(/_r_[0-9a-z]+_/g, '_id_');

export const FORBIDDEN_SELECTOR = FORBIDDEN_ELEMENTS.join(',');

/**
 * Whether two rendered documents are the same DOM: the same elements, text and attribute values,
 * ids from `useId` aside, in any attribute order (an element MdStream keeps from an earlier step
 * gets an attribute added later at the end of its list).
 */
export const sameDom = (received: HTMLElement, expected: HTMLElement): boolean => {
  const normalized = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) element.setAttribute(attribute.name, normalize(attribute.value));
    }
    return copy;
  };
  return normalized(received).isEqualNode(normalized(expected));
};

/** What must never appear in a rendered tree: a forbidden element, a forbidden attribute, junk text. */
export const expectInert = (root: Element): void => {
  expect([...root.querySelectorAll(FORBIDDEN_SELECTOR)].map((element) => element.outerHTML.slice(0, 80))).toEqual([]);
  const attributes = [...root.querySelectorAll('*')].flatMap((element) =>
    [...element.attributes].map((attribute) => attribute.name.toLowerCase()).filter((name) => FORBIDDEN_ATTRIBUTES.test(name)),
  );
  expect(attributes).toEqual([]);
  expect(root.innerHTML.match(/.{0,60}(?:\[object |evil\.example|javascript:).{0,20}/g) ?? []).toEqual([]);
};

/** The client render's markup, inert, with the document's last words in it. */
export const clientHtml = (element: React.ReactElement): string =>
  runWithTimeout(() => {
    const { container, unmount } = render(element);
    expectInert(container);
    expect(container.textContent).toContain('The end.');
    const html = normalize(container.innerHTML);
    unmount();
    return html;
  }, 10000);

/** Server markup, inert, with the document's last words in it. */
export const serverHtml = (element: React.ReactElement): string =>
  runWithTimeout(() => {
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(element);
    }).not.toThrow();
    const host = document.createElement('div');
    host.innerHTML = html;
    expectInert(host);
    expect(html).toContain('The end.');
    return normalize(html);
  }, 10000);

/** The partials the documents use: each shows the value it is given. */
export const PARTIALS = {
  block: 'Partial {% $value %} body.',
  inline: 'inline {% $value %} text',
};

/**
 * A place the Markdown reads the variable `v`, with the words around it that must still render. A
 * site whose value is an attribute (`attribute: true`) puts the value in an element's attribute,
 * not in its content.
 */
export interface Site {
  name: string;
  markdown: (v: string) => string;
  /** Text of the site that renders whatever the value is. */
  words: readonly string[];
  attribute?: boolean;
}

/** Every place the Markdown reads a variable. */
export const SITES: readonly Site[] = [
  { name: 'inline in a paragraph', markdown: (v) => `Before {% ${v} %} after.`, words: ['Before', 'after.'] },
  { name: 'on its own line', markdown: (v) => `{% ${v} %}`, words: [] },
  { name: 'in a heading', markdown: (v) => `# Heading {% ${v} %}`, words: ['Heading'] },
  { name: 'as an annotation', markdown: (v) => `## Anchor {% id=${v} %}`, words: ['Anchor'], attribute: true },
  { name: 'in a list item', markdown: (v) => `- Item {% ${v} %}\n- Second item`, words: ['Item', 'Second item'] },
  { name: 'in a table cell', markdown: (v) => `| Head | Other |\n|---|---|\n| Cell {% ${v} %} | d |`, words: ['Head', 'Other', 'Cell', 'd'] },
  { name: 'in link text', markdown: (v) => `A [link {% ${v} %}](/x) here.`, words: ['A ', 'link', 'here.'] },
  { name: 'in bold text', markdown: (v) => `Some **bold {% ${v} %}** text.`, words: ['Some ', 'bold', 'text.'] },
  { name: 'in a quote', markdown: (v) => `> Quote {% ${v} %}`, words: ['Quote'] },
  { name: 'in a condition', markdown: (v) => `{% if true %}\nIn a condition: {% ${v} %}\n{% /if %}`, words: ['In a condition:'] },
  { name: "as a function's result", markdown: (v) => `Through a function: {% default(${v}, "none") %}`, words: ['Through a function:'] },
  { name: "as a code block's content", markdown: (v) => '```js {% content=' + v + ' %}\nfence body\n```', words: [], attribute: true },
  { name: "in a block partial's variables", markdown: (v) => `{% partial file="block" variables={value: ${v}} /%}`, words: ['Partial', 'body.'] },
  {
    name: "in an inline partial's variables",
    markdown: (v) => `Inline partial: {% partial file="inline" variables={value: ${v}} /%} here.`,
    words: ['Inline partial:', 'inline', 'text', 'here.'],
  },
];

/** The sites that read the value as content, not as an attribute. */
export const CONTENT_SITES: readonly Site[] = SITES.filter((site) => !site.attribute);

/** Every site in `sites` reading the variable `v`, then a last paragraph. */
export const sitesDocument = (v: string, sites: readonly Site[] = SITES): string =>
  [...sites.map((site) => site.markdown(v)), 'The end.'].join('\n\n');
