import React from "react";
import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import type { HighlightFn } from "./renderContext";
import type { MdPreset } from "./preset";
import { trimTrailingNewlines } from "./trimNewlines";

type SyncCoreOptions = Parameters<typeof createHighlighterCoreSync>[0];

export interface ShikiHighlighterOptions {
  /** Shiki languages. You import them, so this package's bundle holds none. */
  langs: SyncCoreOptions["langs"];
  /** Shiki theme inputs, imported by the consumer. */
  themes: SyncCoreOptions["themes"];
  /** Active theme name. Defaults to the first loaded theme. */
  theme?: string;
}

// Neither <pre> scrolls or takes focus: the code block around it does.
const plain = (code: string, color: string | undefined, background: string | undefined): React.ReactNode => (
  <pre style={{ margin: 0, fontFamily: "monospace", fontSize: "0.875rem", color, backgroundColor: background }}>
    <code>{code}</code>
  </pre>
);

/** A highlight hook backed by Shiki's sync core. Needs `shiki`, an optional peer dependency. */
export function shikiHighlighter(options: ShikiHighlighterOptions): HighlightFn {
  const highlighter = createHighlighterCoreSync({
    langs: options.langs,
    themes: options.themes,
    engine: createJavaScriptRegexEngine(),
  });
  const themeName = options.theme ?? highlighter.getLoadedThemes()[0];
  const theme = themeName ? highlighter.getTheme(themeName) : undefined;
  const loadedLangs = new Set(highlighter.getLoadedLanguages());
  const highlight: HighlightFn = (code, language) => {
    const src = trimTrailingNewlines(code);
    if (!language || !loadedLangs.has(language)) return plain(src, theme?.fg, theme?.bg);
    const html = highlighter.codeToHtml(src, { lang: language, theme: themeName, tabindex: false });
    return <div className="vaneui-md-shiki" dangerouslySetInnerHTML={{ __html: html }} />;
  };
  // The code block card takes the theme's background, so the code sits on one surface.
  highlight.background = theme?.bg;
  return highlight;
}

/** The Shiki highlighter packaged as a preset for `createMd().use(...)`. */
export function shikiPreset(options: ShikiHighlighterOptions): MdPreset {
  return { highlight: shikiHighlighter(options) };
}
