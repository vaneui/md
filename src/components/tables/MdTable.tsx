import React from "react";
import { Col, Table } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";

export const MdTable: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  // Col wrapper scrolls the table horizontally on narrow screens. tabIndex lets a keyboard user
  // reach it and scroll it with the arrow keys, and the region role with a label names the stop
  // the focus lands on. Static attributes, so the server markup is the same.
  return (
    <Col overflowXAuto className="my-4" role="region" aria-label="Table" tabIndex={0}>
      <Table {...theme.mdTable} {...rest}>
        {children}
      </Table>
    </Col>
  );
};
