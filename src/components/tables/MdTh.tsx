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

// The default `th` node reads `width` as text, but Markdoc renders a value of another type anyway
// (`Markdoc.validate` reports it, rendering does not check), and a transform hook can set any value.
// React makes text of a width that is not a string or a number: `{% width={toString: 1} %}` made it
// throw, so the whole document failed to render (under `untrustedPreset` too), and `{a: 1}` or
// Infinity were written as junk (`width:[object Object]`, `Infinitypx`). Only a string or a finite
// number is kept; an empty string and 0 still set no width, as before.
const columnWidth = (width: unknown): string | number | undefined =>
  typeof width === "string" || (typeof width === "number" && Number.isFinite(width)) ? width || undefined : undefined;

export const MdTh: React.FC<MdRendererBaseProps> = (props) => {
  const { children, align, width, mdContext, style, ...rest } = props as {
    children: React.ReactNode;
    align?: string;
    width?: unknown;
    mdContext?: MdRenderContext;
  } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // The column width the Markdown gives the header (`{% width="40%" %}`) goes under a style map
  // the cell is given, so a map that sets no width keeps it and one that sets a width wins. A
  // `style` that is not a map is dropped, and so is a declaration of it React cannot set or write
  // (`styleMap`).
  const own = styleMap(style);
  const column = columnWidth(width);
  return (
    <Th {...theme.mdTh} {...alignProps(align)} {...rest} style={column !== undefined ? { width: column, ...own } : own}>
      {children}
    </Th>
  );
};
