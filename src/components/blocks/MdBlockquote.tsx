import React from "react";
import { Card } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

// The quote's blocks sit in a `display: contents` wrapper. They stay the Card's flex items, so
// its gap and direction apply as before, but they are no longer its direct children: from
// @vaneui/ui 1.8 a Title, Text or List placed directly in a Card is set at a smaller panel size,
// and quoted prose reads at the size of the text around it.
const contents: React.CSSProperties = { display: "contents" };

export const MdBlockquote: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Card {...theme.mdBlockquote} {...rest} style={styleMap(style)}>
      <div style={contents}>{children}</div>
    </Card>
  );
};
