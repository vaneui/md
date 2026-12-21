import React from "react";
import { Td } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeValue } from "../../attributeValue";

// Markdown column alignment -> VaneUI text-align prop (Td defaults to textStart, the
// reading-direction start, since @vaneui/ui 1.14.0).
const alignProps = (align?: string) =>
  align === "center" ? { textCenter: true } :
  align === "right" ? { textRight: true } :
  align === "left" ? { textLeft: true } : {};

// A span the Markdown sets (`{% colspan=2 %}`) is written when it is text: a string as it is (React's
// types ask for a number, React writes either), or a finite number. Markdoc passes any other value
// as it is written: a map whose `toString` is not a function made React throw, so the whole
// document failed to render, another map or a list was written as junk, and a boolean made React
// log an error. Such a span is dropped (`attributeValue`).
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
