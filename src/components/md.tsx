import Markdoc, { type Config, type Node, type RenderableTreeNodes } from "@markdoc/markdoc";
import React from "react";
import { MdProps, MdConfig } from "../types";
import { defaultNodesConfig, defaultComponents, defaultTagsConfig } from "../config/default-config";
import { parseMarkdown, preparePartials, selfClosingTagNames } from "../tags";
import { MdError } from "./errors/MdError";
import { mergePresets, applyPresetProps } from "../preset";
import { defaultRendererTheme, mergeRendererTheme, type MdRendererTheme } from "../rendererTheme";
import type { MdRenderContext } from "../renderContext";
import { writableProps } from "../attributeValue";
import { elementPropKeys, isReactElement, withoutTagShapes, type ElementLike } from "../tagShapes";

// Only the package's own renderers receive `mdContext`, so custom components never see an unknown prop.
const builtInRenderers = new Set<unknown>(Object.values(defaultComponents));

/** A map with no class, such as the value of `{% $markdoc %}`. */
export function isPlainData(child: unknown): boolean {
  if (typeof child !== "object" || child === null || Array.isArray(child)) return false;
  if (typeof (child as { $$typeof?: unknown }).$$typeof === "symbol") return false;
  const proto: unknown = Object.getPrototypeOf(child);
  return proto === Object.prototype || proto === null;
}

/** True for maps and class instances, which React throws on. `strict` adds functions and symbols. */
function isUnrenderable(child: unknown, strict: boolean): boolean {
  if (typeof child === "object" && child !== null) {
    return !Array.isArray(child) && typeof (child as { $$typeof?: unknown }).$$typeof !== "symbol";
  }
  return strict && (typeof child === "function" || typeof child === "symbol");
}

/** React renders nested lists by recursion, so app data a few thousand levels deep overflows the stack. */
const MAX_RENDER_DEPTH = 100;

/** `child`, or `null` where React cannot render it. Copies a list only when something in it changes. */
function renderable(child: unknown, strict: boolean, depth = 0): unknown {
  if (!Array.isArray(child)) return isUnrenderable(child, strict) ? null : child;
  if (depth >= MAX_RENDER_DEPTH) return null;
  let kept: unknown[] | undefined;
  child.forEach((item, index) => {
    const value = renderable(item, strict, depth + 1);
    if (value === item) return;
    kept ??= child.slice();
    kept[index] = value;
  });
  return kept ?? child;
}

// The React object Markdoc renders with: adds `mdContext` to built-in renderers and drops what React rejects.
const reactWith = (mdContext: MdRenderContext) => ({
  Fragment: React.Fragment,
  createElement: ((type: React.ElementType, props: Record<string, unknown> | null, ...children: unknown[]) => {
    const builtIn = builtInRenderers.has(type);
    const strict = builtIn || typeof type === "string" || type === React.Fragment;
    return React.createElement(
      type,
      builtIn ? { ...(props ? writableProps(props) : props), mdContext } : props,
      ...(children.map((child) => renderable(child, strict)) as React.ReactNode[]),
    );
  }) as typeof React.createElement,
});

/** A Markdoc tag as the renderer reads it. */
interface TagLike {
  name: unknown;
  attributes?: Record<string, unknown>;
  children?: unknown[];
}

/** An HTML element for a lower-case name, a component from `components` for an upper-case one. */
function tagType(name: unknown, components: Record<string, unknown>): unknown {
  if (typeof name !== "string") return name;
  return name[0] !== name[0].toUpperCase() ? name : components[name];
}

/** The ref of a React element: among its props in React 19, next to them (`element.ref`) in React 18. */
function refOf(element: ElementLike): unknown {
  if (Object.prototype.hasOwnProperty.call(element.props, "ref")) return element.props.ref;
  // React 19's `element.ref` is a getter that logs a deprecation; React 18's is a value.
  const descriptor = Object.getOwnPropertyDescriptor(element, "ref");
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

/** Blocks and line breaks: an image next to one still stands alone. */
const NOT_ON_THE_LINE: ReadonlySet<unknown> = new Set([
  "MdDocument", "MdHeading", "MdParagraph", "MdHr", "MdFence", "MdBlockquote", "MdList", "MdItem", "MdTable", "MdThead",
  "MdTbody", "MdTr", "MdTd", "MdTh", "MdError", "MdHardbreak", "MdSoftbreak",
]);

/** Elements around a part of a line, such as the link of a badge. */
const PART_OF_A_LINE: ReadonlySet<unknown> = new Set([
  "MdInline", "MdText", "MdStrong", "MdEm", "MdS", "MdLink", "a", "b", "em", "i", "s", "small", "span", "strong",
]);

/** How many words, images and other inline elements `node` puts on a line, a text counting once. */
function lineItems(node: unknown): number {
  if (Array.isArray(node)) return node.reduce<number>((count, child) => count + lineItems(child), 0);
  if (typeof node === "string") return node.trim() === "" ? 0 : 1;
  if (typeof node === "number") return 1;
  if (!Markdoc.Tag.isTag(node) || NOT_ON_THE_LINE.has(node.name)) return 0;
  return PART_OF_A_LINE.has(node.name) ? lineItems(node.children) : 1;
}

/** The settings of an image that has something next to it, which @vaneui/ui would put on a line of its own. */
const onTheLine = (mdContext: MdRenderContext): MdRenderContext => ({
  ...mdContext,
  theme: mergeRendererTheme({ mdImage: { inlineBlock: true } }, mdContext.theme),
});

/** Markdoc's React renderer, but it recreates a React element in an attribute, which Markdoc copies and breaks. */
function renderWith(tree: RenderableTreeNodes, mdContext: MdRenderContext, components: Record<string, unknown>): unknown {
  const react = reactWith(mdContext);
  // `depth` counts the objects and lists around a value, which stops the walk at `MAX_RENDER_DEPTH`.
  const deepRender = (value: unknown, depth: number): unknown => {
    if (value == null || typeof value !== "object" || depth >= MAX_RENDER_DEPTH) return value;
    if (Array.isArray(value)) return value.map((item) => deepRender(item, depth + 1));
    if (Markdoc.Tag.isTag(value)) return render(value, 0);
    if (typeof (value as { $$typeof?: unknown }).$$typeof === "symbol") {
      return isReactElement(value) ? rebuild(value, depth) : value;
    }
    // Plain assignment, as in Markdoc: an own `__proto__` key sets the prototype, where React reads no prop.
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) output[key] = deepRender(item, depth + 1);
    return output;
  };

  const rebuild = (element: ElementLike, depth: number): unknown => {
    const config: Record<string, unknown> = {};
    for (const key of elementPropKeys(element)) if (key !== "children") config[key] = deepRender(element.props[key], depth + 1);
    if (element.key !== null && element.key !== undefined) config.key = element.key;
    const ref = refOf(element);
    if (ref !== null && ref !== undefined) config.ref = ref;
    const { children } = element.props;
    const rendered = !Object.prototype.hasOwnProperty.call(element.props, "children")
      ? []
      : Array.isArray(children)
        ? children.map((child) => deepRender(child, depth + 1))
        : [deepRender(children, depth + 1)];
    // React's own `createElement`: the app made this element, so it gets no `mdContext`.
    const type = element.type;
    const strict = builtInRenderers.has(type) || typeof type === "string" || type === React.Fragment;
    return React.createElement(type as React.ElementType, config, ...(rendered.map((child) => renderable(child, strict)) as React.ReactNode[]));
  };

  // `depth` counts the lists around a child since the nearest tag: deeper than `MAX_RENDER_DEPTH` they render as nothing.
  const render = (node: unknown, depth: number, onLine = false): unknown => {
    if (Array.isArray(node)) {
      if (depth >= MAX_RENDER_DEPTH) return null;
      return react.createElement(React.Fragment, null, ...(node.map((child) => render(child, depth + 1, onLine)) as React.ReactNode[]));
    }
    if (node === null || typeof node !== "object" || !Markdoc.Tag.isTag(node)) return node;
    const { name, attributes: { class: className, ...attrs } = {}, children = [] } = node as TagLike;
    if (className) attrs.className = className;
    const type = tagType(name, components);
    const childrenOnLine = name !== "MdDocument" && ((onLine && !NOT_ON_THE_LINE.has(name)) || lineItems(children) > 1);
    return (onLine && type === defaultComponents.MdImage ? reactWith(onTheLine(mdContext)) : react).createElement(
      type as React.ElementType,
      Object.keys(attrs).length === 0 ? null : (deepRender(attrs, 0) as Record<string, unknown>),
      ...(children.map((child) => render(child, 0, childrenOnLine)) as React.ReactNode[]),
    );
  };

  return render(tree, 0);
}

// Helper function to merge configurations
function mergeConfig(defaultConfig: MdConfig, userConfig?: MdConfig): MdConfig {
  if (!userConfig) return defaultConfig;

  return {
    nodes: {...defaultConfig.nodes, ...userConfig.nodes},
    components: {...defaultConfig.components, ...userConfig.components},
    variables: {...defaultConfig.variables, ...userConfig.variables},
    tags: {...defaultConfig.tags, ...userConfig.tags},
    functions: {...defaultConfig.functions, ...userConfig.functions},
    partials: {...defaultConfig.partials, ...userConfig.partials},
  };
}

/** What `<Md>` works out from its props before React renders anything. */
export interface PreparedMd {
  /** The transformed document, after the `transform` hook. */
  tree: RenderableTreeNodes;
  /** What the built-in renderers read: theme, fence registry, parser, highlighter, sanitize policy. */
  mdContext: MdRenderContext;
  /** The renderer components by name: `config.components` over the defaults. */
  components: Record<string, unknown>;
  /** The message of a frontmatter parse error, shown above the document. */
  parseError?: string;
  /** Style sheets the presets contribute. */
  styles: readonly string[];
  /** The parsed document and the source it was parsed from (`MdStream` reads where its last fence ends). */
  ast: Node;
  source: string;
}

/** Parses and transforms `content` the way `<Md>` does: presets, frontmatter, config merge, the `transform` hook. */
export function prepareMd(rawProps: MdProps, baseTheme: MdRendererTheme, streaming = false): PreparedMd {
  const resolvedPreset = rawProps.presets && rawProps.presets.length
    ? mergePresets(...rawProps.presets)
    : undefined;
  const {content, frontmatter, parseFrontmatter, components, rendererTheme, highlight, transform, sanitize, tagSyntax, config: userConfig} =
    resolvedPreset ? applyPresetProps(resolvedPreset, rawProps) : rawProps;

  // `include`/`partial` parse as self-closing only while they are the library's own tags.
  const tags = {...defaultTagsConfig, ...userConfig?.tags};
  const selfClosingTags = selfClosingTagNames(tags);
  const ast = parseMarkdown(content, {selfClosingTags, tagSyntax, streaming});

  // Markdoc's public Node type does not declare the raw frontmatter attribute.
  const rawFrontmatter = (ast as { attributes?: { frontmatter?: string } }).attributes?.frontmatter;

  let resolvedFrontmatter = frontmatter;
  let parseError: string | undefined;
  if (!resolvedFrontmatter && rawFrontmatter && parseFrontmatter) {
    try {
      resolvedFrontmatter = parseFrontmatter(rawFrontmatter);
    } catch (e) {
      parseError = e instanceof Error ? e.message : String(e);
    }
  }

  // Merge user config with defaults
  const mergedConfig = mergeConfig(
    {
      nodes: defaultNodesConfig,
      components: defaultComponents,
      tags,
      variables: {markdoc: {frontmatter: resolvedFrontmatter, frontmatterRaw: rawFrontmatter}},
    },
    userConfig
  );

  // Create Markdoc config. `MdConfig` types node children as plain strings, Markdoc as node type names.
  const markdocConfig = {
    nodes: mergedConfig.nodes,
    tags: mergedConfig.tags,
    functions: mergedConfig.functions,
    variables: mergedConfig.variables,
    // String partials are parsed on first use, through a cache shared across renders.
    partials: preparePartials(mergedConfig.partials, selfClosingTags),
  } as Config;

  const mdContext: MdRenderContext = {
    theme: mergeRendererTheme(baseTheme, rendererTheme),
    registry: components ?? {},
    parseFrontmatter,
    highlight,
    sanitize,
  };

  // Before the hook, which walks the tree, and after it, for data the hook puts in.
  const transformed = withoutTagShapes(Markdoc.transform(ast, markdocConfig));
  return {
    tree: transform ? withoutTagShapes(transform(transformed)) : transformed,
    mdContext,
    components: mergedConfig.components ?? {},
    parseError,
    styles: resolvedPreset?.styles ?? [],
    ast,
    source: content,
  };
}

export function renderTree(
  tree: RenderableTreeNodes,
  mdContext: MdRenderContext,
  components: Record<string, unknown>,
): React.ReactNode {
  return renderable(renderWith(tree, mdContext, components), true) as React.ReactNode;
}

/** The stylesheet spaces the card from the document by it. */
const FRONTMATTER_ERROR_CLASS = "vaneui-md-frontmatter-error";

/** The start of a closing tag, which would end the style sheet wherever a preset wrote it. */
const STYLE_END = /<\/(?=style)/gi;

/** Adds the frontmatter error, the client entry's providers (`wrap`) and the presets' style sheets. */
export function finishMd(
  prepared: PreparedMd,
  rendered: React.ReactNode,
  wrap?: (body: React.ReactNode, mdContext: MdRenderContext) => React.ReactNode,
): React.ReactNode {
  const {mdContext, parseError, styles} = prepared;
  const body = parseError ? (
    <>
      <MdError mdContext={mdContext} className={FRONTMATTER_ERROR_CLASS}>{`Frontmatter parse error: ${parseError}`}</MdError>
      {rendered}
    </>
  ) : rendered;

  const tree = wrap ? wrap(body, mdContext) : body;

  if (styles.length > 0) {
    return (
      <>
        <style dangerouslySetInnerHTML={{ __html: styles.join("\n").replace(STYLE_END, "<\\/") }} />
        {tree}
      </>
    );
  }
  return tree;
}

/** Renders `<Md>` over `baseTheme`; `wrap` lets the client entry put its providers around the body. */
export function renderMd(
  rawProps: MdProps,
  baseTheme: MdRendererTheme,
  wrap?: (body: React.ReactNode, mdContext: MdRenderContext) => React.ReactNode,
): React.ReactNode {
  const prepared = prepareMd(rawProps, baseTheme);
  return finishMd(prepared, renderTree(prepared.tree, prepared.mdContext, prepared.components), wrap);
}

/** Renders Markdown into VaneUI components. Uses no React context, so it works in Server Components. */
export const Md: React.FC<MdProps> = (props) => renderMd(props, defaultRendererTheme);
