import React from "react";
import { Title } from "@vaneui/ui";
import { rendererThemeOf, type MdRenderContext, type MdRendererBaseProps } from "../../renderContext";
import { styleMap } from "../../styleMap";

export const MdHeading: React.FC<MdRendererBaseProps> = (props) => {
  const { level, children, mdContext, style, ...rest } = props as { level: number; children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  const tags = ["h1","h2","h3","h4","h5","h6"] as const;
  type HeadingTag = typeof tags[number];
  let tag: HeadingTag = `h1`;
  let size: { xs?: boolean; sm?: boolean; md?: boolean; lg?: boolean; xl?: boolean } = {};
  switch (level) {
    case 1:
      tag = `h1`;
      size = { xl: true };
      break;
    case 2:
      tag = `h2`;
      size = { lg: true };
      break;
    case 3:
      tag = `h3`;
      size = { md: true };
      break;
    case 4:
      tag = `h4`;
      size = { sm: true };
      break;
    case 5:
      tag = `h5`;
      size = { xs: true };
      break;
    case 6:
      tag = `h6`;
      size = { xs: true };
      break;
  }

  return <Title {...theme.mdHeading} {...rest} style={styleMap(style)} {...size} tag={tag}>{children}</Title>;
};
