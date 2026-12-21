import React from "react";
import type { MdRenderContext, MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdInline: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext: _mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  return <span {...rest} style={styleMap(style)}>{children}</span>;
};