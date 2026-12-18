import React from "react";
import { Card, Text } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";

export const MdError: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // The message sits in a Text, which breaks a long URL or token inside the card. As bare text
  // in the Card it kept the token whole, and the token widened the page on a phone.
  return (
    <Card {...theme.mdError} {...rest} className="my-4">
      <Text fontBold>Error:</Text> <Text tag="div">{children}</Text>
    </Card>
  );
};
