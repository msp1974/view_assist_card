import {
  mdiArrowExpandAll,
  mdiFitToPageOutline,
  mdiImageMultipleOutline,
  mdiImageOffOutline,
  mdiImageOutline,
  mdiPalette,
} from '@mdi/js';
import { html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { hexToRgb, normalizeBackground, rgbToHex } from '../background/config';
import {
  BACKGROUND_DEFAULTS,
  BACKGROUND_FITS,
  BACKGROUND_SOURCES,
  MAX_DIM,
  type BackgroundConfig,
  type BackgroundFit,
  type BackgroundSource,
} from '../background/types';
import { localize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { groupStyles } from './groups';
import './icon-radio';
import { editorStyles } from './styles';

const SOURCE_ICONS: Record<BackgroundSource, string> = {
  view_assist: mdiImageMultipleOutline,
  image: mdiImageOutline,
  color: mdiPalette,
  none: mdiImageOffOutline,
};

/** The colour a newly chosen colour background starts with. */
const DEFAULT_COLOR = '#000000';

const FIT_ICONS: Record<BackgroundFit, string> = {
  cover: mdiArrowExpandAll,
  contain: mdiFitToPageOutline,
};

declare global {
  interface HASSDomEvents {
    'background-changed': { background: BackgroundConfig | undefined };
  }
}

/**
 * Background options (the Background page, in Source and Appearance panels): source (View Assist /
 * custom image / colour / none), image URL or colour (HA's colour picker), fit and dim.
 */
export class BackgroundEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** Raw config value (object or shorthand string). */
  @property({ attribute: false }) public background?: BackgroundConfig | string;

  protected override render() {
    if (!this.hass) return nothing;
    let data: BackgroundConfig;
    try {
      data = { ...BACKGROUND_DEFAULTS, ...normalizeBackground(this.background) };
    } catch {
      data = { ...BACKGROUND_DEFAULTS };
    }
    // Panels like the rest of the editor, one control per line: where the image comes from,
    // then how it's shown (not for none).
    const form = (schema: HaFormSchema[]) => html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema}
        .computeLabel=${(field: HaFormSchema) => this._t(`fields.${field.name}`)}
        .computeHelper=${(field: HaFormSchema) =>
          tryLocalize(this.hass, `editor.background.helpers.${field.name}`)}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
    return html`
      <div class="group" id="group-source">
        <div class="group-title">${this._t('sections.source')}</div>
        <va-card-icon-radio
          data-name="source"
          .label=${this._t('fields.source')}
          .options=${BACKGROUND_SOURCES.map((value) => ({
            value,
            label: this._t(`tiles.source.${value}`),
            icon: SOURCE_ICONS[value],
          }))}
          .value=${data.source}
          @icon-radio-changed=${(ev: CustomEvent<{ value: string }>) => {
            ev.stopPropagation();
            this._setValue({ ...data, source: ev.detail.value as BackgroundSource });
          }}
        ></va-card-icon-radio>
        ${data.source === 'image' ? form(this._imageSchema()) : nothing}
        ${data.source === 'color' ? this._renderColor(data) : nothing}
      </div>
      ${
        data.source === 'none' || data.source === 'color'
          ? nothing
          : html`<div class="group" id="group-appearance">
              <div class="group-title">${this._t('sections.appearance')}</div>
              <va-card-icon-radio
                data-name="fit"
                .label=${this._t('fields.fit')}
                .options=${BACKGROUND_FITS.map((value) => ({
                  value,
                  label: this._t(`tiles.fit.${value}`),
                  icon: FIT_ICONS[value],
                }))}
                .value=${data.fit}
                @icon-radio-changed=${(ev: CustomEvent<{ value: string }>) => {
                  ev.stopPropagation();
                  this._setValue({ ...data, fit: ev.detail.value as BackgroundFit });
                }}
              ></va-card-icon-radio>
              ${form(this._appearanceSchema())}
            </div>`
      }
    `;
  }

  private _t(key: string): string {
    return localize(this.hass, `editor.background.${key}`);
  }

  /** HA's colour picker (`color_rgb` selector, an [r, g, b] value); saved as hex. */
  private _renderColor(data: BackgroundConfig) {
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ color: hexToRgb(data.color) ?? hexToRgb(DEFAULT_COLOR) }}
        .schema=${[{ name: 'color', required: true, selector: { color_rgb: {} } }]}
        .computeLabel=${() => this._t('fields.color')}
        @value-changed=${(ev: CustomEvent<{ value: { color?: number[] } }>) => {
          ev.stopPropagation();
          const rgb = ev.detail.value.color;
          if (Array.isArray(rgb) && rgb.length >= 3)
            this._setValue({ ...data, color: rgbToHex(rgb) });
        }}
      ></ha-form>
    `;
  }

  private _imageSchema(): HaFormSchema[] {
    return [{ name: 'image', required: true, selector: { text: { type: 'url' } } }];
  }

  private _appearanceSchema(): HaFormSchema[] {
    return [
      {
        name: 'dim',
        selector: {
          number: { min: 0, max: MAX_DIM, step: 5, mode: 'slider', unit_of_measurement: '%' },
        },
      },
    ];
  }

  private _valueChanged(ev: CustomEvent<{ value: BackgroundConfig }>): void {
    ev.stopPropagation();
    this._setValue(ev.detail.value);
  }

  private _setValue(next: BackgroundConfig): void {
    const value = { ...next };
    // Options that don't apply to the chosen source are dropped.
    if (value.source !== 'image') delete value.image;
    if (value.source === 'color') value.color ??= DEFAULT_COLOR;
    else delete value.color;
    if (value.source === 'none' || value.source === 'color') {
      delete value.fit;
      delete value.dim;
    }
    const background = stripDefaults(value, BACKGROUND_DEFAULTS);
    fireEvent(this, 'background-changed', {
      background: Object.keys(background).length ? background : undefined,
    });
  }

  static override styles = [editorStyles, groupStyles];
}

safeDefine('va-card-background-editor', BackgroundEditor);
