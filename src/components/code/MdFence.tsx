import React from "react";
import { Card } from "@vaneui/ui";
import { rendererThemeOf, type HighlightFn, type MdRenderContext } from "../../renderContext";
import type { MdRendererProps } from "../../rendererTheme";
import { fenceSpec } from "../../fenceSpec";
import { renderSpec } from "../../spec";
import { MdError } from "../errors/MdError";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

// A wide line scrolls inside the box, not the page. A group is named but, unlike a region, is no landmark.
const scroller: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(max-content, 1fr)",
  overflowX: "auto",
};

// The card takes the highlighter's background, so the code sits on one surface. The fence's own style wins.
const withBackground = (style: unknown, background: unknown): React.CSSProperties | undefined => {
  const own = styleMap(style);
  return typeof background === "string" && background ? { backgroundColor: background, ...own } : own;
};

const childText = (children: unknown): string => {
  if (typeof children === "string") return children;
  if (typeof children === "number" && Number.isFinite(children)) return String(children);
  return Array.isArray(children) ? children.map(childText).join("") : "";
};

const renderCodeBlock = (
  content: string,
  language: string | undefined,
  { style, meta, ...rest }: Record<string, unknown>,
  fenceProps: MdRendererProps | undefined,
  highlight?: HighlightFn,
) => (
  <Card {...fenceProps} {...rest} style={withBackground(style, highlight?.background)}>
    <div style={scroller} tabIndex={0} dir="ltr" role="group" aria-label={language ? `Code, ${language}` : "Code"}>
      {highlight ? (
        highlight(content, language, attributeText(meta))
      ) : (
        <pre style={{ margin: 0 }}>
          <code className={language ? `language-${language}` : ""}>{content}</code>
        </pre>
      )}
    </div>
  </Card>
);

export const MdFence: React.FC<unknown> = (props) => {
  const { content: givenContent, language: givenLanguage, children, mdContext, ...rest } = props as {
    content?: unknown;
    language?: unknown;
    children?: unknown;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  // Markdoc passes any value here: a `content` that is not text falls back to the fence's body.
  const content = attributeText(givenContent) ?? childText(children);
  const language = attributeText(givenLanguage);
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
      const rendered = renderSpec(fenceSpec(content, parser), registry, { key: 0, sanitize });
      // Always a list, so the first component stays mounted when a second one streams in.
      return <>{Array.isArray(rendered) ? rendered : [rendered]}</>;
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
