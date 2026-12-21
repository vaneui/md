import React from "react";
import { Link } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

// `href` and `title` are written only when they are text (`attributeText`), also outside `<Md>`:
// Markdoc and a transform hook pass any value, and React threw on a map whose `toString` is not a
// function, wrote other maps and lists as junk, and logged an error for a boolean.
export const MdLink: React.FC<MdRendererBaseProps> = (props) => {
  const { href, title, children, mdContext, style, ...rest } = props as { href?: unknown; title?: unknown; children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Link {...theme.mdLink} {...rest} style={styleMap(style)} href={attributeText(href)} title={attributeText(title)}>{children}</Link>;
};
