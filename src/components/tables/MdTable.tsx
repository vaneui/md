import React from "react";
import { Col, Table } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdTable: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // A tab stop lets a keyboard user scroll a wide table. A group, since two regions would be two landmarks.
  return (
    <Col overflowXAuto className="my-4" role="group" aria-label="Table" tabIndex={0}>
      <Table {...theme.mdTable} {...rest} style={styleMap(style)}>
        {children}
      </Table>
    </Col>
  );
};
