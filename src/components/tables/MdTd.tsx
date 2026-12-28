import React from "react";
import { Td } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

const alignProps = (align?: string) =>
  align === "center" ? { textCenter: true } :
  align === "right" ? { textRight: true } :
  align === "left" ? { textLeft: true } : {};

// React's types ask for a number, but React writes a string too.
const span = (value: unknown): number | undefined => attributeValue(value) as number | undefined;

export const MdTd: React.FC<MdRendererBaseProps> = (props) => {
  const { children, align, colspan, rowspan, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    align?: string;
    colspan?: unknown;
    rowspan?: unknown;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Td {...theme.mdTd} {...alignProps(align)} colSpan={span(colspan)} rowSpan={span(rowspan)} {...rest} style={styleMap(style)}>
      {children}
    </Td>
  );
};
