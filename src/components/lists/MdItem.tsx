import React from "react";
import { ListItem } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdItem: React.FC<MdRendererBaseProps> = (props) => {
  const { children, className, mdContext, style, ...rest } = props as { children: React.ReactNode; className?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // The stylesheet spaces the blocks of this class only, since a component in a fence may have an `<li>` of its own.
  const classNames = ["vaneui-md-item", theme.mdItem?.className, attributeText(className)].filter(Boolean).join(" ");
  return <ListItem {...theme.mdItem} {...rest} style={styleMap(style)} className={classNames}>{children}</ListItem>;
};
