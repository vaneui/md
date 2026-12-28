import React from "react";
import { Col } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdDocument: React.FC<MdRendererBaseProps> = (props) => {
  const { className, mdContext, style, ...rest } = props as { className?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  const slotClassName = (theme.mdDocument as { className?: string } | undefined)?.className;
  // `noGap` leaves the spacing between blocks to the `.vaneui-md` CSS.
  return (
    <Col
      noGap
      {...theme.mdDocument}
      {...rest}
      style={styleMap(style)}
      className={["vaneui-md", slotClassName, attributeText(className)].filter(Boolean).join(" ")}
    />
  );
};
