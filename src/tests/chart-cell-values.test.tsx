import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { parse } from 'yaml';
import { Md } from '../components/md';
import { Md as ClientMd } from '../client';
import { MdStream } from '../stream';
import { defaultRegistry } from '../registry';
import { chartFenceProps, chartsRegistry } from '../charts';
import { strictSanitizePolicy } from '../sanitize';
import { parseYamlFrontmatter } from '../yaml';
import type { ComponentRegistry } from '../spec';
import type { MdProps } from '../types';
import { CHART_CELL_PAYLOADS, fence, NOT_TEXT_CELL_VALUES, type ChartCellPayload } from './fencePayloads';

// The README promises that a mistake in a chart fence never stops the document: each entry of
// `chartsRegistry` checks and copies the fence's props before the chart renders. The rows are
// copied as they are, though, and a chart writes the cell of its label column with `String(cell)`
// (the x axis labels, a ScatterChart's point labels and legend groups, a Heatmap's row labels, and
// the hidden data table of each). A cell such as `{month: {toString: 1}}` made the chart throw
// "Cannot convert object to primitive value", and the whole document rendered nothing, at the floor
// and with the setup the README gives for untrusted charts (`chartFenceProps` under the strict
// policy) alike; any other map was written as an `[object Object]` label and a list as its items
// joined by commas. Such a cell counts as missing: the chart renders as it does for a row without a
// value in that column, the other rows keep their labels, and the content after the fence renders.
// The same holds for the chart's own props a chart writes as text: an `aria-label` that is a map or a
// list (the caption of its data table, so a map threw "Objects are not valid as a React child"), and
// a ScatterChart's `xFormat` (number format options for the x axis, which the entry passed on
// unchecked, so options `Intl.NumberFormat` rejects threw).

/** Fails the test on a `console.error`, which is how React reports a value it cannot write. */
const failOnConsoleError = (): void => {
  let spy: jest.SpyInstance;
  beforeEach(() => {
    spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      throw new Error(`console.error: ${args.map(String).join(' ')}`);
    });
  });
  afterEach(() => spy.mockRestore());
};

const components: ComponentRegistry = { ...defaultRegistry, ...chartsRegistry };
const base: Partial<MdProps> = { parseFrontmatter: parseYamlFrontmatter, components };

/** The setup the README gives for charts in untrusted documents. */
const STRICT_WITH_CHARTS = { ...strictSanitizePolicy, allowedProps: [...chartFenceProps] };

const LEVELS: Array<[string, Partial<MdProps>]> = [
  ['the floor (no policy)', {}],
  ['the strict policy with chartFenceProps (the README setup)', { sanitize: STRICT_WITH_CHARTS }],
];

/** A paragraph, the fence, and a paragraph after it. */
const documentWith = (yaml: string): string => `Before.\n\n${fence(yaml)}\n\nAfter the fence.`;

/**
 * Ids from `useId` differ between two roots: as React writes them, and as a chart writes them into
 * its gradient ids (`vc` and the id's letters and digits, `vcr0-0`).
 */
const normalize = (html: string): string =>
  html
    .replace(/«[rR][0-9a-zA-Z]*»/g, '«id»')
    .replace(/\bvc_?[rR]_?[0-9a-zA-Z]*_?(?=-)/g, 'vc_id')
    .replace(/_[rR]_[0-9a-zA-Z]+_/g, '_id_');

/** The visible signs of an error: the fence's parse error, a chart that misses its data, any error card. */
const ERROR_TEXT = /vaneui spec parse error|needs `|Error:/;

/** Text a value that is not text leaves behind when a chart writes it anyway. */
const JUNK_TEXT = /\[object /;

/** The client render's markup: the paragraph after the fence is there, no error card, no junk. */
const clientHtml = (element: React.ReactElement): string => {
  const { container, unmount } = render(element);
  expect(container.textContent).toContain('After the fence.');
  expect(container.textContent).not.toMatch(ERROR_TEXT);
  expect(container.innerHTML).not.toMatch(JUNK_TEXT);
  const html = normalize(container.innerHTML);
  unmount();
  return html;
};

/** Server markup: it renders, the paragraph after the fence is there, no error card, no junk. */
const serverHtml = (element: React.ReactElement): string => {
  let html = '';
  expect(() => {
    html = renderToStaticMarkup(element);
  }).not.toThrow();
  expect(html).toContain('After the fence.');
  expect(html).not.toMatch(ERROR_TEXT);
  expect(html).not.toMatch(JUNK_TEXT);
  return normalize(html);
};

const CLIENT_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['the client <Md>', (props) => <ClientMd {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

const SERVER_RENDERERS: Array<[string, (props: MdProps) => React.ReactElement]> = [
  ['<Md>', (props) => <Md {...props} />],
  ['MdStream', (props) => <MdStream {...props} />],
];

/** The markup of the fence without the cell, once per renderer, level and payload. */
const expectedCache = new Map<string, string>();
const expectedHtml = (key: string, make: () => string): string => {
  if (!expectedCache.has(key)) expectedCache.set(key, make());
  return expectedCache.get(key)!;
};

const CELL_CASES = CHART_CELL_PAYLOADS.flatMap((payload) =>
  NOT_TEXT_CELL_VALUES.map(([kind, value]) => [payload.name, kind, payload, value] as const),
);

describe.each(LEVELS)('a chart label cell that is not text, at %s', (level, levelProps) => {
  failOnConsoleError();

  describe.each(CLIENT_RENDERERS)('%s', (renderer, renderMd) => {
    test.each(CELL_CASES)('%s, holding %s: counts as missing; the other rows keep their labels and the document renders', (_name, _kind, payload, value) => {
      const expected = expectedHtml(`client ${level} ${renderer} ${payload.name}`, () =>
        clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) })),
      );
      const { container, unmount } = render(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }));
      for (const label of payload.labels) expect(container.textContent).toContain(label);
      unmount();
      expect(clientHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }))).toBe(expected);
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (renderer, renderMd) => {
    test.each(CELL_CASES)('%s, holding %s: counts as missing; the document renders', (_name, _kind, payload, value) => {
      const expected = expectedHtml(`server ${level} ${renderer} ${payload.name}`, () =>
        serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.without) })),
      );
      expect(serverHtml(renderMd({ ...base, ...levelProps, content: documentWith(payload.yaml(value)) }))).toBe(expected);
    });
  });
});

/** The cells of the hidden data tables, row by row. */
const tableRows = (root: ParentNode): Array<Array<string | undefined>> =>
  [...root.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()));

describe('controls: label cells that are text render as before (passes before the change)', () => {
  failOnConsoleError();

  /** The time axis formats its labels, so its cells are not read back as they are written. */
  const TEXT_PAYLOADS = CHART_CELL_PAYLOADS.filter((payload) => !payload.name.includes('time axis'));

  describe.each(LEVELS)('at %s', (_level, levelProps) => {
    test.each(TEXT_PAYLOADS.flatMap((payload) => [['a string', 'Jan', 'Jan'], ['a number', '2024', '2024']].map(([kind, yaml, text]) => [payload.name, kind, payload, yaml, text] as const)))(
      '%s, holding %s: written as the label, next to the other labels (client and server markup)',
      (_name, _kind, payload: ChartCellPayload, yaml, text) => {
        const content = documentWith(payload.yaml(yaml));
        const { container } = render(<Md {...base} {...levelProps} content={content} />);
        expect(tableRows(container).flat()).toEqual(expect.arrayContaining([text, ...payload.labels]));
        const host = document.createElement('div');
        host.innerHTML = serverHtml(<Md {...base} {...levelProps} content={content} />);
        expect(tableRows(host)).toEqual(tableRows(container));
      },
    );
  });

  test('the rows of an ordinary BarChart, as before', () => {
    const yaml = 'BarChart:\n  x: month\n  data:\n    - { month: Jan, web: 120, mobile: 80 }\n    - { month: 2024, web: 140, mobile: 95 }';
    for (const levelProps of [{}, { sanitize: STRICT_WITH_CHARTS }]) {
      const { container, unmount } = render(<Md {...base} {...levelProps} content={documentWith(yaml)} />);
      expect(tableRows(container)).toEqual([['Jan', '120', '80'], ['2024', '140', '95']]);
      expect(container.querySelectorAll('.vane-chart-bar')).toHaveLength(4);
      unmount();
    }
  });
});

// A chart reads the cell of its label column from each row by name (`row[x]`). The entry copied the
// rows into plain maps, so a label column named after a property every map inherits read the
// inherited value in a row without a cell of its own: `x: constructor` labelled that row
// `function Object() { [native code] }` (on the axis, in the hidden data table, as a ScatterChart's
// point label or legend group, as a Heatmap's row label), `toString`, `hasOwnProperty` and `valueOf`
// the source text of those functions, and `__proto__` `[object Object]`. Only a row's own cells
// count: such a row has an empty label, as in a column with any other name, the rows with a cell of
// their own in that column keep it, and the chart and the document render.

/**
 * Names of properties every map inherits, as the name of a chart's label column, and whether the
 * rows hold cells of their own in that column. A row with an own `toString` cell is a map the floor
 * drops as a value that cannot be turned into text (`'' + {toString: "Feb"}` throws), and an own
 * `__proto__` cell is left out when the rows are copied, so those two columns hold no own cells here.
 */
const INHERITED_NAMES: ReadonlyArray<[name: string, ownCells: boolean]> = [
  ['constructor', true],
  ['hasOwnProperty', true],
  ['valueOf', true],
  ['toString', false],
  ['__proto__', false],
];

/** `name` with its first letter replaced by `z`: a column name no map inherits, which the chart writes the same way. */
const ownNameFor = (name: string): string => name.replace(/[a-z]/i, (letter) => (letter === letter.toUpperCase() ? 'Z' : 'z'));

/**
 * Markup with every form of the column name the chart writes (as it is, and as words: `has own
 * property`, `Has own property`) turned into the form of `ownNameFor(name)`.
 */
const renamed = (html: string, name: string): string => {
  const words = name.split(/_+|(?=[A-Z])/).filter(Boolean);
  const pattern = new RegExp(`_*${words.join('[\\s_-]*')}_*`, 'gi');
  return html.replace(pattern, (match) => ownNameFor(match));
};

/** A payload's fence without the first row's label cell, its label column named `name`, the other rows' cells kept or left out. */
const withColumnNamed = (payload: ChartCellPayload, name: string, ownCells: boolean): string => {
  const yaml = ownCells ? payload.without : payload.without.replace(new RegExp(`\\b${payload.column}: [^,}]+, ?`, 'g'), '');
  return yaml.replace(new RegExp(`\\b${payload.column}\\b`, 'g'), name);
};

/** Text an inherited property leaves behind when a chart writes it as a label. */
const INHERITED_JUNK = /\[native code\]|function \w*\s*\(|\[object /;

const INHERITED_CASES = CHART_CELL_PAYLOADS.flatMap((payload) =>
  INHERITED_NAMES.map(([name, ownCells]) => [payload.name, name, ownCells ? 'its other rows holding their own cells' : 'no row holding an own cell', payload, ownCells] as const),
);

describe.each(LEVELS)('a chart label column named after an inherited property, at %s', (level, levelProps) => {
  failOnConsoleError();

  test('the payloads name their label column in the YAML, and the column can be emptied', () => {
    for (const payload of CHART_CELL_PAYLOADS) {
      for (const ownCells of [true, false]) {
        const yaml = withColumnNamed(payload, 'nolabel', ownCells);
        expect(yaml).not.toMatch(new RegExp(`\\b${payload.column}\\b`));
        expect(yaml.split('nolabel').length - 1).toBe(ownCells ? 1 + payload.labels.length : 1);
      }
    }
    expect(INHERITED_NAMES.map(([name]) => renamed(name, name))).toEqual(INHERITED_NAMES.map(([name]) => ownNameFor(name)));
  });

  describe.each(CLIENT_RENDERERS)('%s', (renderer, renderMd) => {
    test.each(INHERITED_CASES)('%s, named %s, %s: a row without its own cell has an empty label, and the chart and the document render', (_name, name, _cells, payload, ownCells) => {
      const props = { ...base, ...levelProps };
      const html = clientHtml(renderMd({ ...props, content: documentWith(withColumnNamed(payload, name, ownCells)) }));
      expect(html).not.toMatch(INHERITED_JUNK);
      const expected = expectedHtml(`inherited client ${level} ${renderer} ${payload.name} ${name} ${ownCells}`, () =>
        clientHtml(renderMd({ ...props, content: documentWith(withColumnNamed(payload, ownNameFor(name), ownCells)) })),
      );
      expect(renamed(html, name)).toBe(expected);
      if (!ownCells) return;
      const { container, unmount } = render(renderMd({ ...props, content: documentWith(withColumnNamed(payload, name, ownCells)) }));
      for (const label of payload.labels) expect(container.textContent).toContain(label);
      unmount();
    });
  });

  describe.each(SERVER_RENDERERS)('server markup of %s', (renderer, renderMd) => {
    test.each(INHERITED_CASES)('%s, named %s, %s: a row without its own cell has an empty label, and the chart and the document render', (_name, name, _cells, payload, ownCells) => {
      const props = { ...base, ...levelProps };
      const html = serverHtml(renderMd({ ...props, content: documentWith(withColumnNamed(payload, name, ownCells)) }));
      expect(html).not.toMatch(INHERITED_JUNK);
      if (ownCells) for (const label of payload.labels) expect(html).toContain(label);
      const expected = expectedHtml(`inherited server ${level} ${renderer} ${payload.name} ${name} ${ownCells}`, () =>
        serverHtml(renderMd({ ...props, content: documentWith(withColumnNamed(payload, ownNameFor(name), ownCells)) })),
      );
      expect(renamed(html, name)).toBe(expected);
    });
  });
});

describe('MdStream, chart fences whose label column is named after an inherited property, streamed one character at a time', () => {
  failOnConsoleError();

  /** Every payload's fence, its label column named `name`, with a paragraph between them. */
  const inheritedDocument = (name: string): string =>
    ['Before.', ...CHART_CELL_PAYLOADS.flatMap((payload) => [fence(withColumnNamed(payload, name, true)), `After ${payload.name}.`]), 'After the fence.'].join('\n\n');

  test.each([
    ['the floor', 'constructor', {}],
    ['the README setup for untrusted charts', 'valueOf', { sanitize: STRICT_WITH_CHARTS }],
  ] as const)('at %s, named %s: no step shows an inherited value or an error, and it ends equal to <Md>', (_level, name, levelProps) => {
    const props = { ...base, ...levelProps };
    const content = inheritedDocument(name);
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const wrong: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      if (INHERITED_JUNK.test(container.innerHTML) || ERROR_TEXT.test(container.textContent ?? '')) {
        wrong.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
      }
    }
    expect(wrong).toEqual([]);
    for (const payload of CHART_CELL_PAYLOADS) for (const label of payload.labels) expect(container.textContent).toContain(label);
    sameDom(container, clientDom(<Md {...props} content={content} />));
  });
});

// A chart names itself with its `aria-label` (the label of its plot and the caption of its data
// table). At the floor a map reached the chart as it was given: the caption threw "Objects are not
// valid as a React child" on nine charts, and the other three wrote `aria-label="[object Object]"`.
// The strict policy passes an `aria-*` prop only as a primitive, so there it was dropped already.

/** A chart of each kind with the data it needs, `aria-label` holding a value, and without it. */
const CHART_FENCES: ReadonlyArray<[chart: string, yaml: (extra: string) => string]> = [
  ['LineChart', (extra) => `LineChart:\n${extra}  x: month\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}`],
  ['AreaChart', (extra) => `AreaChart:\n${extra}  x: month\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}`],
  ['BarChart', (extra) => `BarChart:\n${extra}  x: month\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}`],
  ['ComboChart', (extra) => `ComboChart:\n${extra}  x: month\n  bars: [web]\n  lines: [mobile]\n  data:\n    - {month: Jan, web: 3, mobile: 1}\n    - {month: Feb, web: 5, mobile: 2}`],
  ['ScatterChart', (extra) => `ScatterChart:\n${extra}  x: income\n  y: rent\n  data:\n    - {income: 21, rent: 1100}\n    - {income: 18, rent: 850}`],
  ['Heatmap', (extra) => `Heatmap:\n${extra}  y: day\n  data:\n    - {day: Mon, morning: 3}\n    - {day: Tue, morning: 5}`],
  ['DonutChart', (extra) => `DonutChart:\n${extra}  data:\n    - {label: Pro, value: 54}\n    - {label: Team, value: 28}`],
  ['FunnelChart', (extra) => `FunnelChart:\n${extra}  data:\n    - {label: Visited, value: 120}\n    - {label: Paid, value: 42}`],
  ['BarList', (extra) => `BarList:\n${extra}  data:\n    - {label: /docs, value: 940}\n    - {label: /blocks, value: 610}`],
  ['StatusTracker', (extra) => `StatusTracker:\n${extra}  data:\n    - {label: Mon, status: success}\n    - {label: Tue, status: danger}`],
  ['Sparkline', (extra) => `Sparkline:\n${extra}  data: [3, 5, 4]`],
  ['Gauge', (extra) => `Gauge:\n${extra}  value: 72`],
];

const NOT_TEXT_LABELS: ReadonlyArray<[kind: string, yaml: string]> = [
  ['a plain map', '{a: 1}'],
  ['an empty map', '{}'],
  ['a list', '[Plans, by, month]'],
  ['a list holding a map', '[{a: 1}]'],
];

describe.each(LEVELS)("a chart's aria-label that is not text, at %s", (_level, levelProps) => {
  failOnConsoleError();

  test('every chart of chartsRegistry is covered', () => {
    expect(CHART_FENCES.map(([chart]) => chart).sort()).toEqual(Object.keys(chartsRegistry).sort());
  });

  test.each(CHART_FENCES.flatMap(([chart, yaml]) => NOT_TEXT_LABELS.map(([kind, value]) => [chart, kind, yaml, value] as const)))(
    '%s, holding %s: dropped; the chart names itself as without it (client and server markup)',
    (_chart, _kind, yaml, value) => {
      const props = { ...base, ...levelProps };
      const line = `  aria-label: ${value}\n`;
      expect(clientHtml(<Md {...props} content={documentWith(yaml(line))} />)).toBe(clientHtml(<Md {...props} content={documentWith(yaml(''))} />));
      expect(serverHtml(<Md {...props} content={documentWith(yaml(line))} />)).toBe(serverHtml(<Md {...props} content={documentWith(yaml(''))} />));
    },
  );

  test.each(CHART_FENCES)('%s: an aria-label that is text names the chart, as before (passes before the change)', (_chart, yaml) => {
    const html = serverHtml(<Md {...base} {...levelProps} content={documentWith(yaml('  aria-label: Quarterly figures\n'))} />);
    expect(html).toContain('Quarterly figures');
    expect(serverHtml(<Md {...base} {...levelProps} content={documentWith(yaml(''))} />)).not.toContain('Quarterly figures');
  });
});

// `xFormat` is a ScatterChart's number format for its x axis, the companion of `format`. The entry
// checks `format` with `Intl.NumberFormat` and drops options it rejects, but passed `xFormat` on as
// it came, so at the floor `xFormat: {style: currency}` threw "Currency code is required with
// currency style" and a currency holding `{toString: 1}` threw "Cannot convert object to primitive
// value": the whole document rendered nothing. `xFormat` is checked like `format` now, and it is in
// `chartFenceProps`, so the README setup for untrusted charts keeps it as well: there too a valid
// one formats the x axis and one `Intl.NumberFormat` rejects is dropped. Before, the strict policy
// dropped every `xFormat` as an unknown prop, valid or not.

describe.each(LEVELS)("a ScatterChart's xFormat, checked like format, at %s", (_level, levelProps) => {
  failOnConsoleError();

  const scatter = (extra: string) =>
    `ScatterChart:\n  x: share\n  y: rent\n${extra}  data:\n    - {share: 0.25, rent: 1100}\n    - {share: 0.5, rent: 850}\n    - {share: 0.75, rent: 1400}`;

  test.each([
    ['currency style without a currency', '{style: currency}'],
    ['a currency that is not a code', '{style: currency, currency: {a: 1}}'],
    ['a currency whose toString is a number', '{style: currency, currency: {toString: 1}}'],
    ['more fraction digits than Intl allows', '{maximumFractionDigits: 200}'],
    ['an unknown style', '{style: bananas}'],
  ])('%s: dropped; the x axis uses its default format (client and server markup)', (_case, value) => {
    const props = { ...base, ...levelProps };
    const line = `  xFormat: ${value}\n`;
    expect(clientHtml(<Md {...props} content={documentWith(scatter(line))} />)).toBe(clientHtml(<Md {...props} content={documentWith(scatter(''))} />));
    expect(serverHtml(<Md {...props} content={documentWith(scatter(line))} />)).toBe(serverHtml(<Md {...props} content={documentWith(scatter(''))} />));
  });

  test(`options Intl.NumberFormat accepts are kept and format the x axis (${
    Object.keys(levelProps).length === 0 ? 'passes before the change' : 'the strict policy dropped xFormat before the change'
  })`, () => {
    const content = documentWith(scatter('  xFormat: {style: percent}\n'));
    const { container } = render(<Md {...base} {...levelProps} content={content} />);
    expect(tableRows(container)[0]).toEqual(['25%', '1,100']);
    const host = document.createElement('div');
    host.innerHTML = serverHtml(<Md {...base} {...levelProps} content={content} />);
    expect(tableRows(host)[0]).toEqual(['25%', '1,100']);
  });

  test('an xFormat that is rejected leaves the x axis as without one, while a valid one changes it', () => {
    const props = { ...base, ...levelProps };
    const without = serverHtml(<Md {...props} content={documentWith(scatter(''))} />);
    expect(serverHtml(<Md {...props} content={documentWith(scatter('  xFormat: {style: bananas}\n'))} />)).toBe(without);
    expect(serverHtml(<Md {...props} content={documentWith(scatter('  xFormat: {style: percent}\n'))} />)).not.toBe(without);
  });
});

// The rest of the text a chart writes comes from props the entry checks already: series, bar, line
// and column labels, reference line and range labels, `strings`, `format`, the labels and notes of
// donut parts, funnel steps, bar list rows and tracker days. These hold the same values and render
// as without them, or leave out an item whose label is not text, as before.

interface CheckedPayload {
  name: string;
  yaml: (value: string) => string;
  without: string;
}

const ALREADY_CHECKED_PAYLOADS: readonly CheckedPayload[] = [
  {
    name: 'a series label',
    yaml: (v) => `BarChart:\n  x: month\n  series: [{key: web, label: ${v}}, mobile]\n  data:\n    - {month: Jan, web: 3, mobile: 1}`,
    without: 'BarChart:\n  x: month\n  series: [{key: web}, mobile]\n  data:\n    - {month: Jan, web: 3, mobile: 1}',
  },
  {
    name: 'a ComboChart bar label',
    yaml: (v) => `ComboChart:\n  x: month\n  bars: [{key: web, label: ${v}}]\n  lines: [mobile]\n  data:\n    - {month: Jan, web: 3, mobile: 1}`,
    without: 'ComboChart:\n  x: month\n  bars: [{key: web}]\n  lines: [mobile]\n  data:\n    - {month: Jan, web: 3, mobile: 1}',
  },
  {
    name: 'a ComboChart line label',
    yaml: (v) => `ComboChart:\n  x: month\n  bars: [web]\n  lines: [{key: mobile, label: ${v}}]\n  data:\n    - {month: Jan, web: 3, mobile: 1}`,
    without: 'ComboChart:\n  x: month\n  bars: [web]\n  lines: [{key: mobile}]\n  data:\n    - {month: Jan, web: 3, mobile: 1}',
  },
  {
    name: 'a Heatmap column label',
    yaml: (v) => `Heatmap:\n  y: day\n  columns: [{key: morning, label: ${v}}, evening]\n  data:\n    - {day: Mon, morning: 3, evening: 8}`,
    without: 'Heatmap:\n  y: day\n  columns: [{key: morning}, evening]\n  data:\n    - {day: Mon, morning: 3, evening: 8}',
  },
  {
    name: 'a reference line label',
    yaml: (v) => `LineChart:\n  x: month\n  referenceLines: [{y: 4, label: ${v}}]\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}`,
    without: 'LineChart:\n  x: month\n  referenceLines: [{y: 4}]\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}',
  },
  {
    name: 'a reference range label',
    yaml: (v) => `LineChart:\n  x: month\n  referenceRanges: [{y: [2, 4], label: ${v}}]\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}`,
    without: 'LineChart:\n  x: month\n  referenceRanges: [{y: [2, 4]}]\n  data:\n    - {month: Jan, web: 3}\n    - {month: Feb, web: 5}',
  },
  {
    name: 'a word in strings',
    yaml: (v) => `BarChart:\n  x: month\n  strings: {series: ${v}}\n  data:\n    - {month: Jan, web: 3, mobile: 1}`,
    without: 'BarChart:\n  x: month\n  data:\n    - {month: Jan, web: 3, mobile: 1}',
  },
  {
    name: 'a currency in format',
    yaml: (v) => `BarChart:\n  x: month\n  format: {style: currency, currency: ${v}}\n  data:\n    - {month: Jan, web: 3}`,
    without: 'BarChart:\n  x: month\n  data:\n    - {month: Jan, web: 3}',
  },
  ...['DonutChart', 'FunnelChart', 'BarList'].map((chart) => ({
    name: `a ${chart} label (the item is left out)`,
    yaml: (v: string) => `${chart}:\n  data:\n    - {label: ${v}, value: 30}\n    - {label: Pro, value: 54}\n    - {label: Team, value: 28}`,
    without: `${chart}:\n  data:\n    - {label: Pro, value: 54}\n    - {label: Team, value: 28}`,
  })),
  {
    name: 'a StatusTracker day label (the day is named by its position)',
    yaml: (v) => `StatusTracker:\n  data:\n    - {label: ${v}, status: success}\n    - {label: Tue, status: danger}`,
    without: 'StatusTracker:\n  data:\n    - {status: success}\n    - {label: Tue, status: danger}',
  },
  {
    name: 'a StatusTracker note',
    yaml: (v) => `StatusTracker:\n  data:\n    - {label: Mon, status: danger, note: ${v}}`,
    without: 'StatusTracker:\n  data:\n    - {label: Mon, status: danger}',
  },
];

describe.each(LEVELS)('text a chart writes from props its entry checks already, at %s (passes before the change)', (_level, levelProps) => {
  failOnConsoleError();

  test.each(ALREADY_CHECKED_PAYLOADS.flatMap((payload) => NOT_TEXT_CELL_VALUES.map(([kind, value]) => [payload.name, kind, payload, value] as const)))(
    '%s, holding %s: renders as without it (client and server markup)',
    (_name, _kind, payload, value) => {
      const props = { ...base, ...levelProps };
      expect(clientHtml(<Md {...props} content={documentWith(payload.yaml(value))} />)).toBe(clientHtml(<Md {...props} content={documentWith(payload.without)} />));
      expect(serverHtml(<Md {...props} content={documentWith(payload.yaml(value))} />)).toBe(serverHtml(<Md {...props} content={documentWith(payload.without)} />));
    },
  );
});

// While a model writes the fence, MdStream renders each step's YAML as it stands. The cell arrives
// in the middle of a row and stays to the end of the fence, so each step after it rendered nothing.

/** A parser that returns the YAML value as it is (see stream-fence.test.tsx). */
const rawParser = (raw: string) => parse(raw) as Record<string, unknown>;

/**
 * Whether two rendered documents are the same DOM, as `sameDom` in stream-fence.test.tsx reads
 * them: the same elements, text and attribute values, ids from `useId` aside, in any attribute order.
 */
const sameDom = (received: HTMLElement, expected: HTMLElement): void => {
  const normalized = (root: HTMLElement) => {
    const copy = root.cloneNode(true) as HTMLElement;
    for (const element of [copy, ...copy.querySelectorAll('*')]) {
      for (const attribute of [...element.attributes]) element.setAttribute(attribute.name, normalize(attribute.value));
    }
    return copy;
  };
  const [a, b] = [normalized(received), normalized(expected)];
  if (!a.isEqualNode(b)) expect(a.innerHTML).toBe(b.innerHTML);
};

/** A client render of `<Md>`, checked like `clientHtml`, still mounted. */
const clientDom = (element: React.ReactElement): HTMLElement => {
  const { container } = render(element);
  expect(container.textContent).toContain('After the fence.');
  expect(container.textContent).not.toMatch(ERROR_TEXT);
  return container;
};

/** Every payload's fence, each cell holding `value` (or left out), with a paragraph between them. */
const streamedDocument = (value?: string): string =>
  [
    'Before.',
    ...CHART_CELL_PAYLOADS.flatMap((payload: ChartCellPayload) => [fence(value === undefined ? payload.without : payload.yaml(value)), `After ${payload.name}.`]),
    'After the fence.',
  ].join('\n\n');

describe('MdStream, chart fences streamed one character at a time, with label cells that are not text', () => {
  failOnConsoleError();

  test.each([
    ['the floor', 'parseYamlFrontmatter', ...NOT_TEXT_CELL_VALUES[0], {}, parseYamlFrontmatter],
    ['the floor', 'a parser that returns the YAML value as it is', ...NOT_TEXT_CELL_VALUES[0], {}, rawParser],
    ['the floor', 'a parser that returns the YAML value as it is', ...NOT_TEXT_CELL_VALUES[3], {}, rawParser],
    ['the floor', 'parseYamlFrontmatter', ...NOT_TEXT_CELL_VALUES[5], {}, parseYamlFrontmatter],
    ['the README setup for untrusted charts', 'parseYamlFrontmatter', ...NOT_TEXT_CELL_VALUES[0], { sanitize: STRICT_WITH_CHARTS }, parseYamlFrontmatter],
  ] as const)('at %s, with %s, holding %s: no step throws or shows an error, and it ends equal to <Md> and to the fences without those cells', (_level, _parser, _kind, value, levelProps, parseFrontmatter) => {
    const props = { ...base, ...levelProps, parseFrontmatter };
    const content = streamedDocument(value);
    const { container, rerender } = render(<MdStream {...props} content="" />);
    const errors: Array<[number, string]> = [];
    for (let end = 1; end <= content.length; end++) {
      act(() => rerender(<MdStream {...props} content={content.slice(0, end)} />));
      const text = container.textContent ?? '';
      if (ERROR_TEXT.test(text) || JUNK_TEXT.test(text)) errors.push([end, JSON.stringify(content.slice(0, end).split('\n').pop())]);
    }
    expect(errors).toEqual([]);
    expect(container.textContent).toContain('After the fence.');
    sameDom(container, clientDom(<Md {...props} content={content} />));
    sameDom(container, clientDom(<Md {...props} content={streamedDocument()} />));
  });
});
