import React from "react";
import { Link } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdLink: React.FC<MdRendererBaseProps> = (props) => {
  const { href, title, children, mdContext, style, ...rest } = props as { href?: unknown; title?: unknown; children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Link {...theme.mdLink} {...rest} style={styleMap(style)} href={attributeText(href)} title={attributeText(title)}>{children}</Link>;
};
