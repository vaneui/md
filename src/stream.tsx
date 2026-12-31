import Markdoc, { type Node, type RenderableTreeNode, type RenderableTreeNodes, type Tag } from "@markdoc/markdoc";
import React from "react";
import { finishMd, isPlainData, prepareMd, renderTree, type PreparedMd } from "./components/md";
import { withProviders } from "./components/md-client";
import { RendererThemeContext } from "./context";
import type { MdRenderContext } from "./renderContext";
import { fenceSpec } from "./fenceSpec";
import { specError } from "./specError";
import { splitBlocks, type SplitBlocksOptions } from "./splitBlocks";
import type { MdProps } from "./types";

/** The top-level blocks of streaming Markdown (see `splitBlocks`), split again only when `content` changes. */
export function useMdStream(content: string, { tagSyntax }: SplitBlocksOptions = {}): string[] {
  return React.useMemo(() => splitBlocks(content, { tagSyntax }), [content, tagSyntax]);
}

/** Nesting past which two values count as different, so data that refers to itself cannot loop. */
const MAX_COMPARE_DEPTH = 200;

/** Compares lists, maps and Markdoc tags by content, anything else by identity. */
function sameValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (depth > MAX_COMPARE_DEPTH) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => sameValue(item, b[index], depth + 1));
  }
  const isTag = Object.getPrototypeOf(a) === Markdoc.Tag.prototype;
  if (isTag ? Object.getPrototypeOf(b) !== Markdoc.Tag.prototype : !isPlainData(a) || !isPlainData(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(
    (key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key], depth + 1),
  );
}

/** The value from an earlier render while the new one has the same content, so memoized blocks see no change. */
function useSame<T>(value: T): T {
  const ref = React.useRef(value);
  if (!sameValue(ref.current, value)) ref.current = value;
  return ref.current;
}

interface BlockProps {
  node: RenderableTreeNode;
  mdContext: MdRenderContext;
  components: Record<string, unknown>;
}

/** One top-level block of the document. Renders again only when its part of the transformed tree changed. */
const Block = React.memo(
  function Block({ node, mdContext, components }: BlockProps) {
    // A block React cannot render (plain data, a class instance) renders as nothing, as among the children of an element.
    return renderTree(node, mdContext, components);
  },
  (previous, next) =>
    previous.mdContext === next.mdContext &&
    previous.components === next.components &&
    sameValue(previous.node, next.node),
);

/** The document of `<Md>`, with each top-level block behind its own memo. */
function renderBlocks(
  tree: RenderableTreeNodes,
  mdContext: MdRenderContext,
  components: Record<string, unknown>,
): React.ReactNode {
  const block = (node: RenderableTreeNode, index: number) => (
    <Block key={index} node={node} mdContext={mdContext} components={components} />
  );
  // A document node without a renderer transforms to the list of its blocks.
  if (Array.isArray(tree)) return <>{tree.map(block)}</>;
  if (Markdoc.Tag.isTag(tree) && Array.isArray(tree.children)) {
    // The renderer passes children that are not tags through, so the wrapper is the same as in `<Md>`.
    const blocks = tree.children.map(block) as unknown as RenderableTreeNode[];
    return renderTree(new Markdoc.Tag(tree.name, tree.attributes, blocks), mdContext, components);
  }
  return renderTree(tree, mdContext, components);
}

const FENCE_MARKER = /(`{3,}|~{3,})/;
const CLOSING_FENCE = /^(`{3,}|~{3,})[ \t]*$/;
const BLANK = /^[ \t]*$/;
/** Quote markers and indentation before a line of a fence in a quote or a list item. */
const CONTAINER_PREFIX = /^[ \t>]*/;
/** The YAML list markers at the start of a line (`- `, `- - `), or a dash that ends it. */
const LIST_MARKERS = /^(?:-(?:[ \t]+|$))+/;

/** The document's last fence when the source ends inside it, so its content is cut off anywhere. */
function openFence(ast: Node, source: string): Node | undefined {
  let last: Node | undefined;
  for (const node of ast.walk()) if (node.type === "fence") last = node;
  if (!last || last.lines.length < 2) return undefined;
  const start = last.lines[0];
  const end = last.lines[last.lines.length - 1];
  const lines = source.split(/\r\n?|\n/);
  for (let line = end; line < lines.length; line++) if (!BLANK.test(lines[line])) return undefined;
  if (end - 1 > start) {
    const opening = FENCE_MARKER.exec(lines[start] ?? "")?.[1];
    const closing = CLOSING_FENCE.exec((lines[end - 1] ?? "").replace(/^[ \t>]*/, ""))?.[1];
    if (opening && closing && closing[0] === opening[0] && closing.length >= opening.length) return undefined;
  }
  return last;
}

/** Whether the last line may still become a key: `- Text succ` is a string to YAML until its colon arrives. */
function writingKey(source: string): boolean {
  let lineStart = source.length;
  while (lineStart > 0 && source[lineStart - 1] !== "\n" && source[lineStart - 1] !== "\r") lineStart--;
  const words = source.slice(lineStart).replace(CONTAINER_PREFIX, "").replace(LIST_MARKERS, "").trim();
  return words !== "" && !words.includes(":");
}

/** The child indexes from the root to the last tag of a `vaneui` fence with this content, in document order. */
function fencePath(tree: RenderableTreeNodes, content: unknown): number[] | undefined {
  let found: number[] | undefined;
  const walk = (node: RenderableTreeNodes, path: number[]) => {
    if (Array.isArray(node)) {
      node.forEach((child, index) => walk(child, [...path, index]));
      return;
    }
    if (!Markdoc.Tag.isTag(node)) return;
    if (node.attributes.language === "vaneui" && node.attributes.content === content) found = path;
    if (Array.isArray(node.children)) node.children.forEach((child, index) => walk(child, [...path, index]));
  };
  walk(tree, []);
  return found;
}

/** A copy of `tree` with the node at `path` replaced, or removed when `replacement` is `undefined`. */
function replaceAt(tree: RenderableTreeNodes, path: number[], replacement: RenderableTreeNode | undefined): RenderableTreeNodes {
  if (path.length === 0) return replacement ?? null;
  const [index, ...rest] = path;
  const swap = (children: RenderableTreeNode[]) => {
    const copy = children.slice();
    if (rest.length > 0) copy[index] = replaceAt(children[index], rest, replacement) as RenderableTreeNode;
    else if (replacement === undefined) copy.splice(index, 1);
    else copy[index] = replacement;
    return copy;
  };
  if (Array.isArray(tree)) return swap(tree);
  const tag = tree as Tag;
  return new Markdoc.Tag(tag.name, tag.attributes, swap(tag.children as RenderableTreeNode[]));
}

function fenceRenders(content: string, mdContext: MdRenderContext): boolean {
  try {
    const spec = mdContext.parseFrontmatter && fenceSpec(content, mdContext.parseFrontmatter);
    // Text or nothing: the key of the first component is still being written.
    if (typeof spec !== "object" || spec === null) return false;
    return specError(spec, mdContext.registry, mdContext.sanitize) === undefined;
  } catch {
    // YAML cut off anywhere, or a list that holds itself.
    return false;
  }
}

/** The fence `MdStream` holds: where it starts in the source, and its last tag that rendered without an error. */
interface HeldFence {
  start: number;
  tag?: RenderableTreeNode;
}

/** Keeps the last content that rendered while the fence is open, so no error card flashes or unmounts it. */
function holdOpenFence(prepared: PreparedMd, mdContext: MdRenderContext, held: React.MutableRefObject<HeldFence | undefined>): RenderableTreeNodes {
  const open = mdContext.parseFrontmatter ? openFence(prepared.ast, prepared.source) : undefined;
  if (!open || open.attributes.language !== "vaneui") {
    held.current = undefined;
    return prepared.tree;
  }
  const start = open.lines[0];
  const end = open.lines[open.lines.length - 1];
  if (held.current?.start !== start) held.current = { start };
  const path = fencePath(prepared.tree, open.attributes.content);
  if (!path) return prepared.tree;
  let tag: RenderableTreeNodes = prepared.tree;
  for (const index of path) tag = Array.isArray(tag) ? tag[index] : (tag as Tag).children[index];
  const content = Markdoc.Tag.isTag(tag) ? tag.attributes.content : undefined;
  const keyInProgress = end - 1 > start && writingKey(prepared.source);
  if (!keyInProgress && typeof content === "string" && fenceRenders(content, mdContext)) {
    held.current.tag = tag as RenderableTreeNode;
    return prepared.tree;
  }
  return replaceAt(prepared.tree, path, held.current.tag);
}

/** `<Md>` for text that grows: the same output, but only the changed blocks render again. */
export const MdStream: React.FC<MdProps> = (props) => {
  const inheritedTheme = React.useContext(RendererThemeContext);
  const prepared = prepareMd(props, inheritedTheme, true);
  // Props such as `rendererTheme` and `config` are often new objects with the same content on every render.
  const mdContext = useSame(prepared.mdContext);
  const components = useSame(prepared.components);
  const held = React.useRef<HeldFence | undefined>(undefined);
  const tree = holdOpenFence(prepared, mdContext, held);
  return finishMd({ ...prepared, mdContext }, renderBlocks(tree, mdContext, components), withProviders);
};
