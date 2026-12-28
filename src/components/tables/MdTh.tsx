import React from "react";
import { Th } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

const alignProps = (align?: string) =>
  align === "center" ? { textCenter: true } :
  align === "right" ? { textRight: true } :
  align === "left" ? { textLeft: true } : {};

// An empty string and 0 set no width.
const columnWidth = (width: unknown): string | number | undefined => attributeValue(width) || undefined;

export const MdTh: React.FC<MdRendererBaseProps> = (props) => {
  const { children, align, width, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    align?: string;
    width?: unknown;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // A width in the cell's own style wins over the one the Markdown sets.
  const own = styleMap(style);
  const column = columnWidth(width);
  return (
    <Th {...theme.mdTh} {...alignProps(align)} {...rest} style={column !== undefined ? { width: column, ...own } : own}>
      {children}
    </Th>
  );
};
