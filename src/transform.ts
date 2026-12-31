// Only the default export is read at run time: Node cannot import names from Markdoc's CommonJS build.
import Markdoc, { type RenderableTreeNode, type Tag } from "@markdoc/markdoc";
import { attributeText } from "./attributeValue";
import { eachNode } from "./eachNode";

/** Changes Markdoc's tree before it is rendered, for heading anchors, links or a table of contents. */
export type MdTransform = (tree: RenderableTreeNode) => RenderableTreeNode;

type TagTest = string | ((tag: Tag) => boolean);

/** Depth-first walk over the renderable tree, invoking `visitor` on matches. */
export function visit(
  node: RenderableTreeNode,
  test: TagTest,
  visitor: (tag: Tag) => void,
): void {
  if (Array.isArray(node)) {
    eachNode(node, (child) => visit(child as RenderableTreeNode, test, visitor));
    return;
  }
  if (!Markdoc.Tag.isTag(node)) return;
  const matches = typeof test === "string" ? node.name === test : test(node);
  if (matches) visitor(node);
  visit(node.children as RenderableTreeNode, test, visitor);
}

/** Compose transforms left-to-right into a single transform. */
export function composeTransforms(
  transforms: readonly MdTransform[],
): MdTransform | undefined {
  if (transforms.length === 0) return undefined;
  if (transforms.length === 1) return transforms[0];
  return (tree) => transforms.reduce((acc, t) => t(acc), tree);
}

/** The text a reader sees. Inline code has no children: its text is the `content` attribute. */
function textContent(node: RenderableTreeNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    let text = "";
    eachNode(node, (child) => (text += textContent(child as RenderableTreeNode)));
    return text;
  }
  if (!Markdoc.Tag.isTag(node)) return "";
  if (node.children.length > 0) return textContent(node.children as RenderableTreeNode);
  const content: unknown = node.attributes?.content;
  return typeof content === "string" ? content : "";
}

/** Whether `node` holds a link: an `a` tag, or any tag with an `href` (the link renderer, `MdLink` by default). */
function containsLink(node: RenderableTreeNode): boolean {
  let found = false;
  visit(node, (tag) => tag.name === "a" || tag.attributes?.href !== undefined, () => (found = true));
  return found;
}

/** Everything but letters, combining marks and digits of any script, `_`, whitespace and `-`. */
const NOT_SLUG_CHARACTER = /[^\p{L}\p{M}\p{N}_\s-]/gu;

/** Lower case, punctuation dropped, whitespace and `_` as one `-`. Keeps the letters of every script. */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(NOT_SLUG_CHARACTER, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-");
}

export interface HeadingAnchorsOptions {
  /** Heading render name to match. Default `"MdHeading"`. */
  name?: string;
  /** Makes the id from the heading's text. Default: lower case, words joined by `-`. Repeats get `-1`, `-2`. */
  slug?: (text: string) => string;
  /** Wraps the heading in a link to itself, unless it already holds a link. Default: false. */
  link?: boolean;
  /** Goes before every generated id. Give each document on a page its own, or their ids repeat. */
  prefix?: string;
}

/** Gives headings an id made from their text. A repeated one gets `-1`, `-2`. */
export function headingAnchors(options: HeadingAnchorsOptions = {}): MdTransform {
  const { name = "MdHeading", slug = slugify, link = false, prefix = "" } = options;
  return (tree) => {
    // Every id in use, with the number of suffixed copies handed out for it. New for each document.
    const used = new Map<string, number>();
    const unique = (base: string): string => {
      let id = base;
      while (used.has(id)) {
        const copies = (used.get(base) ?? 0) + 1;
        used.set(base, copies);
        id = `${base}-${copies}`;
      }
      used.set(id, used.get(id) ?? 0);
      return id;
    };

    visit(tree, name, (tag) => {
      const id = attributeText(tag.attributes.id);
      if (id && !used.has(id)) used.set(id, 0);
    });
    visit(tree, name, (tag) => {
      // Markdoc passes an id as it is written (`{% id={toString: 1} %}`), and a hook can set any value.
      let id = attributeText(tag.attributes.id);
      if (!id) {
        const text = textContent(tag.children as RenderableTreeNode);
        if (!text) return;
        const base = slug(text);
        if (!base) return;
        id = unique(prefix + base);
        tag.attributes.id = id;
      }
      // A link inside the self-anchor would nest <a> in <a>, which the HTML parser splits apart.
      if (link && id && !containsLink(tag.children as RenderableTreeNode)) {
        tag.children = [new Markdoc.Tag("a", { href: `#${id}` }, tag.children as RenderableTreeNode[])];
      }
    });
    return tree;
  };
}

/** Rewrite every link `href` through `fn` (default link renderer is `MdLink`). */
export function rewriteLinks(
  fn: (href: string) => string,
  name = "MdLink",
): MdTransform {
  return (tree) => {
    visit(tree, name, (tag) => {
      if (typeof tag.attributes.href === "string") {
        tag.attributes.href = fn(tag.attributes.href);
      }
    });
    return tree;
  };
}
