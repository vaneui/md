import React from "react";
import type { Node } from "@markdoc/markdoc";

// Component type for Markdoc nodes
export type MdComponent = React.FC<any>;

// Configuration for each node type
export interface MdNodeConfig {
  render?: string;
  attributes?: Record<string, { type: any; default?: any; required?: boolean }>;
  children?: string[];
  transform?: (node: any, config: any) => any;
}

// Complete configuration for all nodes
export interface MdNodesConfig {
  document?: MdNodeConfig;
  heading?: MdNodeConfig;
  paragraph?: MdNodeConfig;
  hr?: MdNodeConfig;
  image?: MdNodeConfig;
  fence?: MdNodeConfig;
  blockquote?: MdNodeConfig;
  list?: MdNodeConfig;
  item?: MdNodeConfig;
  table?: MdNodeConfig;
  thead?: MdNodeConfig;
  tbody?: MdNodeConfig;
  tr?: MdNodeConfig;
  td?: MdNodeConfig;
  th?: MdNodeConfig;
  inline?: MdNodeConfig;
  strong?: MdNodeConfig;
  em?: MdNodeConfig;
  s?: MdNodeConfig;
  link?: MdNodeConfig;
  code?: MdNodeConfig;
  text?: MdNodeConfig;
  hardbreak?: MdNodeConfig;
  softbreak?: MdNodeConfig;
  error?: MdNodeConfig;
}

// Component map for custom rendering
export interface MdComponents {
  MdDocument?: MdComponent;
  MdHeading?: MdComponent;
  MdParagraph?: MdComponent;
  MdHr?: MdComponent;
  MdImage?: MdComponent;
  MdFence?: MdComponent;
  MdBlockquote?: MdComponent;
  MdList?: MdComponent;
  MdItem?: MdComponent;
  MdTable?: MdComponent;
  MdThead?: MdComponent;
  MdTbody?: MdComponent;
  MdTr?: MdComponent;
  MdTd?: MdComponent;
  MdTh?: MdComponent;
  MdInline?: MdComponent;
  MdStrong?: MdComponent;
  MdEm?: MdComponent;
  MdS?: MdComponent;
  MdLink?: MdComponent;
  MdCode?: MdComponent;
  MdText?: MdComponent;
  MdHardbreak?: MdComponent;
  MdSoftbreak?: MdComponent;
  MdError?: MdComponent;
  MdErrorInline?: MdComponent;
  [key: string]: MdComponent | undefined;
}

/** Markdown source, a parsed `Markdoc.parse` document, or a list of parsed documents. */
export type MdPartial = string | Node | Node[];

// Complete configuration object
export interface MdConfig {
  nodes?: MdNodesConfig;
  components?: MdComponents;
  variables?: Record<string, any>;
  tags?: Record<string, any>;
  functions?: Record<string, any>;
  /** Partials by name, for `{% partial file="name" /%}`. `<Md>` never reads files. */
  partials?: Record<string, MdPartial>;
}

// Props for the main Md component
export interface MdProps {
  content: string;
  /** Parsed frontmatter, read in Markdown as `$markdoc.frontmatter`. Wins over `parseFrontmatter`. */
  frontmatter?: Record<string, unknown>;
  /** Parses the frontmatter and `vaneui` fences: `parseYamlFrontmatter` from `@vaneui/md/yaml`, or your own. */
  parseFrontmatter?: (raw: string) => Record<string, unknown>;
  /** Components a `vaneui` fence may use, such as `defaultRegistry` from `@vaneui/md/registry`. */
  components?: Record<string, React.ComponentType<any>>;
  /** Visual defaults per renderer: `{ mdCode: { primary: true } }`. Merged over `defaultRendererTheme`. */
  rendererTheme?: import("../rendererTheme").MdRendererTheme;
  /** Highlights code blocks, synchronously: `shikiHighlighter` or `prismHighlighter`, or your own function. */
  highlight?: import("../renderContext").HighlightFn;
  /** Changes Markdoc's tree before it is rendered. Runs after the presets' transforms. */
  transform?: import("../transform").MdTransform;
  /** Tightens the always-on rules for `vaneui` fences. Use `strictSanitizePolicy` for untrusted content. */
  sanitize?: import("../sanitize").SanitizePolicy;
  /** Bundles of configuration; explicit props win over them. See `createMd().use(...)`. */
  presets?: import("../preset").MdPreset[];
  /** `false` leaves `{% ... %}` in the text as written, for prose about template code. Default: `true`. */
  tagSyntax?: boolean;
  config?: MdConfig;
}