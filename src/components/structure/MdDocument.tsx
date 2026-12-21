import React from "react";
import { Col } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";
import { attributeText } from "../../attributeValue";

export const MdDocument: React.FC<MdRendererBaseProps> = (props) => {
  const { className, mdContext, style, ...rest } = props as { className?: unknown; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  const slotClassName = (theme.mdDocument as { className?: string } | undefined)?.className;
  // `noGap` leaves block spacing to the `.vaneui-md` prose-rhythm CSS; the mdDocument slot can override it.
  // A `className` that is not text (a map or a list from a `transform` hook) is dropped: joined, it
  // was written as junk, or threw on a map whose `toString` is not a function.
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
