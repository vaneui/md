import React from "react";
import { Code } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";

export const MdCode: React.FC<MdRendererBaseProps> = (props) => {
  const { content, children, mdContext, ...rest } = props as { content?: string; children?: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // Code reads left to right in every language. `dir="ltr"` also isolates it from the text around
  // it, so in a right-to-left paragraph `foo(1, 2);` does not show as `;foo(1, 2)`.
  return <Code dir="ltr" {...theme.mdCode} {...rest}>{content || children}</Code>;
};
