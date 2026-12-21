import React from "react";
import { Link } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdLink: React.FC<MdRendererBaseProps> = (props) => {
  const { href, title, children, mdContext, style, ...rest } = props as { href: string; title?: string; children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Link {...theme.mdLink} {...rest} style={styleMap(style)} href={href} title={title}>{children}</Link>;
};
