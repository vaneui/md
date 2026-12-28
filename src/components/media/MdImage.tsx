import React from "react";
import { Img } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdImage: React.FC<unknown> = (props) => {
  const {src, alt, title, mdContext, style, ...rest} = props as { src?: unknown; alt?: unknown; title?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Img {...theme.mdImage} {...rest} style={styleMap(style)} title={attributeText(title)} src={attributeText(src)} alt={attributeText(alt) || ""}/>
  );
};
