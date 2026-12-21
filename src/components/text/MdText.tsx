import React from "react";
import { Text } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

// A `content` that is not text is dropped (`attributeValue`): React throws on a map or a list as a child.
export const MdText: React.FC<MdRendererBaseProps> = (props) => {
  const { content, children, mdContext, style, ...rest } = props as { content?: unknown; children?: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return <Text {...theme.mdText} tag="span" {...rest} style={styleMap(style)}>{attributeValue(content) || children}</Text>;
};
