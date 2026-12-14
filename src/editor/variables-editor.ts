import { mdiDeleteOutline, mdiPlus } from '@mdi/js';
import type { Connection } from 'home-assistant-js-websocket';
import { css, html, LitElement, nothing, type PropertyValues } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { localize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { fireEvent } from '../utils/fire-event';
import {
  VARIABLE_NAME,
  type CardVariablesConfig,
  type CardVariableValue,
} from '../variables/config';
import { plainValues } from '../variables/controller';
import { templateTestConnection } from '../variables/template-test';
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

/** HA frontend's connection context key (`connectionContext`, `@lit/context`). */
export const CONNECTION_CONTEXT = 'hassConnection';

/** A `@lit/context` request (`ContextEvent`), as HA's elements dispatch it. */
interface ContextRequest extends Event {
  context: unknown;
  contextTarget?: Element;
  callback: (value: unknown, unsubscribe?: () => void) => void;
  subscribe?: boolean;
}

const SCHEMA: HaFormSchema[] = [
  { name: 'name', selector: { text: {} } },
  { name: 'value', selector: { template: {} } },
];

/**
 * The Variables page: one panel per variable (its name, and its value in HA's template editor,
 * since a value may be a template), plus "Add variable". The rows are a local draft: while a
 * name is invalid or repeated, it shows an error and nothing is saved, as for an alternate's name.
 *
 * The template editor's own test function renders the value as the card would: its
 * `render_template` goes through `templateTestConnection()`, which fills `{va:...}` (this
 * device's View Assist values) and passes the other (plain) variables. Current HA gets the
 * connection from its `hassConnection` context, which this element provides to its children
 * (wrapping the one from above); older HA uses the `hass` given to ha-form, wrapped the same way.
 */
export class VariablesEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public variables?: CardVariablesConfig;

  @state() private _rows: Row[] = [];

  /** What this editor last saved, so its own change coming back doesn't reset the draft. */
  private _saved?: string;

  @query('va-card-confirm-dialog') private _confirm?: ConfirmDialog;

  private _va = new ViewAssistController(this);

  /** The connection context from HA above this element (undefined in older HA). */
  private _upstream?: Record<string, unknown>;

  private _unsubscribeUpstream?: () => void;

  /** Template editors subscribed to the connection context provided here. */
  private _consumers = new Set<ContextRequest['callback']>();

  private _test?: {
    real: Connection;
    connection: Connection;
    /** The ha-form `hass` made from `source`. */
    hass?: HomeAssistant;
    source?: HomeAssistant;
  };

  private _contextValue?: Record<string, unknown>;

  private _t(key: string, values?: Record<string, string | number>): string {
    return localize(this.hass, `editor.variables.${key}`, values);
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener('context-request', this._onContextRequest);
    const request = new Event('context-request', { bubbles: true, composed: true });
    Object.assign(request, {
      context: CONNECTION_CONTEXT,
      contextTarget: this,
      subscribe: true,
      callback: (value: unknown, unsubscribe?: () => void) => {
        if (unsubscribe && unsubscribe !== this._unsubscribeUpstream) {
          this._unsubscribeUpstream?.();
          this._unsubscribeUpstream = unsubscribe;
        }
        this._upstream = value && typeof value === 'object' ? { ...value } : undefined;
        this._contextValue = undefined;
        this._notify();
      },
    });
    this.dispatchEvent(request);
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener('context-request', this._onContextRequest);
    this._unsubscribeUpstream?.();
    this._unsubscribeUpstream = undefined;
    this._consumers.clear();
  }

  /** Answers the template editors' connection requests with the test connection. */
  private _onContextRequest = (event: Event): void => {
    const request = event as ContextRequest;
    if (request.context !== CONNECTION_CONTEXT || request.contextTarget === this) return;
    request.stopPropagation();
    const { callback } = request;
    if (request.subscribe) {
      this._consumers.add(callback);
      const value = this._connectionValue();
      if (value) callback(value, () => this._consumers.delete(callback));
    } else {
      const value = this._connectionValue();
      if (value) callback(value);
    }
  };

  private _notify(): void {
    const value = this._connectionValue();
    if (!value) return;
    for (const callback of this._consumers) {
      callback(value, () => this._consumers.delete(callback));
    }
  }

  /** The test connection, made once per real connection. */
  private _testConnection(): Connection | undefined {
    const real = (this._upstream?.connection as Connection | undefined) ?? this.hass?.connection;
    if (!real) return undefined;
    if (this._test?.real !== real) {
      this._test = {
        real,
        connection: templateTestConnection(real, () => ({
          va: this._va.status,
          variables: plainValues(this._validRows(), this._va.status),
        })),
      };
      this._contextValue = undefined;
    }
    return this._test.connection;
  }

  private _connectionValue(): Record<string, unknown> | undefined {
    const connection = this._testConnection();
    if (!connection) return undefined;
    this._contextValue ??= {
      connected: this.hass?.connected ?? true,
      debugConnection: false,
      ...this._upstream,
      connection,
    };
    return this._contextValue;
  }

  /** `hass` for ha-form, with the test connection (older HA's template editor uses it). */
  private _formHass(): HomeAssistant | undefined {
    const connection = this._testConnection();
    if (!this.hass || !connection || !this._test) return this.hass;
    if (this._test.source !== this.hass) {
      this._test.source = this.hass;
      this._test.hass = { ...this.hass, connection };
    }
    return this._test.hass;
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    if (changedProps.has('variables') && JSON.stringify(this.variables ?? {}) !== this._saved) {
      this._rows = Object.entries(this.variables ?? {}).map(([name, value]) => ({ name, value }));
      this._saved = JSON.stringify(this.variables ?? {});
    }
    if (changedProps.has('hass') && this._test && this._test.real !== this.hass?.connection) {
      if (!this._upstream) this._notify();
    }
  }

  /** The rows whose names can be used (the first of a repeated name). */
  private _validRows(): CardVariablesConfig {
    return Object.fromEntries(
      this._rows.filter((_, index) => !this._error(index)).map((row) => [row.name, row.value]),
    );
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
          .hass=${this._formHass()}
          .data=${{ name: row.name, value: String(row.value) }}
          .schema=${SCHEMA}
          .computeLabel=${(s: HaFormSchema) => this._t(`fields.${s.name}`)}
          .computeHelper=${(s: HaFormSchema) => this._t(`helpers.${s.name}`)}
          @value-changed=${(ev: CustomEvent<{ value: { name?: string; value?: string } }>) =>
            this._changed(index, ev)}
        ></ha-form>
        ${error ? html`<ha-alert alert-type="error">${error}</ha-alert>` : nothing}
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
  }

  private _add = (): void => {
    let n = this._rows.length + 1;
    while (this._rows.some((row) => row.name === `variable_${n}`)) n++;
    this._rows = [...this._rows, { name: `variable_${n}`, value: '' }];
    this._save();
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
      .empty {
        color: var(--secondary-text-color);
        margin-bottom: 12px;
      }
    `,
  ];
}

safeDefine('va-card-variables-editor', VariablesEditor);
