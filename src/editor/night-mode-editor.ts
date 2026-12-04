import { html, LitElement, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { localize, tryLocalize } from '../localize/localize';
import {
  MAX_NIGHT_BRIGHTNESS,
  MIN_NIGHT_BRIGHTNESS,
  NIGHT_MODE_DEFAULTS,
  type NightModeConfig,
} from '../night-mode';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import { editorStyles } from './styles';

declare global {
  interface HASSDomEvents {
    'night-mode-changed': { nightMode: NightModeConfig | undefined };
  }
}

/** Night mode options, shown in the Background tab under the background options. */
export class NightModeEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public nightMode?: NightModeConfig;

  protected override render() {
    if (!this.hass) return nothing;
    const data = { ...NIGHT_MODE_DEFAULTS, ...this.nightMode };
    const schema: HaFormSchema[] = [
      { name: 'enabled', selector: { boolean: {} } },
      ...(data.enabled
        ? [
            {
              name: 'brightness',
              selector: {
                number: {
                  min: MIN_NIGHT_BRIGHTNESS,
                  max: MAX_NIGHT_BRIGHTNESS,
                  step: 5,
                  mode: 'slider' as const,
                  unit_of_measurement: '%',
                },
              },
            },
          ]
        : []),
    ];
    return html`
      <div class="section-title">${localize(this.hass, 'editor.night_mode.title')}</div>
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${schema}
        .computeLabel=${(s: HaFormSchema) =>
          localize(this.hass, `editor.night_mode.fields.${s.name}`)}
        .computeHelper=${(s: HaFormSchema) =>
          tryLocalize(this.hass, `editor.night_mode.helpers.${s.name}`)}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
  }

  private _valueChanged(ev: CustomEvent<{ value: NightModeConfig }>): void {
    ev.stopPropagation();
    const value = { ...ev.detail.value };
    // Brightness doesn't apply while night mode is off.
    if (value.enabled === false) delete value.brightness;
    const nightMode = stripDefaults(value, NIGHT_MODE_DEFAULTS);
    fireEvent(this, 'night-mode-changed', {
      nightMode: Object.keys(nightMode).length ? nightMode : undefined,
    });
  }

  static override styles = editorStyles;
}

safeDefine('va-card-night-mode-editor', NightModeEditor);
