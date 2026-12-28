import React from "react";
import { Card, Text } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdError: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // Bare text in a Card does not break a long token, which widens the page on a phone; a Text does.
  return (
    <Card {...theme.mdError} {...rest} style={styleMap(style)} className="my-4">
      <Text fontBold>Error:</Text> <Text tag="div">{children}</Text>
    </Card>
  );
};
