import { mdiFormatAlignCenter, mdiFormatAlignLeft, mdiFormatAlignRight } from '@mdi/js';
import type { Translate } from '../localize/localize';
import { iconChoice } from './form-sections';

/** A widget's horizontal alignment option (`align`): where its content sits across its box. */
export const HORIZONTAL_ALIGNS = ['left', 'center', 'right'] as const;
export type HorizontalAlign = (typeof HORIZONTAL_ALIGNS)[number];

const ALIGN_ICONS: Record<HorizontalAlign, string> = {
  left: mdiFormatAlignLeft,
  center: mdiFormatAlignCenter,
  right: mdiFormatAlignRight,
};

/** Flex position for each alignment (for content stacked in a flex column). */
export const FLEX_ALIGN: Record<HorizontalAlign, string> = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
};

export const isHorizontalAlign = (value: unknown): value is HorizontalAlign =>
  HORIZONTAL_ALIGNS.includes(value as HorizontalAlign);

/**
 * The `align` field as icon tiles (labels from `common.align.*`). Put it in
 * `formSection('layout', ...)`, so it shows in the Layout and Positioning panel.
 */
export function horizontalAlignField(common: Translate) {
  return iconChoice(
    'align',
    HORIZONTAL_ALIGNS.map((value) => ({
      value,
      label: common(`align.${value}`),
      icon: ALIGN_ICONS[value],
    })),
  );
}

/** Throws `"<where>: align must be ..."` for an unknown alignment. */
export function validateHorizontalAlign(value: unknown, where: string): void {
  if (value !== undefined && !isHorizontalAlign(value)) {
    throw new Error(`${where}: align must be one of ${HORIZONTAL_ALIGNS.join(', ')}`);
  }
}
