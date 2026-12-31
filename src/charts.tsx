import React from "react";
import {
  AreaChart,
  BarChart,
  BarList,
  ComboChart,
  DonutChart,
  FunnelChart,
  Gauge,
  Heatmap,
  LineChart,
  ScatterChart,
  SegmentedBar,
  Sparkline,
  StatusTracker,
} from "@vaneui/charts";
import { MdError } from "./components/errors/MdError";
import { attributeValue } from "./attributeValue";
import { FENCE_CHECK, type FenceCheck } from "./fenceCheck";
import type { ComponentRegistry } from "./spec";

// A chart throws on data of the wrong shape, which would stop the document, so each entry checks its props first.

type Props = Record<string, unknown>;
type Prepared = { props: Props } | { error: string };
type Chart = React.ComponentType<any>;

const MAX_DEPTH = 8;

/** A plain object, as a YAML map parses. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** A finite number, or a string that reads as one; otherwise `undefined`. */
function toNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/** A data key: a non-empty string, or a number written as one. */
function toKey(value: unknown): string | undefined {
  if (typeof value === "string") return value === "" ? undefined : value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

/** Text for a label: a string, or a number or boolean as text. */
function toText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
}

/** A palette slot or CSS colour text without `url(`, so a fence cannot load a resource. */
function safeColor(value: unknown): string | number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.length > 200) return undefined;
  if (!/^[-#a-z0-9(),.%\s/+]*$/i.test(value) || /url\s*\(/i.test(value)) return undefined;
  return value;
}

/** A deep copy of YAML data: maps, lists, strings, numbers, booleans and `null`; a `color` is checked. */
function copyData(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (Array.isArray(value)) return value.map((item) => copyData(item, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === "__proto__") continue;
      if (key === "color") {
        const color = safeColor(item);
        if (color !== undefined) out.color = color;
        continue;
      }
      const copied = copyData(item, depth + 1);
      if (copied !== undefined) out[key] = copied;
    }
    return out;
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  return undefined;
}

/** Copies the rows without a prototype, so a column named `constructor` reads only the row's own cell. */
function rowsOf(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter(isPlainObject)
    .map((row) => Object.assign(Object.create(null) as Record<string, unknown>, copyData(row) as Record<string, unknown>));
}

/** Leaves out label cells that are maps or lists: a chart writes them with `String(cell)`, which can throw. */
function withLabelCells(rows: Record<string, unknown>[], columns: readonly (string | undefined)[]): Record<string, unknown>[] {
  for (const row of rows) {
    for (const column of columns) {
      if (column === undefined || !Object.prototype.hasOwnProperty.call(row, column)) continue;
      const cell = row[column];
      if (Array.isArray(cell) || isPlainObject(cell)) delete row[column];
    }
  }
  return rows;
}

/** `{ label, value }` items (donut parts, funnel steps, bar list rows) with a number for a value. */
function itemsOf(value: unknown): Record<string, unknown>[] | undefined {
  const rows = rowsOf(value);
  if (!rows) return undefined;
  return rows.flatMap((row) => {
    const label = toText(row.label);
    const n = toNumber(row.value);
    return label === undefined || n === undefined ? [] : [{ ...row, label, value: n }];
  });
}

/** A list of data keys or `{ key, ... }` maps (series, bars, lines, columns); `undefined` when none is usable. */
function keysOf(value: unknown): (string | Record<string, unknown>)[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const keys = value.flatMap((item): (string | Record<string, unknown>)[] => {
    const key = toKey(item);
    if (key !== undefined) return [key];
    if (!isPlainObject(item)) return [];
    const objectKey = toKey(item.key);
    if (objectKey === undefined) return [];
    const copied = copyData(item) as Record<string, unknown>;
    if (copied.label !== undefined && toText(copied.label) === undefined) delete copied.label;
    return [{ ...copied, key: objectKey }];
  });
  return keys.length > 0 ? keys : undefined;
}

/** One data key, or a `{ key, label }` map that names it. */
const keyOf = (value: unknown): string | Record<string, unknown> | undefined => keysOf([value])?.[0];

/** Number format options `Intl.NumberFormat` accepts, or `undefined`. */
function formatOf(value: unknown, locale: string | undefined): Record<string, unknown> | undefined {
  if (!isPlainObject(value)) return undefined;
  const options = copyData(value) as Record<string, unknown>;
  try {
    new Intl.NumberFormat(locale ?? "en-US", options as Intl.NumberFormatOptions);
    return options;
  } catch {
    return undefined;
  }
}

function localeOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    new Intl.NumberFormat(value);
    return value;
  } catch {
    return undefined;
  }
}

function timeZoneOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

/** Two values for a band: two numbers (`y`) or two x values. */
function pairOf(value: unknown, numbers: boolean): [unknown, unknown] | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  if (numbers) {
    const a = toNumber(value[0]);
    const b = toNumber(value[1]);
    return a === undefined || b === undefined ? undefined : [a, b];
  }
  const ok = value.every((v) => typeof v === "string" || (typeof v === "number" && Number.isFinite(v)));
  return ok ? [value[0], value[1]] : undefined;
}

function referenceLinesOf(value: unknown): Record<string, unknown>[] | undefined {
  const rows = rowsOf(value);
  if (!rows) return undefined;
  return rows.flatMap((row) => {
    const y = toNumber(row.y);
    if (y === undefined) return [];
    const label = toText(row.label);
    return [label === undefined ? { y } : { y, label }];
  });
}

function referenceRangesOf(value: unknown): Record<string, unknown>[] | undefined {
  const rows = rowsOf(value);
  if (!rows) return undefined;
  return rows.flatMap((row) => {
    const range: Record<string, unknown> = {};
    const y = pairOf(row.y, true);
    const x = pairOf(row.x, false);
    if (y) range.y = y;
    if (x) range.x = x;
    if (!y && !x) return [];
    const label = toText(row.label);
    if (label !== undefined) range.label = label;
    if (row.color !== undefined) range.color = row.color;
    return [range];
  });
}

function stringsOf(value: unknown): Record<string, string> | undefined {
  if (!isPlainObject(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    if (key !== "__proto__" && typeof text === "string") out[key] = text;
  }
  return out;
}

/** The props every chart shares. One of the wrong shape is left out, so the chart's default applies. */
function sharedProps(props: Props): Props {
  const out: Props = { ...props };
  const locale = localeOf(props.locale);
  out.locale = locale;
  out.format = formatOf(props.format, locale);
  // A ScatterChart's formats for its x axis and its sizes.
  out.xFormat = formatOf(props.xFormat, locale);
  out.sizeFormat = formatOf(props.sizeFormat, locale);
  // The chart's name must be text: React throws on a map as the caption.
  out["aria-label"] = attributeValue(props["aria-label"]);
  out.timeZone = timeZoneOf(props.timeZone);
  for (const name of ["min", "max", "height", "highlight"]) out[name] = toNumber(props[name]);
  out.strings = stringsOf(props.strings);
  out.referenceLines = referenceLinesOf(props.referenceLines);
  out.referenceRanges = referenceRangesOf(props.referenceRanges);
  // Functions cannot come from YAML, but a registry entry can be rendered by other code too.
  delete out.onValueClick;
  delete out.renderTooltip;
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

const needs = (chart: string, what: string) => `\`${chart}\` needs ${what}.`;
const ROWS = "`data`, a list of rows";

function cartesian(chart: string, lists: string[]) {
  return (props: Props): Prepared => {
    const data = rowsOf(props.data);
    const x = toKey(props.x);
    if (!data || x === undefined) return { error: needs(chart, `${ROWS}, and \`x\`, the key of the labels on the x axis`) };
    const out = sharedProps(props);
    out.data = withLabelCells(data, [x]);
    out.x = x;
    for (const name of lists) {
      const keys = keysOf(props[name]);
      if (keys) out[name] = keys;
      else delete out[name];
    }
    return { props: out };
  };
}

function scatter(props: Props): Prepared {
  const data = rowsOf(props.data);
  const x = keyOf(props.x);
  const y = keyOf(props.y);
  if (!data || x === undefined || y === undefined) {
    return { error: needs("ScatterChart", `${ROWS}, and \`x\` and \`y\`, the keys of the two numbers`) };
  }
  const out = sharedProps(props);
  const group = toKey(props.group);
  const label = toKey(props.label);
  const named = { data: withLabelCells(data, [label, group]), x, y, size: keyOf(props.size), group, label };
  for (const [name, value] of Object.entries(named)) {
    if (value === undefined) delete out[name];
    else out[name] = value;
  }
  return { props: out };
}

function heatmap(props: Props): Prepared {
  const data = rowsOf(props.data);
  const y = toKey(props.y);
  if (!data || y === undefined) return { error: needs("Heatmap", `${ROWS}, and \`y\`, the key of the row labels`) };
  const out = sharedProps(props);
  Object.assign(out, { data: withLabelCells(data, [y]), y });
  const columns = keysOf(props.columns);
  if (columns) out.columns = columns;
  else delete out.columns;
  return { props: out };
}

function items(chart: string) {
  return (props: Props): Prepared => {
    const data = itemsOf(props.data);
    if (!data) return { error: needs(chart, "`data`, a list of `label` and `value` pairs") };
    const out = sharedProps(props);
    out.data = data;
    return { props: out };
  };
}

const STATUSES = new Set(["success", "warning", "danger", "neutral"]);

function statusTracker(props: Props): Prepared {
  const rows = rowsOf(props.data);
  if (!rows) return { error: needs("StatusTracker", "`data`, a list of days with a `status`") };
  const data = rows.map((row, i) => {
    const item: Record<string, unknown> = {
      label: toText(row.label) ?? String(i + 1),
      status: typeof row.status === "string" && STATUSES.has(row.status) ? row.status : "neutral",
    };
    const note = toText(row.note);
    if (note !== undefined) item.note = note;
    return item;
  });
  const out = sharedProps(props);
  out.data = data;
  return { props: out };
}

function sparkline(props: Props): Prepared {
  if (!Array.isArray(props.data)) return { error: needs("Sparkline", "`data`, a list of numbers") };
  const data = props.data.flatMap((v) => {
    const n = toNumber(v);
    return n === undefined ? [] : [n];
  });
  const out = sharedProps(props);
  out.data = data;
  return { props: out };
}

function gauge(props: Props): Prepared {
  const value = toNumber(props.value);
  if (value === undefined) return { error: needs("Gauge", "`value`, a number") };
  const out = sharedProps(props);
  out.value = value;
  return { props: out };
}

/** A registry entry: checks the fence's props, then renders the chart, or an error card in its place. */
function fenceChart(name: string, Component: Chart, prepare: (props: Props) => Prepared): React.FC<Props> {
  const FenceChart: React.FC<Props> = (props) => {
    const prepared = prepare(props);
    if ("error" in prepared) return <MdError>{prepared.error}</MdError>;
    return <Component {...prepared.props} />;
  };
  FenceChart.displayName = `Fence${name}`;
  // The same check, for `MdStream`: a chart fence that is still streaming has no data yet.
  const check: FenceCheck = (props) => {
    const prepared = prepare(props);
    return "error" in prepared ? prepared.error : undefined;
  };
  Object.defineProperty(FenceChart, FENCE_CHECK, { value: check });
  return FenceChart;
}

/** The charts of `@vaneui/charts`. Spread it next to `defaultRegistry` in the `components` of `<Md>`. */
export const chartsRegistry: ComponentRegistry = {
  LineChart: fenceChart("LineChart", LineChart, cartesian("LineChart", ["series"])),
  AreaChart: fenceChart("AreaChart", AreaChart, cartesian("AreaChart", ["series"])),
  BarChart: fenceChart("BarChart", BarChart, cartesian("BarChart", ["series"])),
  ComboChart: fenceChart("ComboChart", ComboChart, cartesian("ComboChart", ["bars", "lines"])),
  ScatterChart: fenceChart("ScatterChart", ScatterChart, scatter),
  Heatmap: fenceChart("Heatmap", Heatmap, heatmap),
  DonutChart: fenceChart("DonutChart", DonutChart, items("DonutChart")),
  FunnelChart: fenceChart("FunnelChart", FunnelChart, items("FunnelChart")),
  BarList: fenceChart("BarList", BarList, items("BarList")),
  SegmentedBar: fenceChart("SegmentedBar", SegmentedBar, items("SegmentedBar")),
  StatusTracker: fenceChart("StatusTracker", StatusTracker, statusTracker),
  Sparkline: fenceChart("Sparkline", Sparkline, sparkline),
  Gauge: fenceChart("Gauge", Gauge, gauge),
};

/** The charts' own props. Add them to `allowedProps` to keep charts under `strictSanitizePolicy`. */
export const chartFenceProps: readonly string[] = [
  "data", "x", "y", "size", "group", "label", "series", "bars", "lines", "columns", "value",
  "format", "xFormat", "sizeFormat", "locale", "timeZone", "min", "max", "height", "highlight", "referenceLines",
  "referenceRanges", "strings",
  "curveSmooth", "curveLinear", "curveStep", "stacked", "horizontal", "area", "dots", "noGradient", "monochrome", "animate",
  "noGrid", "noXAxis", "noYAxis", "logScale", "timeAxis", "noLabels", "noTooltip",
  "legend", "noLegend", "legendToggle", "inlineLegend",
];
