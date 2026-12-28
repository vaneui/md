import React from "react";
import { Highlight, type Language, type PrismTheme } from "prism-react-renderer";
import type { HighlightFn } from "./renderContext";
import type { MdPreset } from "./preset";
import { trimTrailingNewlines } from "./trimNewlines";

export interface PrismHighlighterOptions {
  /** A prism-react-renderer theme. Default: its GitHub light theme with readable token colors. */
  theme?: PrismTheme;
}

/** prism-react-renderer's GitHub light theme, with the colors that failed WCAG 4.5:1 darkened. */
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

/** A highlight hook for `<Md>`. Needs `prism-react-renderer`, an optional peer dependency. */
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
