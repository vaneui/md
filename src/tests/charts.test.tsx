import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../components/md';
import { MdStream } from '../stream';
import { defaultRegistry } from '../registry';
import { chartFenceProps, chartsRegistry } from '../charts';
import { strictSanitizePolicy } from '../sanitize';
import { parseYamlFrontmatter } from '../yaml';

const FENCE = '```';
const fence = (yaml: string) => `${FENCE}vaneui\n${yaml.trim()}\n${FENCE}`;
const components = { ...defaultRegistry, ...chartsRegistry };

function renderFence(yaml: string, props: Partial<React.ComponentProps<typeof Md>> = {}) {
  return render(<Md content={fence(yaml)} parseFrontmatter={parseYamlFrontmatter} components={components} {...props} />);
}

/** The cells of a chart's hidden data table, row by row */
function tableRows(container: HTMLElement) {
  return [...container.querySelectorAll('table tbody tr')].map((tr) =>
    [...tr.querySelectorAll('th, td')].map((cell) => cell.textContent?.trim()),
  );
}

const REVENUE = `
  data:
    - { month: Jan, web: 120, mobile: 80 }
    - { month: Feb, web: 140, mobile: 95 }
    - { month: Mar, web: 165, mobile: 110 }`;

describe('charts in vaneui fences', () => {
  // Fail on any React warning (invalid nesting, unknown props reaching the DOM, key warnings)
  let errors: jest.SpyInstance;
  beforeEach(() => { errors = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => {
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  test('every chart of @vaneui/charts is in the registry', () => {
    expect(Object.keys(chartsRegistry).sort()).toEqual([
      'AreaChart', 'BarChart', 'BarList', 'ComboChart', 'DonutChart', 'FunnelChart', 'Gauge', 'Heatmap', 'LineChart',
      'ScatterChart', 'Sparkline', 'StatusTracker',
    ]);
  });

  test.each([
    ['LineChart', `LineChart sm:\n  x: month${REVENUE}`, '.vane-chart-line'],
    ['AreaChart', `AreaChart stacked:\n  x: month${REVENUE}`, '.vane-chart-area'],
    ['BarChart', `BarChart stacked pill:\n  x: month${REVENUE}`, '.vane-chart-bar'],
    ['ComboChart', `ComboChart:\n  x: month\n  bars: [web]\n  lines: [mobile]${REVENUE}`, '.vane-chart-bar'],
  ])('%s renders its marks and data table from YAML rows', (_name, yaml, mark) => {
    const { container } = renderFence(yaml);
    expect(container.querySelector('.vane-chart')).toBeInTheDocument();
    expect(container.querySelector(mark)).toBeInTheDocument();
    expect(tableRows(container)).toEqual([['Jan', '120', '80'], ['Feb', '140', '95'], ['Mar', '165', '110']]);
  });

  test('the boolean props of a chart come from the shorthand key', () => {
    const { container } = renderFence(`BarChart lg success pill:\n  x: month\n  series: [web]${REVENUE}`);
    const chart = container.querySelector('.vane-chart') as HTMLElement;
    expect(chart).toHaveAttribute('data-size', 'lg');
    expect(container.querySelectorAll('.vane-chart-bar')).toHaveLength(3);
  });

  test('ScatterChart, Heatmap, DonutChart, FunnelChart, BarList, StatusTracker, Sparkline and Gauge render', () => {
    const { container } = renderFence(`
Col:
  - ScatterChart:
      x: income
      y: rent
      label: city
      data:
        - { city: Lisbon, income: 21, rent: 1100 }
        - { city: Porto, income: 18, rent: 850 }
  - Heatmap:
      y: day
      data:
        - { day: Mon, morning: 3, evening: 8 }
        - { day: Tue, morning: 5, evening: 2 }
  - DonutChart:
      aria-label: Plans
      data:
        - { label: Pro, value: 54 }
        - { label: Team, value: 28 }
      children:
        - Text fontSemibold: "82"
  - FunnelChart:
      data:
        - { label: Visited, value: 12400 }
        - { label: Paid, value: 420 }
  - BarList:
      data:
        - { label: /docs, value: 940 }
        - { label: /blocks, value: 610 }
  - StatusTracker:
      aria-label: Uptime
      data:
        - { label: Mon, status: success }
        - { label: Tue, status: danger, note: "Outage, 14 minutes" }
  - Sparkline:
      aria-label: Trend
      data: [3, 5, 4, 8]
  - Gauge:
      aria-label: Storage
      value: 72
`);
    expect(container.querySelector('.vane-chart-scatter, .vane-chart-point')).toBeInTheDocument();
    expect(container.querySelector('.vane-chart-heatmap, .vane-chart-cell')).toBeInTheDocument();
    expect(container.querySelector('.vane-chart-donut, .vane-chart-slice')).toBeInTheDocument();
    expect(container.querySelector('.vane-chart-spark')).toBeInTheDocument();
    expect(container.querySelector('.vane-chart-gauge')).toBeInTheDocument();
    expect(container).toHaveTextContent('Outage, 14 minutes');
    expect(container).toHaveTextContent('/blocks');
    expect(container).toHaveTextContent('82');
    expect(container.querySelector('.vane-mderror, [data-appearance="danger"]')).toBeNull();
  });

  test('a chart and VaneUI components share a fence', () => {
    const { container } = renderFence(`
Card:
  - Title: Revenue
  - LineChart:
      x: month${REVENUE.replace(/\n {2}/g, '\n      ')}
`);
    const card = container.querySelector('.vane-card') as HTMLElement;
    expect(card).toHaveTextContent('Revenue');
    expect(card.querySelector('.vane-chart-line')).toBeInTheDocument();
  });

  test.each([
    ['no data', 'LineChart:\n  x: month', '`LineChart` needs `data`'],
    ['no x', `BarChart:${REVENUE}`, '`BarChart` needs `data`'],
    ['data that is not a list', 'AreaChart:\n  x: month\n  data: oops', '`AreaChart` needs `data`'],
    ['scatter without y', 'ScatterChart:\n  x: a\n  data: [{ a: 1 }]', '`ScatterChart` needs'],
    ['heatmap without y', 'Heatmap:\n  data: [{ a: 1 }]', '`Heatmap` needs'],
    ['donut without data', 'DonutChart:', '`DonutChart` needs'],
    ['sparkline with a map', 'Sparkline:\n  data: { a: 1 }', '`Sparkline` needs'],
    ['gauge without a value', 'Gauge:\n  value: lots', '`Gauge` needs'],
    ['tracker without data', 'StatusTracker:', '`StatusTracker` needs'],
  ])('%s renders an error card in place of the chart, and the document goes on', (_case, yaml, message) => {
    const { container } = render(
      <Md content={`Before.\n\n${fence(yaml)}\n\nAfter.`} parseFrontmatter={parseYamlFrontmatter} components={components} />,
    );
    expect(container).toHaveTextContent(message);
    expect(container.querySelector('.vane-chart')).toBeNull();
    expect(container).toHaveTextContent('Before.');
    expect(container).toHaveTextContent('After.');
  });

  test('rows that are not maps are left out', () => {
    const { container } = renderFence(`
LineChart:
  x: month
  data:
    - { month: Jan, web: 1 }
    - oops
    - 42
    - null
    - [1, 2]
    - { month: Feb, web: 2 }
`);
    expect(tableRows(container)).toEqual([['Jan', '1'], ['Feb', '2']]);
  });

  test('donut, funnel and bar list items without a label or a number are left out', () => {
    const { container } = renderFence(`
BarList:
  data:
    - { label: /docs, value: 940 }
    - { label: /blog }
    - { value: 3 }
    - { label: /blocks, value: "610" }
    - { label: /bad, value: many }
`);
    expect(container).toHaveTextContent('/docs');
    expect(container).toHaveTextContent('/blocks');
    expect(container).not.toHaveTextContent('/blog');
    expect(container).not.toHaveTextContent('/bad');
  });

  test('format options Intl.NumberFormat accepts are used, others are dropped', () => {
    const good = renderFence(`BarChart:\n  x: month\n  series: [web]\n  format: { style: currency, currency: EUR }${REVENUE}`);
    expect(good.container).toHaveTextContent('€120.00');
    good.unmount();
    // Currency style without a currency throws in Intl.NumberFormat
    const bad = renderFence(`BarChart:\n  x: month\n  series: [web]\n  format: { style: currency }${REVENUE}`);
    expect(bad.container.querySelector('.vane-chart-bar')).toBeInTheDocument();
    expect(tableRows(bad.container)[0]).toEqual(['Jan', '120']);
  });

  test('a locale or time zone that Intl rejects is dropped', () => {
    const { container } = renderFence(`
LineChart:
  x: day
  timeAxis: true
  locale: not a locale!
  timeZone: Mars/Olympus
  data:
    - { day: "2026-03-02", visits: 412 }
    - { day: "2026-03-03", visits: 455 }
`);
    expect(container.querySelector('.vane-chart-line')).toBeInTheDocument();
  });

  test('series, reference lines and ranges of the wrong shape are dropped or filtered', () => {
    const { container } = renderFence(`
LineChart:
  x: month
  series: web
  referenceLines:
    - { y: 150, label: Target }
    - { y: high }
    - oops
  referenceRanges:
    - { y: [100, 130], label: Normal }
    - { y: [1] }
    - { x: [Jan, Feb] }${REVENUE}`);
    // A bare string is not a list, so every number key is a series again
    expect(tableRows(container)[0]).toEqual(['Jan', '120', '80']);
    expect(container).toHaveTextContent('Target');
    expect(container.querySelectorAll('.vane-chart-range')).toHaveLength(2);
  });

  test('colours that could load a resource or leave the declaration are dropped', () => {
    const { container } = renderFence(`
DonutChart:
  data:
    - { label: A, value: 1, color: "url(https://example.com/x.svg#a)" }
    - { label: B, value: 1, color: "red; background: blue" }
    - { label: C, value: 1, color: "oklch(60% 0.2 250)" }
    - { label: D, value: 1, color: success }
    - { label: E, value: 1, color: 3 }
`);
    const html = container.innerHTML;
    expect(html).not.toContain('url(');
    expect(html).not.toContain('background: blue');
    expect(html).toContain('oklch(60% 0.2 250)');
  });

  test('the strict sanitize policy drops chart data unless chartFenceProps are allowed', () => {
    const yaml = `BarChart:\n  x: month${REVENUE}`;
    const strict = renderFence(yaml, { sanitize: strictSanitizePolicy });
    expect(strict.container).toHaveTextContent('`BarChart` needs `data`');
    strict.unmount();
    const allowed = renderFence(yaml, { sanitize: { ...strictSanitizePolicy, allowedProps: [...chartFenceProps] } });
    expect(allowed.container.querySelectorAll('.vane-chart-bar')).toHaveLength(6);
  });

  test('MdStream renders the same chart as Md', () => {
    const content = fence(`BarChart:\n  x: month${REVENUE}`);
    const a = render(<Md content={content} parseFrontmatter={parseYamlFrontmatter} components={components} />);
    const b = render(<MdStream content={content} parseFrontmatter={parseYamlFrontmatter} components={components} />);
    expect(tableRows(b.container)).toEqual(tableRows(a.container));
  });

  test('without the charts registry a chart name renders nothing, as any unknown name', () => {
    const { container } = render(
      <Md content={fence(`BarChart:\n  x: month${REVENUE}`)} parseFrontmatter={parseYamlFrontmatter} components={defaultRegistry} />,
    );
    expect(container.querySelector('.vane-chart')).toBeNull();
  });
  it('renders the README example: a BarChart with currency format inside a Card', () => {
    const { container } = renderFence(`
Card:
  - Title: Monthly revenue
  - BarChart success pill:
      x: month
      format: { style: currency, currency: USD, notation: compact }
      data:
        - { month: Jan, revenue: 18200 }
        - { month: Feb, revenue: 21400 }
        - { month: Mar, revenue: 24900 }`);
    const card = container.querySelector('.vane-card');
    expect(card).not.toBeNull();
    expect(card!.querySelector('.vane-chart')).not.toBeNull();
    expect(container.querySelectorAll('.vane-chart-bar').length).toBe(3);
    expect(tableRows(container)[0]).toEqual(['Jan', '$18K']);
  });
});
