import React from "react";
import { Thead } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdThead: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Thead {...theme.mdThead} {...rest} style={styleMap(style)}>{children}</Thead>;
};
