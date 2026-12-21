import React from "react";
import { Code } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

// Code reads left to right in every language, also inside right-to-left text, and is isolated
// from the text around it, so in a right-to-left paragraph `foo(1, 2);` does not show as
// `;foo(1, 2)`. `dir="ltr"` alone would do both, through the browser's `[dir]` rule
// (`unicode-bidi: isolate`), but since 1.14.0 @vaneui/ui's stylesheet sets `unicode-bidi: plaintext`
// on Code, which wins over that rule and ignores `dir`: code then takes the direction of its first
// letter, and `"مرحبا" + name` reads `name + "مرحبا"`. Only an inline style beats the library's
// rule, so the code gets `unicode-bidi: isolate` inline. It goes last, after a style map the
// Markdown or a transform hook gives the code, which it keeps, so nothing drops it. A `style` that
// is not a map (a string, a number, a list) is dropped (`styleMap`), here too and not only inside
// `<Md>`, since a custom renderer may pass one on: React throws on it, or writes a list's indexes
// as property names, and the document does not render. Like `dir` the isolation is part of what
// inline code is, not a visual default, so it is no theme slot: a theme provider replaces the
// slots.
const isolated = (style: unknown): React.CSSProperties => ({
  ...styleMap(style),
  unicodeBidi: "isolate",
});

// A `content` that is not text (a map or a list from a transform hook) is dropped (`attributeValue`):
// React threw on it as a child ("Objects are not valid as a React child").
export const MdCode: React.FC<MdRendererBaseProps> = (props) => {
  const { content, children, mdContext, style, ...rest } = props as { content?: unknown; children?: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Code dir="ltr" {...theme.mdCode} {...rest} style={isolated(style)}>
      {attributeValue(content) || children}
    </Code>
  );
};
