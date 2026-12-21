import React from "react";
import { Divider } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdHr: React.FC<unknown> = (props) => {
  const { mdContext, style, ...rest } = props as { mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Divider {...theme.mdHr} {...rest} style={styleMap(style)} />;
};
