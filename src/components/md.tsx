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

/**
 * Plain data: a map whose prototype is `Object.prototype` or none, such as the value of a variable
 * that holds an object (`{% $markdoc %}`), or of a name every object inherits (`{% $__proto__ %}`).
 * React's own objects (elements, portals) carry a symbol and are left alone.
 */
export function isPlainData(child: unknown): boolean {
  if (typeof child !== "object" || child === null || Array.isArray(child)) return false;
  if (typeof (child as { $$typeof?: unknown }).$$typeof === "symbol") return false;
  const proto: unknown = Object.getPrototypeOf(child);
  return proto === Object.prototype || proto === null;
}

/**
 * Whether React cannot render `child` as a child, so it renders as nothing instead: an object that is
 * no list and none of React's own objects (an element, a portal, which carry a symbol `$$typeof`).
 * That is plain data (a map, the empty map a tag shape becomes), and a class instance a variable
 * holds: a date, a set, a map, a regular expression, an error, a URL, a promise, an app's own class.
 * React threw "Objects are not valid as a React child" on any of them, so the whole document rendered
 * nothing; it iterated a set or a map, whose members were rendered (or thrown on) one by one; and it
 * suspended on a promise, which a server render never finished. With `strict` (the children of an
 * HTML element, a fragment or a built-in renderer), a function and a symbol render as nothing too,
 * which React logged as an error; an app's own component still gets them, for a render prop.
 */
function isUnrenderable(child: unknown, strict: boolean): boolean {
  if (typeof child === "object" && child !== null) {
    return !Array.isArray(child) && typeof (child as { $$typeof?: unknown }).$$typeof !== "symbol";
  }
  return strict && (typeof child === "function" || typeof child === "symbol");
}

/**
 * How deep lists may nest among a tag's children, and how deep the renderer walks an attribute value.
 * Markdown cannot nest values deeper (`MAX_VALUE_DEPTH` in the tokenizer); data an app passes (the
 * `frontmatter` prop, `config.variables`, a `transform` hook) can. React renders a list nested in a list
 * as one more level of its tree, by recursion, so a variable holding a list a few thousand levels deep
 * overflowed the stack and the whole document rendered nothing. Lists deeper than this among the
 * children render as nothing; an attribute value deeper than this is passed on as it is, not walked.
 */
const MAX_RENDER_DEPTH = 100;

/**
 * `child`, or `null` where React cannot render it (`isUnrenderable`), in a list too (a copy, when
 * something changes). A list nested more than `MAX_RENDER_DEPTH` deep renders as nothing.
 */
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

// The React object the renderer renders with: adds `mdContext` to built-in renderers, keeping their component types stable,
// and drops children React cannot render (`renderable`). A built-in renderer's props lose the attribute values React cannot write
// (`writableProps`): Markdoc passes an attribute as it is written, whatever its type (`{% id={toString: 1} %}`, a
// frontmatter variable holding a map, a list, NaN or Infinity), and a `transform` hook can set any value. React threw
// on a map whose `toString` is not a function, so the whole document rendered nothing, and wrote other maps and lists
// as junk (`id="[object Object]"`). `mdContext` is added after, so a renderer that forwards it still shows in the DOM.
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

type ReactShape = ReturnType<typeof reactWith>;

/** A Markdoc tag as the renderer reads it. */
interface TagLike {
  name: unknown;
  attributes?: Record<string, unknown>;
  children?: unknown[];
}

/** The element type a tag's `name` names: an HTML element (lower case), a component from `components` (upper case), or the name as it is. */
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

/**
 * Markdoc's React renderer (`Markdoc.renderers.react`), with two differences. A React element in an
 * attribute value is made again, not copied. Markdoc's renderer walks an attribute value all the way
 * down, so that a tag in it (a tag's `transform` passing rendered content to its component) becomes
 * an element, and it copies every other object it meets key by key, React elements included. The copy
 * of an element a `transform` hook builds while `<Md>` renders took React's development-only `_owner`
 * (the fiber rendering `<Md>`, which leads back to itself), so a client render overflowed the stack and
 * the whole document rendered nothing; the copy of an element with several children lost React's
 * record of them, which made React warn for keys. Here an element in an attribute value is created
 * again with its type, key and ref, its props walked the same way (a tag in them becomes an element)
 * and its children passed one by one (those React cannot render dropped, as `renderable` drops them).
 * It is created with React's own `createElement`, not the document's, as Markdoc's copy was: only the
 * elements Markdoc creates for a built-in renderer get `mdContext`, so a built-in renderer element an
 * app puts in an attribute renders as it does on its own, with the package defaults, no highlighter
 * and no fence parser, at any depth. React's other objects (a component given as `tag`, a portal)
 * are kept as they are, where Markdoc copied them too. Everything else follows Markdoc: a list renders
 * as a fragment, a tag as an element of the type its name names, and any other child is passed
 * through to `react.createElement`, which drops what React cannot render. And the walk stops at
 * `MAX_RENDER_DEPTH`: lists nested deeper among the children render as nothing, and an attribute value
 * deeper is passed on as it is.
 */
function renderWith(tree: RenderableTreeNodes, react: ReactShape, components: Record<string, unknown>): unknown {
  // `depth` counts the objects and lists around a value, which stops the walk at `MAX_RENDER_DEPTH`.
  const deepRender = (value: unknown, depth: number): unknown => {
    if (value == null || typeof value !== "object" || depth >= MAX_RENDER_DEPTH) return value;
    if (Array.isArray(value)) return value.map((item) => deepRender(item, depth + 1));
    if (Markdoc.Tag.isTag(value)) return render(value, 0);
    if (typeof (value as { $$typeof?: unknown }).$$typeof === "symbol") {
      return isReactElement(value) ? rebuild(value, depth) : value;
    }
    // Assigned as Markdoc's renderer assigns them: an own `__proto__` key sets the copy's prototype, where React reads no prop.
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
    // React's own `createElement`, not the document's: the app made this element, so a built-in renderer
    // gets no `mdContext` here (the document's theme, highlighter and fence parser) and renders as on its own.
    const type = element.type;
    const strict = builtInRenderers.has(type) || typeof type === "string" || type === React.Fragment;
    return React.createElement(type as React.ElementType, config, ...(rendered.map((child) => renderable(child, strict)) as React.ReactNode[]));
  };

  // `depth` counts the lists around a child since the nearest tag: deeper than `MAX_RENDER_DEPTH` they render as nothing.
  const render = (node: unknown, depth: number): unknown => {
    if (Array.isArray(node)) {
      if (depth >= MAX_RENDER_DEPTH) return null;
      return react.createElement(React.Fragment, null, ...(node.map((child) => render(child, depth + 1)) as React.ReactNode[]));
    }
    if (node === null || typeof node !== "object" || !Markdoc.Tag.isTag(node)) return node;
    const { name, attributes: { class: className, ...attrs } = {}, children = [] } = node as TagLike;
    if (className) attrs.className = className;
    return react.createElement(
      tagType(name, components) as React.ElementType,
      Object.keys(attrs).length === 0 ? null : (deepRender(attrs, 0) as Record<string, unknown>),
      ...(children.map((child) => render(child, 0)) as React.ReactNode[]),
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
export function prepareMd(rawProps: MdProps, baseTheme: MdRendererTheme): PreparedMd {
  const resolvedPreset = rawProps.presets && rawProps.presets.length
    ? mergePresets(...rawProps.presets)
    : undefined;
  const {content, frontmatter, parseFrontmatter, components, rendererTheme, highlight, transform, sanitize, tagSyntax, config: userConfig} =
    resolvedPreset ? applyPresetProps(resolvedPreset, rawProps) : rawProps;

  // `include`/`partial` parse as self-closing only while they are the library's own tags.
  const tags = {...defaultTagsConfig, ...userConfig?.tags};
  const selfClosingTags = selfClosingTagNames(tags);
  const ast = parseMarkdown(content, {selfClosingTags, tagSyntax});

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

  // Variable data reaches the tree as it is given, and Markdoc's renderer takes any object whose
  // `$$mdtype` is "Tag" for a tag: a frontmatter value shaped like one wrote `<script>` into the
  // page. Such data is made inert before the hook, which walks the tree (and broke on a shape
  // without `children` or `attributes`), and again after it, for data the hook puts in.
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

/**
 * Renders a transformed tree, or one block of it, to React elements the way `<Md>` does. A tree
 * whose root React cannot render (a map, a class instance: what a `transform` hook that returns a
 * JSON copy of the tree, or `{}`, leaves once tag shapes are made inert) renders as nothing; React
 * threw "Objects are not valid as a React child" on it, so the whole document rendered nothing.
 */
export function renderTree(
  tree: RenderableTreeNodes,
  mdContext: MdRenderContext,
  components: Record<string, unknown>,
): React.ReactNode {
  return renderable(renderWith(tree, reactWith(mdContext), components), true) as React.ReactNode;
}

/**
 * Puts what goes around the rendered document: a frontmatter error above it,
 * the client entry's providers (`wrap`), and the presets' style sheets.
 */
export function finishMd(
  prepared: PreparedMd,
  rendered: React.ReactNode,
  wrap?: (body: React.ReactNode, mdContext: MdRenderContext) => React.ReactNode,
): React.ReactNode {
  const {mdContext, parseError, styles} = prepared;
  const body = parseError ? (
    <>
      <MdError mdContext={mdContext}>{`Frontmatter parse error: ${parseError}`}</MdError>
      {rendered}
    </>
  ) : rendered;

  const tree = wrap ? wrap(body, mdContext) : body;

  if (styles.length > 0) {
    return (
      <>
        <style>{styles.join("\n")}</style>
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
