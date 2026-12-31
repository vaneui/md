import React from "react";
import { List } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdList: React.FC<MdRendererBaseProps> = (props) => {
  const { children, ordered, start, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    ordered?: boolean;
    start?: unknown;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);

  // A bullet list names no marker: a List draws a disc, and another marker on each level inside it.
  const listProps = ordered
    ? { listDecimal: true, ...(typeof start === "number" && Number.isInteger(start) ? { start } : {}) }
    : {};

  return <List {...theme.mdList} {...rest} style={styleMap(style)} {...listProps}>{children}</List>;
};
