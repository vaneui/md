import React from "react";
import { Code } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";

// Code reads left to right in every language, also inside right-to-left text, and is isolated
// from the text around it, so in a right-to-left paragraph `foo(1, 2);` does not show as
// `;foo(1, 2)`. `dir="ltr"` alone would do both, through the browser's `[dir]` rule
// (`unicode-bidi: isolate`), but since 1.14.0 @vaneui/ui's stylesheet sets `unicode-bidi: plaintext`
// on Code, which wins over that rule and ignores `dir`: code then takes the direction of its first
// letter, and `"مرحبا" + name` reads `name + "مرحبا"`. Only an inline style beats the library's
// rule, so the code gets `unicode-bidi: isolate` inline. It goes last, after a style the Markdown
// or a transform hook gives the code, which it keeps, so nothing drops it. Like `dir` it is part of
// what inline code is, not a visual default, so it is no theme slot: a theme provider replaces the
// slots.
const isolated = (style: unknown): React.CSSProperties => ({
  ...(style && typeof style === "object" ? (style as React.CSSProperties) : undefined),
  unicodeBidi: "isolate",
});

export const MdCode: React.FC<MdRendererBaseProps> = (props) => {
  const { content, children, mdContext, ...rest } = props as { content?: string; children?: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Code dir="ltr" {...theme.mdCode} {...rest} style={isolated(rest.style)}>
      {content || children}
    </Code>
  );
};
