import React from "react";
import { Highlight, type Language, type PrismTheme } from "prism-react-renderer";
import type { HighlightFn } from "./renderContext";
import type { MdPreset } from "./preset";
import { trimTrailingNewlines } from "./trimNewlines";

export interface PrismHighlighterOptions {
  /**
   * A prism-react-renderer theme. Defaults to a version of its GitHub light theme whose token
   * colors read at 4.5:1 or more on its background.
   */
  theme?: PrismTheme;
}

/**
 * prism-react-renderer's GitHub light theme with the colors that failed WCAG 1.4.3 darkened to
 * 4.7:1 or more on its background (#f6f8fa), in the same hues: its comments, numbers, at-rules and
 * attribute names were 2.6 to 2.7:1, its strings and functions 4.3:1. A namespace prefix (`xmlns:`, `svg:`) is no
 * longer drawn at 0.7 opacity, which took a colored token below 3.5:1.
 */
const githubAA: PrismTheme = {
  plain: { color: "#393A34", backgroundColor: "#f6f8fa" },
  styles: [
    { types: ["comment", "prolog", "doctype", "cdata"], style: { color: "#6a6a5e", fontStyle: "italic" } },
    { types: ["string", "attr-value"], style: { color: "#c80f5f" } },
    { types: ["punctuation", "operator"], style: { color: "#393A34" } },
    {
      types: ["entity", "url", "symbol", "number", "boolean", "variable", "constant", "property", "regex", "inserted"],
      style: { color: "#24787a" },
    },
    { types: ["atrule", "keyword", "attr-name", "selector"], style: { color: "#0277a0" } },
    { types: ["function", "deleted", "tag"], style: { color: "#cb2f41" } },
    { types: ["function-variable"], style: { color: "#6f42c1" } },
    { types: ["tag", "selector", "keyword"], style: { color: "#00009f" } },
  ],
};

/**
 * A synchronous highlight hook backed by prism-react-renderer. Pass it to
 * `<Md highlight={prismHighlighter()}>`. `prism-react-renderer` is an optional
 * peer dependency; install it to use this subpath.
 */
export function prismHighlighter(options: PrismHighlighterOptions = {}): HighlightFn {
  const theme = options.theme ?? githubAA;
  const highlight: HighlightFn = (code, language) => (
    <Highlight
      code={trimTrailingNewlines(code)}
      language={(language ?? "text") as Language}
      theme={theme}
    >
      {({ className, style, tokens, getLineProps, getTokenProps }) => (
        // The code block around it scrolls a wide line sideways and takes keyboard focus.
        <pre className={className} style={{ ...style, margin: 0 }}>
          {tokens.map((line, i) => (
            <div key={i} {...getLineProps({ line })}>
              {line.map((token, key) => (
                <span key={key} {...getTokenProps({ token })} />
              ))}
            </div>
          ))}
        </pre>
      )}
    </Highlight>
  );
  // The code block card takes the theme's background, so the code sits on one surface.
  highlight.background = theme.plain.backgroundColor;
  return highlight;
}

/** The Prism highlighter packaged as a preset for `createMd().use(...)`. */
export function prismPreset(options: PrismHighlighterOptions = {}): MdPreset {
  return { highlight: prismHighlighter(options) };
}
