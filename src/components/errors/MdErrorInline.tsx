import React from "react";
import { Text } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

/** Error where a tag is inline (paragraph, heading, cell, item, link text): a `<span>`, so the DOM stays valid. */
export const MdErrorInline: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Text {...theme.mdErrorInline} {...rest} style={styleMap(style)} tag="span">
      <Text {...theme.mdStrong} tag="span">Error:</Text> {children}
    </Text>
  );
};
