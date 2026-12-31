import Markdoc, { type Config, type Node, type RenderableTreeNodes, type Schema } from "@markdoc/markdoc";
import { MdNodesConfig, MdComponents } from "../types";
import * as Components from "../components/md-components";
import { includeTag, partialTag, transformError, transformLink } from "../tags";

// Default node configuration for Markdoc
export const defaultNodesConfig: MdNodesConfig = {
  document: {
    render: "MdDocument",
  },
  heading: {
    render: "MdHeading",
    attributes: {
      level: { type: Number, required: true },
    },
  },
  paragraph: {
    render: "MdParagraph",
  },
  hr: {
    render: "MdHr",
  },
  image: {
    render: "MdImage",
    attributes: {
      src: { type: String, required: true },
      alt: { type: String },
      title: { type: String },
    },
  },
  fence: {
    render: "MdFence",
    attributes: {
      content: { type: String },
      language: { type: String },
      // What follows the language on the opening line, for the highlighter.
      meta: { type: String },
    },
  },
  blockquote: {
    render: "MdBlockquote",
  },
  list: {
    render: "MdList",
    attributes: {
      ordered: { type: Boolean },
      // The first number of an ordered list that does not start at 1.
      start: { type: Number },
    },
  },
  item: {
    render: "MdItem",
    transform: transformItem,
  },
  table: {
    render: "MdTable",
  },
  thead: {
    render: "MdThead",
  },
  tbody: {
    render: "MdTbody",
  },
  tr: {
    render: "MdTr",
  },
  td: {
    render: "MdTd",
    attributes: {
      align: { type: String },
      colspan: { type: Number },
      rowspan: { type: Number },
    },
  },
  th: {
    render: "MdTh",
    attributes: {
      align: { type: String },
      width: { type: String },
    },
  },
  strong: {
    render: "MdStrong",
  },
  em: {
    render: "MdEm",
  },
  s: {
    render: "MdS",
  },
  link: {
    render: "MdLink",
    attributes: {
      href: { type: String, required: true },
      title: { type: String },
    },
    // Marks the link text, so a partial inside it cannot nest a second link.
    transform: transformLink,
  },
  code: {
    render: "MdCode",
    attributes: {
      content: { type: String }
    }
  },
  hardbreak: {
    render: "MdHardbreak",
  },
  softbreak: {
    render: "MdSoftbreak",
  },
  text: {
    attributes: {
      content: { type: String, required: true },
    },
    transform: transformText,
  },
  error: {
    render: "MdError",
    // Adds the parser's message, and renders `MdErrorInline` where the error is inline.
    transform: transformError,
  },
};

/** Puts the text of an item in paragraphs when a block sits next to it, or the two would have no space between them. */
function transformItem(node: Node, config: Config): RenderableTreeNodes {
  const spaced = node.children.some((child) => child.type !== "inline" && child.type !== "list");
  const blocks = node.children.map((child) =>
    spaced && child.type === "inline" ? new Markdoc.Ast.Node("paragraph", {}, [child]) : child,
  );
  const children = new Markdoc.Ast.Node("item", {}, blocks).transformChildren(config);
  const render = node.findSchema(config)?.render;
  return render ? new Markdoc.Tag(render, node.transformAttributes(config), children) : children;
}

/** Whether Markdoc's transform waits for `value`: a promise, or another object with a `then` method. */
function isThenable(value: unknown): boolean {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/** Leaves out a promise: Markdoc would wait for it, and the whole document would become a promise. */
function transformText(node: Node): RenderableTreeNodes {
  const content: unknown = node.attributes.content;
  if (isThenable(content)) return null;
  if (Array.isArray(content) && content.some(isThenable)) return content.map((item) => (isThenable(item) ? null : item));
  return content as RenderableTreeNodes;
}

// `partial` replaces Markdoc's own tag; `include` renders an error for an include that was not expanded.
export const defaultTagsConfig: { partial: Schema; include: Schema } = {
  partial: partialTag,
  include: includeTag,
};

// Default component mapping
export const defaultComponents: MdComponents = {
  MdDocument: Components.MdDocument,
  MdHeading: Components.MdHeading,
  MdParagraph: Components.MdParagraph,
  MdHr: Components.MdHr,
  MdImage: Components.MdImage,
  MdFence: Components.MdFence,
  MdBlockquote: Components.MdBlockquote,
  MdList: Components.MdList,
  MdItem: Components.MdItem,
  MdTable: Components.MdTable,
  MdThead: Components.MdThead,
  MdTbody: Components.MdTbody,
  MdTr: Components.MdTr,
  MdTd: Components.MdTd,
  MdTh: Components.MdTh,
  MdInline: Components.MdInline,
  MdText: Components.MdText,
  MdStrong: Components.MdStrong,
  MdEm: Components.MdEm,
  MdS: Components.MdS,
  MdLink: Components.MdLink,
  MdCode: Components.MdCode,
  MdHardbreak: Components.MdHardbreak,
  MdSoftbreak: Components.MdSoftbreak,
  MdError: Components.MdError,
  MdErrorInline: Components.MdErrorInline,
};