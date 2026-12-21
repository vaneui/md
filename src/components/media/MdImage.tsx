import React from "react";
import { Img } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdImage: React.FC<unknown> = (props) => {
  const {src, alt, title, mdContext, style, ...rest} = props as { src: string; alt?: string; title?: string; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Img {...theme.mdImage} {...rest} style={styleMap(style)} title={title} src={src} alt={alt || ""}/>
  );
};
