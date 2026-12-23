import { mdiAlertBoxOutline } from '@mdi/js';
import { css, html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import {
  FLEX_ALIGN,
  horizontalAlignField,
  isHorizontalAlign,
  validateHorizontalAlign,
  type HorizontalAlign,
} from '../utils/align';
import {
  cssFontWeight,
  cssSize,
  fontWeightSelector,
  isCssColor,
  isCssSize,
  isFontWeight,
  type CssSize,
  type FontWeight,
} from '../utils/css';
import {
  chooseField,
  formSection,
  hasChooseSelector,
  numberedChoice,
} from '../utils/form-sections';
import {
  isSolidSurface,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import {
  asText,
  hasVaPlaceholders,
  hasVarPlaceholders,
  resolvePlaceholdersDetailed,
} from '../viewassist/placeholders';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

/**
 * `full`: a row (icon in the left 30%, divider, text), for a wide box. `panel`: stacked for a
 * narrow column (icon on top, a horizontal divider, the text below).
 */
export const ALERT_LAYOUTS = ['full', 'panel'] as const;
export type AlertLayout = (typeof ALERT_LAYOUTS)[number];

export interface AlertWidgetConfig extends WidgetConfig {
  type: 'alert';
  layout?: AlertLayout;
  /** An `mdi:` style icon; `{var:...}` / `{va:...}` allowed. */
  icon?: string;
  /**
   * The icon's colour: any CSS colour (name, hex, `rgb()`, `hsl()`, `var(--primary-color)`),
   * used as written; unset is the text colour. `{var:...}` / `{va:...}` allowed.
   */
  icon_color?: string;
  /** The header's colour, as `icon_color`; unset is the theme's text colour. */
  header_color?: string;
  /** The lines' colour, as `icon_color`; unset is the theme's secondary text colour. */
  lines_color?: string;
  /** A line between the icon and the text. */
  show_divider?: boolean;
  /** The heading, larger and bold, above the lines; `{var:...}` / `{va:...}` allowed. */
  header?: string | number | boolean;
  /**
   * The text under the header, one entry per line. Each entry (or the whole option, for a
   * variable holding a list) may be a `{var:...}` / `{va:...}` placeholder.
   */
  lines?: unknown;
  /** Where the text sits across its area; unset is the mode's own (`defaultAlertAlign()`). */
  align?: HorizontalAlign;
  /** 0-100: how see-through the background (the theme's card background) is. */
  transparency?: number;
  header_font_size?: CssSize;
  header_font_weight?: FontWeight;
  text_font_size?: CssSize;
  text_font_weight?: FontWeight;
}

const SIZE_FIELDS = ['header_font_size', 'text_font_size'] as const;
const WEIGHT_FIELDS = ['header_font_weight', 'text_font_weight'] as const;

/**
 * The icon while `icon` is unset. Not in `defaults`, so the editor's icon picker shows it as its
 * placeholder and the placeholder text box starts empty; '' (YAML) means no icon.
 */
export const DEFAULT_ALERT_ICON = 'mdi:alert-circle-outline';

/**
 * Colour options: any CSS colour used as written (validated by setConfig unless it holds a
 * placeholder, which is checked at render and ignored if invalid); unset is the theme's.
 */
export const ALERT_COLOR_OPTIONS = ['icon_color', 'header_color', 'lines_color'] as const;
export type AlertColorOption = (typeof ALERT_COLOR_OPTIONS)[number];

/** How the editor edits the icon: HA's icon picker, or a placeholder in a text box. */
type IconSource = 'builtin' | 'placeholder';

/** The icon is edited as a placeholder when it holds one, else with the icon picker. */
export const alertIconSource = (icon: unknown): IconSource =>
  hasVaPlaceholders(icon) || hasVarPlaceholders(icon) ? 'placeholder' : 'builtin';

const DEFAULTS: Partial<AlertWidgetConfig> = {
  layout: 'full',
  show_divider: true,
  transparency: 0,
};

export const defaultAlertAlign = (layout: AlertLayout | undefined): HorizontalAlign =>
  layout === 'panel' ? 'center' : 'left';

const layoutOf = (config: AlertWidgetConfig): AlertLayout =>
  config.layout === 'panel' ? 'panel' : 'full';

/**
 * The lines as text: a list, or one value (e.g. a variable holding a single string). Empty
 * entries are skipped: the editor's list adds a row as '' before it is typed in.
 */
export function alertLines(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value])
    .filter((line) => line !== undefined && line !== null && line !== '')
    .map(asText);
}

/** The header as text, or undefined when it has none (unset, empty or a missing value). */
export function alertHeader(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = asText(value).trim();
  return text || undefined;
}

/**
 * The text's height in em of the header: the header's line (1.2), then (after a 0.25 gap when
 * there is a header) each line (TEXT_SCALE × its 1.25 line height). The auto sizes divide the
 * height left for the text by it, so every line fits; without a header the lines grow to fill.
 */
const TEXT_SCALE = 0.6;
export function alertTextHeightEm(header: boolean, lines: number): number {
  const body = lines * TEXT_SCALE * 1.25;
  if (!header) return lines ? Math.round(body * 100) / 100 : 1.2;
  return lines ? Math.round((1.2 + 0.25 + body) * 100) / 100 : 1.2;
}

/**
 * An alert: an icon, an optional divider, a bold header and lines of text, always on a surface
 * (the theme's card background, as the other widgets' panels), so it follows the theme, dark
 * mode and night mode.
 * Card variables in its options are filled by the card; `{va:...}` is filled here, from the live
 * device status.
 */
class AlertWidget extends VAWidget<AlertWidgetConfig> {
  private _content(): {
    icon?: string;
    colors: Partial<Record<AlertColorOption, string>>;
    header?: string;
    lines: string[];
  } {
    const config = this.config as Record<string, unknown>;
    const options: Record<string, unknown> = {
      icon: config.icon ?? DEFAULT_ALERT_ICON,
      header: config.header,
      lines: config.lines,
    };
    for (const name of ALERT_COLOR_OPTIONS) options[name] = config[name];
    let values = options;
    if (Object.values(options).some(hasVaPlaceholders)) {
      values = resolvePlaceholdersDetailed(options, { va: this.va }).config;
      // A whole `{va:...}` icon with no value falls back to the default, as a missing variable.
      if (!('icon' in values)) values.icon = DEFAULT_ALERT_ICON;
    }
    const colors: Partial<Record<AlertColorOption, string>> = {};
    for (const name of ALERT_COLOR_OPTIONS) {
      const color = values[name];
      const value = typeof color === 'string' ? color.trim() : '';
      // A `{va:...}` value isn't validated by setConfig: an invalid one is ignored here.
      if (isCssColor(value)) colors[name] = value;
    }
    const { icon } = values;
    return {
      icon: typeof icon === 'string' && icon.trim() ? icon.trim() : undefined,
      colors,
      header: alertHeader(values.header),
      lines: alertLines(values.lines),
    };
  }

  protected override willUpdate(): void {
    // The host's fallback ratio follows the mode.
    this.dataset.layout = layoutOf(this.config);
  }

  protected override render() {
    const config = this.config;
    const layout = layoutOf(config);
    const { icon, colors, header, lines } = this._content();
    const align = isHorizontalAlign(config.align) ? config.align : defaultAlertAlign(layout);
    const empty = header === undefined && !lines.length;

    return html`
      <div
        class="alert surface ${layout} ${icon ? 'has-icon' : ''} ${
          isSolidSurface(config.transparency) ? 'solid' : ''
        }"
        style=${styleMap({
          '--surface-background': surfaceBackground(config.transparency),
          '--alert-icon-color': colors.icon_color,
          '--alert-header-color': colors.header_color,
          '--alert-lines-color': colors.lines_color,
          '--alert-text-em': String(alertTextHeightEm(header !== undefined, lines.length)),
          '--alert-align': FLEX_ALIGN[align],
          '--alert-text-align': align,
          '--alert-header-size': cssSize(config.header_font_size),
          '--alert-text-size': cssSize(config.text_font_size),
          '--alert-header-weight': cssFontWeight(config.header_font_weight),
          '--alert-text-weight': cssFontWeight(config.text_font_weight),
        })}
      >
        ${icon ? html`<div class="icon"><ha-icon .icon=${icon}></ha-icon></div>` : nothing}
        ${icon && config.show_divider ? html`<div class="divider"></div>` : nothing}
        <div class="text">
          ${
            empty
              ? this.preview
                ? html`<div class="line hint">${localize(this.hass, 'widgets.alert.empty')}</div>`
                : nothing
              : html`${
                  header === undefined
                    ? nothing
                    : html`<div class="header" role="heading" aria-level="2">${header}</div>`
                }
                ${lines.map((line) => html`<div class="line">${line}</div>`)}`
          }
        </div>
      </div>
    `;
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    css`
      /*
       * Sized to its box (a size container) both ways. Without a given height (masonry, editor
       * preview) the host takes a ratio, capped at the height available.
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-alert-aspect-ratio, 16 / 9);
        max-height: 100%;
      }
      :host([data-layout='panel']) {
        aspect-ratio: var(--va-alert-aspect-ratio, 3 / 4);
      }
      /*
       * The same space (--alert-pad) between the box's edge and the icon, either side of the
       * divider and round the text. On the surface (--surface-background, from transparency).
       */
      .alert {
        --alert-pad: var(--va-alert-padding, min(4cqw, 8cqh));
        box-sizing: border-box;
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        overflow: var(--va-item-overflow, hidden);
        display: flex;
        gap: var(--alert-pad);
        padding: var(--alert-pad);
        background: var(--va-alert-background-color, var(--surface-background));
        color: var(--va-alert-text-color, var(--primary-text-color));
      }
      .icon {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--alert-icon-color, var(--va-alert-icon-color, currentColor));
      }
      ha-icon {
        display: flex;
        --mdc-icon-size: var(--alert-icon-size);
      }
      .divider {
        flex: none;
        border-radius: 1px;
        background: var(
          --va-alert-divider-color,
          color-mix(in srgb, currentColor 40%, transparent)
        );
      }
      .text {
        flex: 1 1 auto;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: var(--alert-align);
        text-align: var(--alert-text-align);
      }
      /*
       * Auto sizes: the header as large as fits the text's height (--alert-text-em lines, see
       * alertTextHeightEm()) and a share of the width, capped so one short line isn't huge; the
       * other lines TEXT_SCALE (0.6) of it. A set header size scales the lines too.
       */
      .header,
      .line {
        max-width: 100%;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .header {
        font-size: var(--alert-header-size, var(--alert-auto-size));
        font-weight: var(
          --alert-header-weight,
          var(--va-alert-header-font-weight, var(--ha-font-weight-bold, 700))
        );
        line-height: 1.2;
        color: var(--alert-header-color, var(--va-alert-text-color, var(--primary-text-color)));
      }
      .line {
        font-size: var(
          --alert-text-size,
          calc(var(--alert-header-size, var(--alert-auto-size)) * 0.6)
        );
        font-weight: var(--alert-text-weight, var(--va-alert-text-font-weight, normal));
        line-height: 1.25;
        min-height: 1.25em;
        color: var(
          --alert-lines-color,
          var(--va-alert-secondary-text-color, var(--secondary-text-color))
        );
      }
      .header + .line {
        margin-top: calc(var(--alert-header-size, var(--alert-auto-size)) * 0.25);
      }
      .hint {
        font-size: max(14px, 4cqmin);
        font-style: italic;
      }

      /*
       * Full: a row. The icon fills the left 30% (less the space to the edge and to the divider);
       * the text gets the height inside the padding (budget ~84cqh) and ~60cqw.
       */
      .full {
        flex-direction: row;
        --alert-icon-size: min(30cqw - 2 * var(--alert-pad), 100cqh - 2 * var(--alert-pad));
        --alert-auto-size: max(
          16px,
          min(var(--va-alert-header-font-size, 7cqw), 84cqh / var(--alert-text-em), 30cqh)
        );
      }
      .full .icon {
        width: calc(30cqw - 2 * var(--alert-pad));
      }
      .full .divider {
        width: var(--va-alert-divider-width, max(2px, 0.4cqw));
        align-self: stretch;
      }

      /*
       * Panel: stacked for a narrow column. Icon across the top (30% of the height), a horizontal
       * divider, the text below (budget ~55cqh of height, the full width).
       */
      .panel {
        flex-direction: column;
        --alert-icon-size: min(100cqw - 2 * var(--alert-pad), 30cqh - var(--alert-pad));
        --alert-auto-size: max(
          16px,
          min(var(--va-alert-header-font-size, 11cqw), 55cqh / var(--alert-text-em), 14cqh)
        );
      }
      .panel .icon {
        height: calc(30cqh - var(--alert-pad));
      }
      .panel .divider {
        height: var(--va-alert-divider-width, max(2px, 0.4cqh));
        align-self: stretch;
      }
    `,
  ];
}

export const alertWidget = defineWidget<AlertWidgetConfig>(
  {
    type: 'alert',
    element: 'va-card-widget-alert',
    icon: mdiAlertBoxOutline,
    defaults: DEFAULTS,
    stub: { type: 'alert' },
    describe: (t, config) => {
      const title = alertHeader(config.header) ?? alertLines(config.lines)[0];
      return [title || t('name'), t(`options.layout.${layoutOf(config)}`)].join(' · ');
    },
    normalize(config) {
      const next = { ...config };
      if (next.align === defaultAlertAlign(next.layout)) delete next.align;
      if (next.icon === DEFAULT_ALERT_ICON) delete next.icon;
      // Empty rows are kept: HA's list editor adds a row as '' and would lose it if dropped
      // here (rendering skips them). Only a list with no rows at all is removed.
      if (Array.isArray(next.lines) && next.lines.length === 0) delete next.lines;
      return next;
    },
    validate(config) {
      if (config.layout !== undefined && !ALERT_LAYOUTS.includes(config.layout)) {
        throw new Error(`alert: layout must be one of ${ALERT_LAYOUTS.join(', ')}`);
      }
      if (config.icon !== undefined && typeof config.icon !== 'string') {
        throw new Error('alert: icon must be text, e.g. mdi:alert');
      }
      for (const name of ALERT_COLOR_OPTIONS) {
        const color: unknown = config[name];
        if (
          color !== undefined &&
          color !== '' &&
          !hasVaPlaceholders(color) &&
          !isCssColor(color)
        ) {
          throw new Error(
            `alert: ${name} must be a CSS colour, e.g. red, #ff0000 or rgb(255, 0, 0)`,
          );
        }
      }
      if (config.show_divider !== undefined && typeof config.show_divider !== 'boolean') {
        throw new Error('alert: show_divider must be true or false');
      }
      const isLine = (value: unknown) =>
        typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
      if (config.header !== undefined && !isLine(config.header)) {
        throw new Error('alert: header must be text');
      }
      const lines: unknown = config.lines;
      if (lines !== undefined && !isLine(lines) && !(Array.isArray(lines) && lines.every(isLine))) {
        throw new Error('alert: lines must be a list of text');
      }
      validateHorizontalAlign(config.align, 'alert');
      validateTransparency('alert', config.transparency);
      for (const field of SIZE_FIELDS) {
        const value = config[field];
        if (value !== undefined && value !== '' && !isCssSize(value)) {
          throw new Error(`alert: ${field} must be a number (px) or a size such as 2rem or 8cqi`);
        }
      }
      for (const field of WEIGHT_FIELDS) {
        const value: unknown = config[field];
        if (value !== undefined && value !== '' && !isFontWeight(value)) {
          throw new Error(`alert: ${field} must be one of thin, light, regular, medium, bold, ...`);
        }
      }
    },
    schema: (t, config, common, hass) => {
      const iconPicker = { icon: { placeholder: DEFAULT_ALERT_ICON } };
      return [
        formSection('layout', [
          { ...horizontalAlignField(common), default: defaultAlertAlign(config.layout) },
        ]),
        formSection('style', [
          // The `layout` option, shown as "Mode".
          numberedChoice(
            'layout',
            ALERT_LAYOUTS.map((value) => ({ value, label: t(`options.layout.${value}`) })),
          ),
          { name: 'transparency', selector: transparencySelector },
          {
            name: '',
            type: 'grid' as const,
            schema: [
              { name: 'header_font_size', selector: { text: {} } },
              { name: 'header_font_weight', selector: fontWeightSelector(common) },
            ],
          },
          {
            name: '',
            type: 'grid' as const,
            schema: [
              { name: 'text_font_size', selector: { text: {} } },
              { name: 'text_font_weight', selector: fontWeightSelector(common) },
            ],
          },
        ]),
        formSection('settings', [
          // HA's choose selector (2026.1+): the icon picker or a placeholder text box. Older HA
          // gets the picker, which also takes a typed placeholder.
          hasChooseSelector(hass)
            ? chooseField(
                'icon',
                { builtin: iconPicker, placeholder: { text: {} } },
                { active: alertIconSource(config.icon), translationKey: 'selector.icon' },
              )
            : { name: 'icon', selector: iconPicker },
          { name: 'icon_color', selector: { text: {} } },
          { name: 'show_divider', selector: { boolean: {} } },
          { name: 'header', selector: { text: {} } },
          { name: 'header_color', selector: { text: {} } },
          { name: 'lines', selector: { text: { multiple: true } } },
          { name: 'lines_color', selector: { text: {} } },
        ]),
      ];
    },
  },
  AlertWidget,
);
