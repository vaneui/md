import React from "react";
import { Td } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

// Markdown column alignment -> VaneUI text-align prop (Td defaults to textStart, the
// reading-direction start, since @vaneui/ui 1.14.0).
const alignProps = (align?: string) =>
  align === "center" ? { textCenter: true } :
  align === "right" ? { textRight: true } :
  align === "left" ? { textLeft: true } : {};

export const MdTd: React.FC<MdRendererBaseProps> = (props) => {
  const { children, align, colspan, rowspan, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    align?: string;
    colspan?: number;
    rowspan?: number;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Td {...theme.mdTd} {...alignProps(align)} colSpan={colspan} rowSpan={rowspan} {...rest} style={styleMap(style)}>
      {children}
    </Td>
  );
};
