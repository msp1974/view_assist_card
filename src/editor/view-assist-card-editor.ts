import {
  mdiCardOutline,
  mdiTabletCellphone,
  mdiDeleteOutline,
  mdiPageLayoutHeader,
  mdiPlus,
  mdiViewDashboardVariantOutline,
} from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import type { BackgroundConfig } from '../background/types';
import {
  configNameError,
  configNames,
  DEFAULT_CONFIG_NAME,
  getDisplayConfig,
  newConfigName,
  orderConfig,
  setDisplayConfig,
  setPreviewConfigName,
} from '../configs';
import type { NightModeConfig } from '../night-mode';
import type { HeaderConfig, HeaderElementConfig } from '../header/types';
import { getLayout, layoutList, normalizeLayout, type LayoutConfig } from '../layouts';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import { migrateConfig } from '../migrate';
import type { DisplayConfig, NamedDisplayConfig, ViewAssistCardConfig } from '../types/config';
import type { HaFormSchema, HomeAssistant, LovelaceCardEditor } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { loadViewAssistDeviceNames } from '../viewassist/devices';
import { fireEvent } from '../utils/fire-event';
import { CARD_NAME, CARD_VERSION } from '../const';
import { loadHaComponents } from '../utils/load-ha-components';
import type { WidgetConfig } from '../widgets';
import { isCardItem } from '../widgets/card';
import './background-editor';
import './night-mode-editor';
import './card-item-editor';
import './events';
import './header-editor';
import './grid-sizer';
import './header-element-editor';
import './item-list';
import { editorStyles } from './styles';
import './tabs';
import type { Tab } from './tabs';
import './widget-editor';
import './widget-list';

/**
 * Card-level keys from the first version of the card (a single entity tile). The card no longer
 * uses them; they are dropped the next time the config is edited so saved YAML cleans itself up.
 */
const LEGACY_KEYS = ['entity', 'name', 'icon', 'show_state', 'tap_action', 'hold_action'] as const;

/** Which list item has its sub-editor open. */
type Editing = { kind: 'widget' | 'header_element'; index: number };

/** `devices` exists only for alternate configurations. */
type TabId = 'card' | 'header' | 'layout' | 'devices';

/**
 * Card editor. Main view: tabs for the header, the layout (layout options + widgets) and the
 * background. Editing a widget or header element swaps
 * the whole editor for that item's options, like HA's sub-element editors.
 */
export class ViewAssistCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** Set by HA's element editor; passed to the embedded card picker/editor. */
  @property({ attribute: false }) public lovelace?: unknown;

  @state() private _config?: ViewAssistCardConfig;

  @state() private _editing?: Editing;

  /** Selected tab; kept while a sub-editor is open so "back" returns to the same tab. */
  @state() private _tab: TabId = 'layout';

  /** The configuration being edited (configs.ts); the preview shows it too. */
  @state() private _configName = DEFAULT_CONFIG_NAME;

  /** View Assist device names for the Devices tab; undefined until loaded. */
  @state() private _deviceNames?: string[];

  private _loadingDeviceNames = false;

  /** A name being typed that can't be used yet (empty or taken), with why. */
  @state() private _nameDraft?: { value: string; error: string };

  public setConfig(config: ViewAssistCardConfig): void {
    // Edit the up-to-date shape; it's saved with the next change (like LEGACY_KEYS).
    this._config = migrateConfig(config);
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    void loadHaComponents();
    setPreviewConfigName(this._configName);
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    setPreviewConfigName(undefined);
  }

  /** The display keys of the configuration being edited. */
  private get _display(): DisplayConfig {
    return this._config ? getDisplayConfig(this._config, this._configName) : {};
  }

  private get _layout(): LayoutConfig {
    return normalizeLayout(this._display.layout);
  }

  private get _widgets(): WidgetConfig[] {
    const widgets = this._display.widgets;
    return Array.isArray(widgets) ? widgets : [];
  }

  private get _headerElements(): HeaderElementConfig[] {
    const elements = this._display.header?.elements;
    return Array.isArray(elements) ? elements : [];
  }

  protected override willUpdate(): void {
    // A configuration removed in YAML: go back to the default.
    if (this._config && !configNames(this._config).includes(this._configName)) {
      this._selectConfig(DEFAULT_CONFIG_NAME);
    }
  }

  protected override render() {
    if (!this.hass || !this._config) return nothing;
    return html`
      ${this._renderSubEditor() ?? html`${this._renderConfigTabs()}${this._renderMain()}`}
      <div class="version">
        ${localize(this.hass, 'editor.version', { name: CARD_NAME, version: CARD_VERSION })}
      </div>
    `;
  }

  /* ---------- Configurations ---------- */

  /** One tab per configuration (the default first, then alternates with a delete icon) and add. */
  private _renderConfigTabs() {
    const tabs: Tab[] = configNames(this._config).map((name) =>
      name === DEFAULT_CONFIG_NAME
        ? { id: `config-${name}`, label: localize(this.hass, 'editor.configs.default') }
        : {
            id: `config-${name}`,
            label: name,
            action: {
              icon: mdiDeleteOutline,
              label: localize(this.hass, 'editor.configs.remove', { name }),
            },
          },
    );
    const nameOf = (ev: CustomEvent<{ id: string }>) => ev.detail.id.slice('config-'.length);
    return html`
      <div class="configs">
        <va-card-editor-tabs
          class="configs"
          .tabs=${tabs}
          .selected=${`config-${this._configName}`}
          @tab-changed=${(ev: CustomEvent<{ id: string }>) => this._selectConfig(nameOf(ev))}
          @tab-action=${(ev: CustomEvent<{ id: string }>) => this._removeConfig(nameOf(ev))}
        ></va-card-editor-tabs>
        <ha-icon-button
          class="add-config"
          .label=${localize(this.hass, 'editor.configs.add')}
          .path=${mdiPlus}
          @click=${this._addConfig}
        ></ha-icon-button>
      </div>
    `;
  }

  private _selectConfig(name: string): void {
    this._configName = name;
    if (name === DEFAULT_CONFIG_NAME && this._tab === 'devices') this._tab = 'card';
    this._nameDraft = undefined;
    this._editing = undefined;
    setPreviewConfigName(name);
  }

  /** A new configuration starts as a copy of the default, ready to adapt. */
  private _addConfig(): void {
    if (!this._config) return;
    const name = newConfigName(configNames(this._config));
    const copy = structuredClone(getDisplayConfig(this._config, DEFAULT_CONFIG_NAME));
    this._setConfig({
      ...this._config,
      alternates: [...(this._config.alternates ?? []), { name, ...copy }],
    });
    this._selectConfig(name);
    this._tab = 'card';
  }

  /** Delete an alternate; the default tab is kept if another one was open. */
  private _removeConfig(name: string): void {
    if (!this._config || name === DEFAULT_CONFIG_NAME) return;
    const alternates = (this._config.alternates ?? []).filter((c) => c.name !== name);
    const config: ViewAssistCardConfig = { ...this._config, alternates };
    if (!alternates.length) delete config.alternates;
    this._setConfig(config);
    if (name === this._configName) this._selectConfig(DEFAULT_CONFIG_NAME);
  }

  /** The name, at the top of an alternate configuration's Card tab. */
  private _renderConfigOptions() {
    if (this._configName === DEFAULT_CONFIG_NAME) return nothing;
    const schema: HaFormSchema[] = [{ name: 'name', required: true, selector: { text: {} } }];
    return html`
      <div class="section-title">${localize(this.hass, 'editor.configs.title')}</div>
      <ha-form
        class="config-name"
        .hass=${this.hass}
        .data=${{ name: this._nameDraft?.value ?? this._configName }}
        .schema=${schema}
        .error=${this._nameDraft ? { name: this._nameDraft.error } : undefined}
        .computeLabel=${() => localize(this.hass, 'editor.configs.name')}
        .computeHelper=${() => localize(this.hass, 'editor.configs.name_helper')}
        @value-changed=${this._nameChanged}
      ></ha-form>
    `;
  }

  private _nameChanged(ev: CustomEvent<{ value: { name?: string } }>): void {
    ev.stopPropagation();
    if (!this._config) return;
    const name = (ev.detail.value.name ?? '').trim();
    const others = configNames(this._config).filter((n) => n !== this._configName);
    const error = configNameError(name, others);
    if (error) {
      this._nameDraft = {
        value: ev.detail.value.name ?? '',
        error: localize(this.hass, `editor.configs.errors.${error}`),
      };
      return;
    }
    this._nameDraft = undefined;
    if (name === this._configName) return;
    const alternates = (this._config.alternates ?? []).map((c) =>
      c.name === this._configName ? { ...c, name } : c,
    );
    this._setConfig({ ...this._config, alternates });
    this._configName = name;
    setPreviewConfigName(name);
  }

  private _renderSubEditor() {
    const editing = this._editing;
    if (!editing) return undefined;
    const back = () => (this._editing = undefined);

    if (editing.kind === 'widget') {
      const widget = this._widgets[editing.index];
      if (!widget) return undefined;
      const layoutDef = getLayout(this._layout.type);
      const slots = layoutDef?.slots ?? [];
      const layout = layoutDef ? { ...layoutDef.defaults, ...this._layout } : this._layout;
      const changed = (ev: CustomEvent<{ config: WidgetConfig }>) =>
        this._updateWidget(editing.index, ev.detail.config);
      if (isCardItem(widget)) {
        return html`
          <va-card-card-item-editor
            .hass=${this.hass}
            .layoutDef=${layoutDef}
            .layout=${layout}
            .lovelace=${this.lovelace}
            .config=${widget}
            .slots=${slots}
            @widget-config-changed=${changed}
            @go-back=${back}
          ></va-card-card-item-editor>
        `;
      }
      return html`
        <va-card-widget-editor
          .hass=${this.hass}
          .layoutDef=${layoutDef}
          .layout=${layout}
          .config=${widget}
          .slots=${slots}
          @widget-config-changed=${changed}
          @go-back=${back}
        ></va-card-widget-editor>
      `;
    }

    const element = this._headerElements[editing.index];
    if (!element) return undefined;
    return html`
      <va-card-header-element-editor
        .hass=${this.hass}
        .config=${element}
        @header-element-changed=${(ev: CustomEvent<{ config: HeaderElementConfig }>) =>
          this._updateHeaderElement(editing.index, ev.detail.config)}
        @go-back=${back}
      ></va-card-header-element-editor>
    `;
  }

  private _renderMain() {
    // Card-wide options (background, night mode) first, then the header, then the layout.
    const tabs: Tab[] = [
      { id: 'card', label: localize(this.hass, 'editor.tabs.card'), icon: mdiCardOutline },
      { id: 'header', label: localize(this.hass, 'editor.tabs.header'), icon: mdiPageLayoutHeader },
      {
        id: 'layout',
        label: localize(this.hass, 'editor.tabs.layout'),
        icon: mdiViewDashboardVariantOutline,
      },
    ];
    // An alternate is drawn on the devices it lists; the default on every other device.
    if (this._configName !== DEFAULT_CONFIG_NAME) {
      tabs.push({
        id: 'devices',
        label: localize(this.hass, 'editor.tabs.devices'),
        icon: mdiTabletCellphone,
      });
    }
    return html`
      <va-card-editor-tabs
        .tabs=${tabs}
        .selected=${this._tab}
        @tab-changed=${(ev: CustomEvent<{ id: TabId }>) => (this._tab = ev.detail.id)}
      ></va-card-editor-tabs>
      <div role="tabpanel" aria-labelledby="tab-${this._tab}">
        ${
          this._tab === 'header'
            ? this._renderHeaderTab()
            : this._tab === 'card'
              ? this._renderCardTab()
              : this._tab === 'devices'
                ? this._renderDevicesTab()
                : this._renderLayoutTab()
        }
      </div>
    `;
  }

  /** The View Assist devices that show this alternate, picked from the devices set up in HA. */
  private _renderDevicesTab() {
    const alternate = this._config?.alternates?.find((c) => c.name === this._configName);
    if (!alternate) return nothing;
    const available = this._deviceNames;
    if (!available) {
      this._loadDeviceNames();
      return html`<p class="secondary devices-help">
        ${localize(this.hass, 'editor.devices.help')}
      </p>`;
    }
    const selected = Array.isArray(alternate.devices) ? alternate.devices : [];
    // Keep names no longer set up (renamed or removed devices) visible, so they can be unticked.
    const names = [...available, ...selected.filter((name) => !available.includes(name))];
    // Devices an earlier alternate already claims (the first listing a device wins).
    const claimedBy = new Map<string, string>();
    for (const other of this._config?.alternates ?? []) {
      if (other.name === this._configName) break;
      for (const device of other.devices ?? []) {
        if (!claimedBy.has(device)) claimedBy.set(device, other.name);
      }
    }
    const schema: HaFormSchema[] = [
      {
        name: 'devices',
        selector: {
          select: {
            multiple: true,
            mode: 'list' as const,
            options: names.map((name) => ({
              value: name,
              label: claimedBy.has(name)
                ? localize(this.hass, 'editor.devices.claimed', {
                    device: name,
                    config: claimedBy.get(name)!,
                  })
                : available.includes(name)
                  ? name
                  : localize(this.hass, 'editor.devices.missing', { device: name }),
            })),
          },
        },
      },
    ];
    return html`
      <p class="secondary devices-help">${localize(this.hass, 'editor.devices.help')}</p>
      ${
        names.length
          ? html`<ha-form
              class="devices"
              .hass=${this.hass}
              .data=${{ devices: selected }}
              .schema=${schema}
              .computeLabel=${() => localize(this.hass, 'editor.devices.title')}
              @value-changed=${this._devicesChanged}
            ></ha-form>`
          : html`<ha-alert alert-type="info"
              >${localize(this.hass, 'editor.devices.none')}</ha-alert
            >`
      }
    `;
  }

  /** Fetched once per editor, when a Devices tab first opens. */
  private _loadDeviceNames(): void {
    if (this._loadingDeviceNames) return;
    this._loadingDeviceNames = true;
    void loadViewAssistDeviceNames(this.hass).then((names) => (this._deviceNames = names));
  }

  private _devicesChanged(ev: CustomEvent<{ value: { devices?: string[] } }>): void {
    ev.stopPropagation();
    if (!this._config) return;
    const devices = ev.detail.value.devices ?? [];
    const alternates = (this._config.alternates ?? []).map((c) => {
      if (c.name !== this._configName) return c;
      const next: NamedDisplayConfig = { ...c, devices };
      if (!devices.length) delete next.devices;
      return next;
    });
    this._setConfig({ ...this._config, alternates });
  }

  private _renderHeaderTab() {
    return html`
      <va-card-header-editor
        .hass=${this.hass}
        .header=${this._display.header}
        @header-changed=${(ev: CustomEvent<{ header: HeaderConfig | undefined }>) =>
          this._updateConfig({ header: ev.detail.header })}
        @edit-header-element=${(ev: CustomEvent<{ index: number }>) =>
          (this._editing = { kind: 'header_element', index: ev.detail.index })}
      ></va-card-header-editor>
    `;
  }

  /** Card-wide options: the configuration's name, the background, then night mode. */
  private _renderCardTab() {
    return html`
      ${this._renderConfigOptions()}
      <va-card-background-editor
        .hass=${this.hass}
        .background=${this._display.background}
        @background-changed=${(ev: CustomEvent<{ background: BackgroundConfig | undefined }>) =>
          this._updateConfig({ background: ev.detail.background })}
      ></va-card-background-editor>
      <va-card-night-mode-editor
        .hass=${this.hass}
        .nightMode=${this._display.night_mode}
        @night-mode-changed=${(ev: CustomEvent<{ nightMode: NightModeConfig | undefined }>) =>
          this._updateConfig({ night_mode: ev.detail.nightMode })}
      ></va-card-night-mode-editor>
    `;
  }

  private _renderLayoutTab() {
    const layoutDef = getLayout(this._layout.type);
    this._loadLayoutData();
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ ...layoutDef?.defaults, ...this._layout }}
        .schema=${this._layoutSchema()}
        .computeLabel=${this._computeLayoutLabel}
        .computeHelper=${(schema: HaFormSchema) =>
          tryLocalize(this.hass, `layouts.${this._layout.type}.helpers.${schema.name}`)}
        @value-changed=${this._layoutChanged}
      ></ha-form>
      ${layoutDef?.editorElement ? this._renderLayoutEditorElement(layoutDef.editorElement) : nothing}

      <div class="section-title">${localize(this.hass, 'editor.widgets')}</div>
      <va-card-widget-list
        .hass=${this.hass}
        .widgets=${this._widgets}
        @widgets-changed=${(ev: CustomEvent<{ widgets: WidgetConfig[] }>) =>
          this._updateConfig({ widgets: ev.detail.widgets })}
        @edit-widget=${(ev: CustomEvent<{ index: number }>) =>
          (this._editing = { kind: 'widget', index: ev.detail.index })}
      ></va-card-widget-list>
    `;
  }

  /* ---------- Layout ---------- */

  /** Layout config the editor data was last loaded for. */
  private _layoutDataFor?: string;

  /** Let the layout load what its schema lists (e.g. views), then re-render with it. */
  private _loadLayoutData(): void {
    const layout = this._layout;
    const layoutDef = getLayout(layout.type);
    const key = JSON.stringify(layout);
    if (!this.hass || !layoutDef?.loadEditorData || key === this._layoutDataFor) return;
    this._layoutDataFor = key;
    void layoutDef
      .loadEditorData(this.hass, { ...layoutDef.defaults, ...layout })
      .catch(() => undefined)
      .then(() => this.requestUpdate());
  }

  private _layoutSchema(): HaFormSchema[] {
    const layout = this._layout;
    const layoutDef = getLayout(layout.type);
    return [
      {
        name: 'type',
        required: true,
        selector: {
          select: {
            mode: 'dropdown',
            options: layoutList().map((l) => ({
              value: l.type,
              label: localize(this.hass, `layouts.${l.type}.name`),
            })),
          },
        },
      },
      ...(layoutDef
        ? layoutDef.schema(
            scopedLocalize(this.hass, `layouts.${layout.type}`),
            { ...layoutDef.defaults, ...layout },
            this.hass,
          )
        : []),
    ];
  }

  private _computeLayoutLabel = (schema: HaFormSchema): string =>
    schema.name === 'type'
      ? localize(this.hass, 'editor.layout_type')
      : localize(this.hass, `layouts.${this._layout.type}.fields.${schema.name}`);

  /** A layout's own editor element (e.g. the grid's sizer), under its form. */
  private _renderLayoutEditorElement(tagName: string) {
    const layoutDef = getLayout(this._layout.type);
    // Tags come from our own layout registry, never from user config, so unsafeStatic is safe.
    const tag = unsafeStatic(tagName);
    return staticHtml`
      <${tag}
        class="layout-editor-element"
        .hass=${this.hass}
        .config=${{ ...layoutDef?.defaults, ...this._layout }}
        .widgets=${this._widgets}
        @layout-changed=${(ev: CustomEvent<{ config: LayoutConfig }>) => {
          ev.stopPropagation();
          this._setLayout(ev.detail.config);
        }}
      ></${tag}>
    `;
  }

  private _layoutChanged(ev: CustomEvent<{ value: LayoutConfig }>): void {
    ev.stopPropagation();
    this._setLayout(ev.detail.value);
  }

  private _setLayout(value: LayoutConfig): void {
    const layoutDef = getLayout(value.type);
    // Switching layout drops the previous layout's options; they rarely mean the same thing.
    const layout =
      value.type !== this._layout.type || !layoutDef
        ? { type: value.type }
        : {
            ...stripDefaults(layoutDef.normalize?.(value) ?? value, layoutDef.defaults),
            type: value.type,
          };
    this._updateConfig({ layout });
  }

  /* ---------- List items ---------- */

  private _updateWidget(index: number, config: WidgetConfig): void {
    const widgets = [...this._widgets];
    widgets[index] = config;
    this._updateConfig({ widgets });
  }

  private _updateHeaderElement(index: number, config: HeaderElementConfig): void {
    const elements = [...this._headerElements];
    elements[index] = config;
    this._updateConfig({ header: { ...this._display.header, elements } });
  }

  /* ---------- Helpers ---------- */

  /** Change the configuration being edited (unset keys are dropped). */
  private _updateConfig(changes: Partial<DisplayConfig>): void {
    if (!this._config) return;
    this._setConfig(
      setDisplayConfig(this._config, this._configName, { ...this._display, ...changes }),
    );
  }

  private _setConfig(next: ViewAssistCardConfig): void {
    const config = orderConfig(next);
    for (const key of LEGACY_KEYS) delete config[key];
    this._config = config;
    fireEvent(this, 'config-changed', { config });
  }

  static override styles = [
    editorStyles,
    css`
      va-card-header-editor,
      va-card-widget-list {
        display: block;
      }
      .configs {
        display: flex;
        align-items: flex-end;
        gap: 4px;
      }
      va-card-editor-tabs.configs {
        flex: 1;
        min-width: 0;
        margin-bottom: 0;
      }
      .add-config {
        flex: none;
        color: var(--secondary-text-color);
      }
      div.configs {
        margin-bottom: 8px;
      }
      /* Which build is loaded (View Assist bundles it; a stale browser cache shows here). */
      .version {
        margin-top: 24px;
        text-align: end;
        color: var(--secondary-text-color);
        font-size: var(--ha-font-size-s, 12px);
      }
      .devices-help {
        margin: 0 0 8px;
      }
      .config-name {
        display: block;
        margin-bottom: 8px;
      }
    `,
  ];
}
