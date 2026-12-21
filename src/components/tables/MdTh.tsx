import React from "react";
import { Th } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

// Markdown column alignment -> VaneUI text-align prop (Th defaults to textStart, the
// reading-direction start, since @vaneui/ui 1.14.0).
const alignProps = (align?: string) =>
  align === "center" ? { textCenter: true } :
  align === "right" ? { textRight: true } :
  align === "left" ? { textLeft: true } : {};

export const MdTh: React.FC<MdRendererBaseProps> = (props) => {
  const { children, align, width, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    align?: string;
    width?: string | number;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // The column width the Markdown gives the header (`{% width="40%" %}`) goes under a style map
  // the cell is given, so a map that sets no width keeps it and one that sets a width wins. A
  // `style` that is not a map is dropped (`styleMap`).
  const own = styleMap(style);
  return (
    <Th {...theme.mdTh} {...alignProps(align)} {...rest} style={width ? { width, ...own } : own}>
      {children}
    </Th>
  );
};
