import React from "react";
import { Card } from "@vaneui/ui";
import { rendererThemeOf, type HighlightFn, type MdRenderContext } from "../../renderContext";
import type { MdRendererProps } from "../../rendererTheme";
import { renderSpec } from "../../spec";
import { MdError } from "../errors/MdError";
import { styleMap } from "../../styleMap";

// Every code block, whatever renders it, scrolls sideways inside one focusable box: a line wider
// than the block scrolls there instead of widening the page (on a phone too), and tabIndex lets a
// keyboard user scroll it. The grid column is as wide as the box or as the longest line, whichever
// is wider, so a highlighter's background runs under the whole line when it scrolls. The box is
// left to right in every document (`dir="ltr"`): code keeps its order in a right-to-left page,
// where `foo(1, 2);` would otherwise show as `;foo(1, 2)`, while the card keeps the page direction.
// The box is a group named after the code it holds ("Code, js"), so the tab stop it adds has a
// name; a group is not a landmark, so code blocks do not fill the page's landmark list.
const scroller: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(max-content, 1fr)",
  overflowX: "auto",
};

// A highlighter draws its code on a background of its own (`HighlightFn.background`). The card
// takes that background, so the code fills one surface instead of sitting on a second panel
// inside the card's padding, and the theme's token colors keep the contrast they were made for.
// A style map the fence brings itself (from a transform hook or an app's own fence node) still
// wins, declaration by declaration. A `style` that is not a map (a string, a number, a list) is
// dropped (`styleMap`): React throws on it, or writes a list's indexes as property names, and the
// document does not render.
const withBackground = (style: unknown, background: unknown): React.CSSProperties | undefined => {
  const own = styleMap(style);
  return typeof background === "string" && background ? { backgroundColor: background, ...own } : own;
};

const renderCodeBlock = (
  content: string,
  language: string | undefined,
  { style, ...rest }: Record<string, unknown>,
  fenceProps: MdRendererProps | undefined,
  highlight?: HighlightFn,
) => (
  <Card {...fenceProps} {...rest} style={withBackground(style, highlight?.background)}>
    <div style={scroller} tabIndex={0} dir="ltr" role="group" aria-label={language ? `Code, ${language}` : "Code"}>
      {highlight ? (
        highlight(content, language)
      ) : (
        <pre style={{ margin: 0, fontFamily: "monospace", fontSize: "0.875rem" }}>
          <code className={language ? `language-${language}` : ""}>{content}</code>
        </pre>
      )}
    </div>
  </Card>
);

export const MdFence: React.FC<unknown> = (props) => {
  const { content, language, mdContext, ...rest } = props as { content: string; language?: string; mdContext?: MdRenderContext } & Record<string, unknown>;
  const registry = mdContext?.registry ?? {};
  const parser = mdContext?.parseFrontmatter;
  const theme = rendererThemeOf(mdContext);
  const highlight = mdContext?.highlight;
  const sanitize = mdContext?.sanitize;

  if (language === "vaneui") {
    if (!parser) {
      return renderCodeBlock(content, language, rest, theme.mdFence, highlight);
    }
    try {
      const spec = parser(content);
      return <>{renderSpec(spec, registry, { sanitize })}</>;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return (
        <>
          <MdError mdContext={mdContext}>{`vaneui spec parse error: ${message}`}</MdError>
          {renderCodeBlock(content, language, rest, theme.mdFence, highlight)}
        </>
      );
    }
  }

  return renderCodeBlock(content, language, rest, theme.mdFence, highlight);
};
