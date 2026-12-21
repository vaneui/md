import React from "react";
import { Col, Table } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdTable: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // Col wrapper scrolls the table horizontally on narrow screens. tabIndex lets a keyboard user
  // reach it and scroll it with the arrow keys, and the group role with a label names the stop
  // the focus lands on. A group, not a region: a region is a landmark, and a page with two tables
  // listed two landmarks of the same name. Static attributes, so the server markup is the same.
  return (
    <Col overflowXAuto className="my-4" role="group" aria-label="Table" tabIndex={0}>
      <Table {...theme.mdTable} {...rest} style={styleMap(style)}>
        {children}
      </Table>
    </Col>
  );
};
