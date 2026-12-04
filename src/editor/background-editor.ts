import { html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { normalizeBackground } from '../background/config';
import {
  BACKGROUND_DEFAULTS,
  BACKGROUND_FITS,
  BACKGROUND_SOURCES,
  MAX_DIM,
  type BackgroundConfig,
} from '../background/types';
import { localize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { editorStyles } from './styles';

declare global {
  interface HASSDomEvents {
    'background-changed': { background: BackgroundConfig | undefined };
  }
}

/** Background options (Card tab): source (View Assist / custom image / none), image URL, fit and dim. */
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
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${this._schema(data)}
        .computeLabel=${(schema: HaFormSchema) => this._t(`fields.${schema.name}`)}
        .computeHelper=${(schema: HaFormSchema) =>
          tryLocalize(this.hass, `editor.background.helpers.${schema.name}`)}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
  }

  private _t(key: string): string {
    return localize(this.hass, `editor.background.${key}`);
  }

  private _options(field: string, values: readonly string[]) {
    return values.map((value) => ({ value, label: this._t(`options.${field}.${value}`) }));
  }

  private _schema(data: BackgroundConfig): HaFormSchema[] {
    return [
      {
        name: 'source',
        selector: {
          select: { mode: 'list', options: this._options('source', BACKGROUND_SOURCES) },
        },
      },
      ...(data.source === 'image'
        ? [{ name: 'image', required: true, selector: { text: { type: 'url' } } }]
        : []),
      ...(data.source !== 'none'
        ? [
            {
              name: '',
              type: 'grid' as const,
              schema: [
                {
                  name: 'fit',
                  selector: {
                    select: { mode: 'dropdown', options: this._options('fit', BACKGROUND_FITS) },
                  },
                },
                {
                  name: 'dim',
                  selector: {
                    number: {
                      min: 0,
                      max: MAX_DIM,
                      step: 5,
                      mode: 'slider',
                      unit_of_measurement: '%',
                    },
                  },
                },
              ],
            },
          ]
        : []),
    ];
  }

  private _valueChanged(ev: CustomEvent<{ value: BackgroundConfig }>): void {
    ev.stopPropagation();
    const value = { ...ev.detail.value };
    // Options that don't apply to the chosen source are dropped.
    if (value.source !== 'image') delete value.image;
    if (value.source === 'none') {
      delete value.fit;
      delete value.dim;
    }
    const background = stripDefaults(value, BACKGROUND_DEFAULTS);
    fireEvent(this, 'background-changed', {
      background: Object.keys(background).length ? background : undefined,
    });
  }

  static override styles = editorStyles;
}

safeDefine('va-card-background-editor', BackgroundEditor);
