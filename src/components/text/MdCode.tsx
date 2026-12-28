import React from "react";
import { Code } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

// @vaneui/ui sets `unicode-bidi: plaintext` on Code, which ignores `dir`. Only an inline style beats it.
const isolated = (style: unknown): React.CSSProperties => ({
  ...styleMap(style),
  unicodeBidi: "isolate",
});

export const MdCode: React.FC<MdRendererBaseProps> = (props) => {
  const { content, children, mdContext, style, ...rest } = props as { content?: unknown; children?: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Code dir="ltr" {...theme.mdCode} {...rest} style={isolated(style)}>
      {attributeValue(content) || children}
    </Code>
  );
};
