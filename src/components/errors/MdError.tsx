import React from "react";
import { Card, Text } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdError: React.FC<MdRendererBaseProps & { className?: string }> = (props) => {
  const { children, className, mdContext, style, ...rest } = props as { children: React.ReactNode; className?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  const classNames = [theme.mdError?.className, attributeText(className)].filter(Boolean).join(" ");
  // Bare text in a Card does not break a long token, which widens the page on a phone; a Text does.
  return (
    <Card {...theme.mdError} {...rest} style={styleMap(style)} className={classNames || undefined}>
      <Text {...theme.mdStrong} tag="p">Error:</Text> <Text tag="div">{children}</Text>
    </Card>
  );
};
