import React from "react";
import { Card } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

// The wrapper keeps the quote's blocks from being direct children of the Card, which sets those smaller.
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
