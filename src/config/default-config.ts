import type { Node, RenderableTreeNodes, Schema } from "@markdoc/markdoc";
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
    // Renders like `render` and marks the link text, so a partial used inside
    // it cannot nest a second link.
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

/** Whether Markdoc's transform waits for `value`: a promise, or another object with a `then` method. */
function isThenable(value: unknown): boolean {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/**
 * Markdoc's `text` node: its content, the text of the Markdown or the value of a variable or a
 * function in it (`{% $x %}`). A value that is a promise (or another thenable), or a list holding one
 * (Markdoc puts a list's items among the children it waits for), is left out: Markdoc's transform
 * waits for one, so the whole document became a promise, which `<Md>` cannot wait for and React
 * suspended on (a server render never finished, a client render showed nothing). The value of a
 * variable comes from the frontmatter prop, `config.variables`, a preset or a function, any of which
 * an app can give a promise.
 */
function transformText(node: Node): RenderableTreeNodes {
  const content: unknown = node.attributes.content;
  if (isThenable(content)) return null;
  if (Array.isArray(content) && content.some(isThenable)) return content.map((item) => (isThenable(item) ? null : item));
  return content as RenderableTreeNodes;
}

// Default Markdoc tags. `partial` replaces Markdoc's built-in tag with one that
// renders an error for a missing partial, a cycle (same file with the same
// variables), excessive nesting or more than 1000 partial tags in one render
// instead of rendering nothing or overflowing the stack, and unwraps the
// partial's paragraphs when used inline. `include`
// renders an error for file-include syntax that was not expanded with
// `resolveIncludes` (`@vaneui/md/include`) before rendering. While these exact
// schemas are in use, `<Md>` parses both tags as self-closing. Override either
// via `config.tags`.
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