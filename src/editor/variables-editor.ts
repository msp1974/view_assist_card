import { mdiChevronDown, mdiChevronRight, mdiDeleteOutline, mdiPlus } from '@mdi/js';
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import {
  isTemplate,
  VARIABLE_NAME,
  type CardVariablesConfig,
  type CardVariableValue,
} from '../variables/config';
import { VariablesController } from '../variables/controller';
import { ViewAssistController } from '../viewassist/controller';
import './confirm-dialog';
import type { ConfirmDialog } from './confirm-dialog';
import { groupStyles } from './groups';
import { editorStyles } from './styles';

declare global {
  interface HASSDomEvents {
    'variables-changed': { variables: CardVariablesConfig | undefined };
  }
}

interface Row {
  name: string;
  value: CardVariableValue;
}

/** The variables whose live value is collapsed (a per-browser preference). */
export const COLLAPSED_KEY = 'view-assist-card:variables-collapsed';

function loadCollapsed(): Set<string> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter((n) => typeof n === 'string') : []);
  } catch {
    return new Set();
  }
}

/** How long typing pauses before the preview renders the new value. */
export const PREVIEW_DELAY_MS = 500;

const SCHEMA: HaFormSchema[] = [
  { name: 'name', selector: { text: {} } },
  { name: 'value', selector: { template: {} } },
];

/**
 * The Variables page: one panel per variable (its name, and its value in HA's template editor,
 * since a value may be a template), plus "Add variable". The rows are a local draft: while a
 * name is invalid or repeated, it shows an error and nothing is saved, as for an alternate's name.
 *
 * Each variable shows its current value, rendered live by its own `VariablesController` (as the
 * card does, with this device's View Assist values), or its template error.
 */
export class VariablesEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public variables?: CardVariablesConfig;

  @state() private _rows: Row[] = [];

  /** What this editor last saved, so its own change coming back doesn't reset the draft. */
  private _saved?: string;

  @query('va-card-confirm-dialog') private _confirm?: ConfirmDialog;

  private _va = new ViewAssistController(this);

  private _preview = new VariablesController(this, { quiet: true });

  /** The variables the preview renders: the draft's valid rows, after typing pauses. */
  private _previewConfig?: CardVariablesConfig;

  private _previewTimer?: number;

  /** Variables with their live value collapsed: not shown, and templates not rendered. */
  @state() private _collapsed = loadCollapsed();

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this._previewTimer);
    this._previewTimer = undefined;
  }

  private _t(key: string, values?: Record<string, string | number>): string {
    return localize(this.hass, `editor.variables.${key}`, values);
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    if (changedProps.has('variables') && JSON.stringify(this.variables ?? {}) !== this._saved) {
      this._rows = Object.entries(this.variables ?? {}).map(([name, value]) => ({ name, value }));
      this._saved = JSON.stringify(this.variables ?? {});
      this._previewConfig = this._validRows();
    }
    this._preview.update(this._previewed(), this.hass, this._va.status);
  }

  /** The rows whose names can be used (the first of a repeated name). */
  private _validRows(): CardVariablesConfig {
    return Object.fromEntries(
      this._rows.filter((_, index) => !this._error(index)).map((row) => [row.name, row.value]),
    );
  }

  /**
   * What the preview renders: plain values always (templates use them by name), templates only
   * while their live value is shown, so collapsed ones cost Home Assistant nothing.
   */
  private _previewed(): CardVariablesConfig | undefined {
    if (!this._previewConfig) return undefined;
    return Object.fromEntries(
      Object.entries(this._previewConfig).filter(
        ([name, value]) => !isTemplate(value) || !this._collapsed.has(name),
      ),
    );
  }

  private _toggle(name: string): void {
    const collapsed = new Set(this._collapsed);
    if (collapsed.has(name)) collapsed.delete(name);
    else collapsed.add(name);
    this._collapsed = collapsed;
    try {
      window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
    } catch {
      // Storage unavailable: the choice lasts while the editor is open.
    }
  }

  /** The live value, under a toggle that collapses it. */
  private _renderPreview(row: Row) {
    const expanded = !this._collapsed.has(row.name);
    return html`
      <div class="preview">
        <button
          class="preview-toggle"
          aria-expanded=${expanded ? 'true' : 'false'}
          @click=${() => this._toggle(row.name)}
        >
          <ha-svg-icon .path=${expanded ? mdiChevronDown : mdiChevronRight}></ha-svg-icon>
          ${this._t('preview.title')}
        </button>
        ${expanded ? this._renderResult(row) : nothing}
      </div>
    `;
  }

  private _schedulePreview(): void {
    window.clearTimeout(this._previewTimer);
    this._previewTimer = window.setTimeout(() => {
      this._previewTimer = undefined;
      this._previewConfig = this._validRows();
      this.requestUpdate();
    }, PREVIEW_DELAY_MS);
  }

  /** The variable's current value, as cards would get it, or why there is none. */
  private _renderResult(row: Row) {
    const name = row.name;
    if (this._previewConfig?.[name] !== row.value) {
      return html`<div class="result muted">${this._t('preview.updating')}</div>`;
    }
    const error = this._preview.errors[name];
    if (error) {
      return html`<ha-alert alert-type="warning" class="result-error"
        >${this._t('preview.error', { error })}</ha-alert
      >`;
    }
    if (this._preview.pendingNames.has(name)) {
      return html`<div class="result muted">${this._t('preview.rendering')}</div>`;
    }
    const values = this._preview.current?.values ?? {};
    if (!(name in values)) {
      const offDevice =
        !this._va.status && typeof row.value === 'string' && row.value.includes('{va:');
      return html`<div class="result muted">
        ${this._t(offDevice ? 'preview.no_value_va' : 'preview.no_value')}
      </div>`;
    }
    const value = values[name];
    const text =
      typeof value === 'string'
        ? value === ''
          ? this._t('preview.empty')
          : value
        : JSON.stringify(value);
    return html`<div class="result">
      <span class="result-label"
        >${this._t(isTemplate(row.value) ? 'preview.template' : 'preview.value')}</span
      >
      <code class="result-value">${text}</code>
    </div>`;
  }

  /** Why a row's name can't be saved, if it can't. */
  private _error(index: number): string | undefined {
    const { name } = this._rows[index]!;
    if (!VARIABLE_NAME.test(name)) return this._t('invalid_name');
    if (this._rows.findIndex((row) => row.name === name) !== index) return this._t('duplicate');
    return undefined;
  }

  protected override render() {
    if (!this.hass) return nothing;
    return html`
      <div class="group" id="group-variables">
        <div class="group-title">${this._t('title')}</div>
        <div class="group-help">${this._t('help')}</div>
        ${this._rows.length ? nothing : html`<div class="empty">${this._t('none')}</div>`}
        ${this._rows.map((row, index) => this._renderRow(row, index))}
        <ha-button class="add-variable" @click=${this._add}>
          <ha-svg-icon slot="start" .path=${mdiPlus}></ha-svg-icon>
          ${this._t('add')}
        </ha-button>
      </div>
      <va-card-confirm-dialog></va-card-confirm-dialog>
    `;
  }

  private _renderRow(row: Row, index: number) {
    const error = this._error(index);
    return html`
      <div class="variable">
        <div class="variable-header">
          <span class="variable-name">{var:${row.name}}</span>
          <ha-icon-button
            class="remove"
            .label=${this._t('remove')}
            .path=${mdiDeleteOutline}
            @click=${() => void this._remove(index)}
          ></ha-icon-button>
        </div>
        <ha-form
          .hass=${this.hass}
          .data=${{ name: row.name, value: String(row.value) }}
          .schema=${SCHEMA}
          .computeLabel=${(s: HaFormSchema) => this._t(`fields.${s.name}`)}
          .computeHelper=${(s: HaFormSchema) => this._t(`helpers.${s.name}`)}
          @value-changed=${(ev: CustomEvent<{ value: { name?: string; value?: string } }>) =>
            this._changed(index, ev)}
        ></ha-form>
        ${error ? html`<ha-alert alert-type="error">${error}</ha-alert>` : this._renderPreview(row)}
      </div>
    `;
  }

  private _changed(index: number, ev: CustomEvent<{ value: { name?: string; value?: string } }>) {
    ev.stopPropagation();
    const old = this._rows[index]!;
    const { name = '', value = '' } = ev.detail.value;
    // A YAML number or true/false stays typed until its text is edited.
    const next: Row = { name: name.trim(), value: value === String(old.value) ? old.value : value };
    this._rows = this._rows.map((row, i) => (i === index ? next : row));
    this._save();
    this._schedulePreview();
  }

  private _add = (): void => {
    let n = this._rows.length + 1;
    while (this._rows.some((row) => row.name === `variable_${n}`)) n++;
    this._rows = [...this._rows, { name: `variable_${n}`, value: '' }];
    this._save();
    this._schedulePreview();
  };

  private async _remove(index: number): Promise<void> {
    const confirmed = await this._confirm?.ask({
      title: this._t('remove_title', { name: this._rows[index]!.name }),
      message: this._t('remove_message'),
      confirm: localize(this.hass, 'editor.confirm.remove'),
      cancel: localize(this.hass, 'editor.confirm.cancel'),
    });
    if (!confirmed) return;
    this._rows = this._rows.filter((_, i) => i !== index);
    this._save();
    this._schedulePreview();
  }

  /** Saves the draft when every name is valid and unique. */
  private _save(): void {
    if (this._rows.some((_, index) => this._error(index))) return;
    const variables = Object.fromEntries(this._rows.map((row) => [row.name, row.value]));
    this._saved = JSON.stringify(variables);
    fireEvent(this, 'variables-changed', {
      variables: this._rows.length ? variables : undefined,
    });
  }

  static override styles = [
    editorStyles,
    groupStyles,
    css`
      .variable {
        border: 1px solid var(--divider-color);
        border-radius: 8px;
        padding: 8px 12px 12px;
        margin-bottom: 12px;
      }
      .variable-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .variable-name {
        font-family: var(--ha-font-family-code, monospace);
        color: var(--secondary-text-color);
        overflow-wrap: anywhere;
      }
      .variable ha-alert {
        display: block;
        margin-top: 8px;
      }
      .preview {
        margin-top: 8px;
      }
      .preview-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 4px 2px 0;
        border: none;
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        cursor: pointer;
        border-radius: 4px;
      }
      .preview-toggle:focus-visible {
        outline: 2px solid var(--primary-color);
      }
      .preview-toggle ha-svg-icon {
        --mdc-icon-size: 20px;
      }
      .result {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 8px;
        margin-top: 4px;
        overflow-wrap: anywhere;
      }
      .result-label {
        color: var(--secondary-text-color);
      }
      .result-value {
        font-family: var(--ha-font-family-code, monospace);
        white-space: pre-wrap;
      }
      .result.muted {
        color: var(--secondary-text-color);
        font-style: italic;
      }
      .empty {
        color: var(--secondary-text-color);
        margin-bottom: 12px;
      }
    `,
  ];
}

safeDefine('va-card-variables-editor', VariablesEditor);
