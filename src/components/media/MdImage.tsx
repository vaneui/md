import React from "react";
import { Img } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

// `src`, `alt` and `title` are written only when they are text (`attributeText`), also outside
// `<Md>`: Markdoc and a transform hook pass any value, and React threw on a map whose `toString` is
// not a function, wrote other maps and lists as junk, and logged an error for a boolean.
export const MdImage: React.FC<unknown> = (props) => {
  const {src, alt, title, mdContext, style, ...rest} = props as { src?: unknown; alt?: unknown; title?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Img {...theme.mdImage} {...rest} style={styleMap(style)} title={attributeText(title)} src={attributeText(src)} alt={attributeText(alt) || ""}/>
  );
};
