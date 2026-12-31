import type React from "react";
import {
  ComponentKeys,
  type BaseProps,
  type SizeProps,
  type AppearanceProps,
  type VariantProps,
  type ShapeProps,
  type FontFamilyProps,
  type FontWeightProps,
  type FontStyleProps,
  type TextDecorationProps,
  type TextTransformProps,
  type TextAlignProps,
  type PaddingProps,
  type GapProps,
  type BorderProps,
  type ShadowProps,
  type RingProps,
  type FocusVisibleProps,
  type ItemsProps,
  type JustifyProps,
  type FlexDirectionProps,
  type WrapProps,
  type DisplayProps,
  type PositionProps,
  type OverflowProps,
  type BreakpointProps,
  type HideProps,
  type ResponsiveProps,
  type TransparentProps,
  type BlurProps,
  type PointerEventsProps,
  type CursorProps,
  type TransitionProps,
  type WhitespaceProps,
  type ObjectFitProps,
  type ListStyleProps,
  type WidthProps,
  type TruncateProps,
  type OrientationProps,
  type HeightProps,
  type LetterSpacingProps,
  // Component prop types — used per slot for component-specific autocomplete
  type CardProps,
  type CodeProps,
  type ColProps,
  type TypographyProps,
  type TitleProps,
  type LinkProps,
  type ListProps,
  type ListItemProps,
  type DividerProps,
  type ImgProps,
  type TableProps,
  type TheadProps,
  type TbodyProps,
  type TrProps,
  type ThProps,
  type TdProps,
} from "@vaneui/ui";

/** The boolean fields of a component's props type. */
type BooleanKeys<T> = {
  [K in keyof T as T[K] extends boolean | undefined ? K : never]: boolean;
};

/** The visual props of the component a slot styles, plus `className` and `tag`. */
export type SlotPropsOf<T> = Partial<BooleanKeys<T>> & {
  /** Additional CSS classes to merge with theme classes */
  className?: string;
  /** Custom HTML tag or React component to render as */
  tag?: React.ElementType;
};

/** A slot of a renderer that sets the element itself, so a `tag` would change nothing. */
type FixedSlotPropsOf<T> = Omit<SlotPropsOf<T>, "tag">;

/** Every VaneUI boolean prop, for the slots of renderers that wrap no VaneUI component. */
export type MdRendererProps =
  & BaseProps
  & SizeProps
  & AppearanceProps
  & VariantProps
  & ShapeProps
  & FontFamilyProps
  & FontWeightProps
  & FontStyleProps
  & TextDecorationProps
  & TextTransformProps
  & TextAlignProps
  & PaddingProps
  & GapProps
  & BorderProps
  & ShadowProps
  & RingProps
  & FocusVisibleProps
  & ItemsProps
  & JustifyProps
  & FlexDirectionProps
  & WrapProps
  & DisplayProps
  & PositionProps
  & OverflowProps
  & BreakpointProps
  & HideProps
  & ResponsiveProps
  & TransparentProps
  & BlurProps
  & PointerEventsProps
  & CursorProps
  & TransitionProps
  & WhitespaceProps
  & ObjectFitProps
  & ListStyleProps
  & WidthProps
  & TruncateProps
  & OrientationProps
  & HeightProps
  & LetterSpacingProps;

/** One slot per renderer, named after its file: MdBlockquote reads `mdBlockquote`. */
export interface MdRendererTheme {
  // Layout (Card / Col)
  mdBlockquote?: SlotPropsOf<CardProps>;
  mdFence?: SlotPropsOf<CardProps>;
  mdError?: SlotPropsOf<CardProps>;
  mdDocument?: SlotPropsOf<ColProps>;
  mdCode?: SlotPropsOf<CodeProps>;
  // Typography
  mdEm?: FixedSlotPropsOf<TypographyProps>;
  mdStrong?: FixedSlotPropsOf<TypographyProps>;
  mdS?: FixedSlotPropsOf<TypographyProps>;
  mdParagraph?: FixedSlotPropsOf<TypographyProps>;
  /** An error inside a paragraph, a heading or a link, apart from the `mdError` card. */
  mdErrorInline?: FixedSlotPropsOf<TypographyProps>;
  mdHeading?: FixedSlotPropsOf<TitleProps>;
  mdItem?: SlotPropsOf<ListItemProps>;
  // Other VaneUI primitives
  mdLink?: SlotPropsOf<LinkProps>;
  mdList?: SlotPropsOf<ListProps>;
  mdHr?: SlotPropsOf<DividerProps>;
  mdImage?: SlotPropsOf<ImgProps>;
  // Table family (Table / Thead / Tbody / Tr / Th / Td)
  mdTable?: SlotPropsOf<TableProps>;
  mdThead?: SlotPropsOf<TheadProps>;
  mdTbody?: SlotPropsOf<TbodyProps>;
  mdTr?: SlotPropsOf<TrProps>;
  mdTh?: SlotPropsOf<ThProps>;
  mdTd?: SlotPropsOf<TdProps>;
  // Accepted but unused by default: text renders as text, and the others as plain HTML
  mdText?: FixedSlotPropsOf<TypographyProps>;
  mdInline?: MdRendererProps;
  mdHardbreak?: MdRendererProps;
  mdSoftbreak?: MdRendererProps;
}

/** The package's look. Override it with `<Md rendererTheme>`. */
export const defaultRendererTheme: MdRendererTheme = {
  // The stylesheet spaces the blocks.
  mdDocument: { noGap: true },
  mdBlockquote: { secondary: true, borderStart: true },
  // Code's own `break-word` would let a long token widen the paragraph, so the paragraph's `anywhere` applies.
  mdCode: { secondary: true, whitespaceNormal: true, breakWords: false },
  mdEm: { italic: true },
  mdStrong: { fontBold: true },
  mdS: { lineThrough: true },
  mdError: { danger: true },
  mdErrorInline: { danger: true },
};

/** A key a consumer sets drops the default keys of its group, or both would reach the component. */
const MUTUALLY_EXCLUSIVE_GROUPS: readonly (readonly string[])[] = Object.values(
  ComponentKeys,
) as readonly (readonly string[])[];

function mergeRendererProps(
  defaults: Record<string, unknown> | undefined,
  user: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!user) return defaults ?? {};
  if (!defaults) return user;

  let cleaned: Record<string, unknown> = defaults;
  for (const group of MUTUALLY_EXCLUSIVE_GROUPS) {
    if (group.some((k) => Boolean(user[k]))) {
      cleaned = { ...cleaned };
      for (const k of group) delete cleaned[k];
    }
  }
  return { ...cleaned, ...user };
}

/** Merges a rendererTheme over the defaults, slot by slot. */
export function mergeRendererTheme(
  defaults: MdRendererTheme,
  user: MdRendererTheme | undefined,
): MdRendererTheme {
  if (!user) return defaults;
  const result = { ...defaults } as Record<string, unknown>;
  const defaultsAsRecord = defaults as Record<string, unknown>;
  const userAsRecord = user as Record<string, unknown>;
  for (const key of Object.keys(user)) {
    result[key] = mergeRendererProps(
      defaultsAsRecord[key] as Record<string, unknown> | undefined,
      userAsRecord[key] as Record<string, unknown> | undefined,
    );
  }
  return result as MdRendererTheme;
}
