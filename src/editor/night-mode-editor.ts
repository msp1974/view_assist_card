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
import { groupStyles } from './groups';
import { editorStyles } from './styles';

declare global {
  interface HASSDomEvents {
    'night-mode-changed': { nightMode: NightModeConfig | undefined };
  }
}

/** Night mode options (the editor's Night mode page, which shows the title). */
export class NightModeEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public nightMode?: NightModeConfig;

  protected override render() {
    if (!this.hass) return nothing;
    const data = { brightness: this.nightMode?.brightness ?? NIGHT_MODE_DEFAULTS.brightness };
    const schema: HaFormSchema[] = [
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
    ];
    return html`
      <div class="group" id="group-night-mode">
        <div class="group-title">${localize(this.hass, 'editor.night_mode.title')}</div>
        <div class="group-help">${localize(this.hass, 'editor.night_mode.help')}</div>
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
      </div>
    `;
  }

  private _valueChanged(ev: CustomEvent<{ value: NightModeConfig }>): void {
    ev.stopPropagation();
    // Only the brightness is kept (an older `enabled` key is dropped).
    const nightMode = stripDefaults(
      { brightness: ev.detail.value.brightness },
      NIGHT_MODE_DEFAULTS,
    );
    fireEvent(this, 'night-mode-changed', {
      nightMode: Object.keys(nightMode).length ? nightMode : undefined,
    });
  }

  static override styles = [editorStyles, groupStyles];
}

safeDefine('va-card-night-mode-editor', NightModeEditor);
