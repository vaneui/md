import React from "react";
import { Tr } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdTr: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Tr {...theme.mdTr} {...rest} style={styleMap(style)}>{children}</Tr>;
};
