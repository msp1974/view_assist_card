import {
  mdiDeleteOutline,
  mdiImageOutline,
  mdiPageLayoutHeader,
  mdiPlus,
  mdiTagOutline,
  mdiTabletCellphone,
  mdiVariable,
  mdiWeatherNight,
} from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import { normalizeBackground } from '../background/config';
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
import { NIGHT_MODE_DEFAULTS, type NightModeConfig } from '../night-mode';
import type { HeaderConfig, HeaderElementConfig } from '../header/types';
import { headerElements, resolveHeader, setHeaderElement } from '../header/config';
import { getLayout, normalizeLayout, type LayoutConfig } from '../layouts';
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
import type { CardVariablesConfig } from '../variables/config';
import { isCardItem } from '../widgets/card';
import './background-editor';
import { groupStyles, renderInfoRow, renderNavRow, renderPageHeader } from './groups';
import './layout-picker';
import './night-mode-editor';
import './variables-editor';
import './card-item-editor';
import './card-grid-editor';
import './confirm-dialog';
import type { ConfirmDialog } from './confirm-dialog';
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

/** A page opened from the main page (`devices` exists only for alternate configurations). */
type PageId = 'header' | 'background' | 'night_mode' | 'variables' | 'layout' | 'devices';

/**
 * Card editor. Above everything, a tab per configuration (configs.ts). The main page groups that
 * configuration's options in panels: the alternate's name and devices, the layout (tiles), the
 * widgets & cards, and the whole-card rows (header, background, night mode), which open their
 * own page. Editing a widget or header element swaps the editor for that item's options, like
 * HA's sub-element editors; back returns to the page it was opened from.
 */
export class ViewAssistCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass?: HomeAssistant;

  /** Set by HA's element editor; passed to the embedded card picker/editor. */
  @property({ attribute: false }) public lovelace?: unknown;

  @state() private _config?: ViewAssistCardConfig;

  @state() private _editing?: Editing;

  /** The open page; kept while an item's editor is open so "back" returns to it. */
  @state() private _page?: PageId;

  /** The configuration being edited (configs.ts); the preview shows it too. */
  @state() private _configName = DEFAULT_CONFIG_NAME;

  /** View Assist device names for the Devices tab; undefined until loaded. */
  @state() private _deviceNames?: string[];

  private _loadingDeviceNames = false;

  /** A name being typed that can't be used yet (empty or taken), with why. */
  @state() private _nameDraft?: { value: string; error: string };

  @query('va-card-confirm-dialog') private _confirm?: ConfirmDialog;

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

  /** Every header element, in order, as set under its key. */
  private get _headerElements(): HeaderElementConfig[] {
    return headerElements(this._display.header);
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
      ${
        this._renderSubEditor() ??
        (this._page
          ? this._renderPage(this._page)
          : html`${this._renderConfigTabs()}${this._renderMain()}`)
      }
      <va-card-confirm-dialog></va-card-confirm-dialog>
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
          @tab-action=${(ev: CustomEvent<{ id: string }>) => void this._confirmRemoveConfig(nameOf(ev))}
        ></va-card-editor-tabs>
        <button
          class="add-config"
          title=${localize(this.hass, 'editor.configs.add')}
          @click=${this._addConfig}
        >
          <ha-svg-icon .path=${mdiPlus}></ha-svg-icon>
          <span>${localize(this.hass, 'editor.configs.add_button')}</span>
        </button>
      </div>
    `;
  }

  private _selectConfig(name: string): void {
    this._configName = name;
    this._page = undefined;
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
  }

  /** Delete an alternate; the default tab is kept if another one was open. */
  /** Asks first: an alternate holds a whole configuration. */
  private async _confirmRemoveConfig(name: string): Promise<void> {
    const confirmed = await this._confirm?.ask({
      title: this._t('confirm.delete_alternate_title'),
      message: this._t('confirm.delete_alternate', { name }),
      confirm: this._t('confirm.delete'),
      cancel: this._t('confirm.cancel'),
    });
    if (confirmed) this._removeConfig(name);
  }

  private _removeConfig(name: string): void {
    if (!this._config || name === DEFAULT_CONFIG_NAME) return;
    const alternates = (this._config.alternates ?? []).filter((c) => c.name !== name);
    const config: ViewAssistCardConfig = { ...this._config, alternates };
    if (!alternates.length) delete config.alternates;
    this._setConfig(config);
    if (name === this._configName) this._selectConfig(DEFAULT_CONFIG_NAME);
  }

  /** An alternate's group: its name, and the devices that show it. */
  private _renderAlternateGroup() {
    if (this._configName === DEFAULT_CONFIG_NAME) return nothing;
    const alternate = this._config?.alternates?.find((c) => c.name === this._configName);
    const devices = alternate?.devices ?? [];
    const schema: HaFormSchema[] = [{ name: 'name', required: true, selector: { text: {} } }];
    return html`
      <div class="group" id="group-alternate">
        <div class="group-title">${this._t('groups.alternate.title')}</div>
        <div class="group-help">${this._t('groups.alternate.help')}</div>
        <ha-form
          class="config-name"
          .hass=${this.hass}
          .data=${{ name: this._nameDraft?.value ?? this._configName }}
          .schema=${schema}
          .error=${this._nameDraft ? { name: this._nameDraft.error } : undefined}
          .computeLabel=${() => this._t('configs.name')}
          .computeHelper=${() => this._t('configs.name_helper')}
          @value-changed=${this._nameChanged}
        ></ha-form>
        ${renderNavRow({
          id: 'devices',
          icon: mdiTabletCellphone,
          title: this._t('tabs.devices'),
          description: devices.length ? devices.join(', ') : this._t('summaries.no_devices'),
          onClick: () => (this._page = 'devices'),
        })}
      </div>
    `;
  }

  private _t(key: string, values?: Record<string, string | number>): string {
    return localize(this.hass, `editor.${key}`, values);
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
            .widgets=${this._widgets}
            .index=${editing.index}
            @widget-config-changed=${changed}
            @go-back=${back}
          ></va-card-card-item-editor>
        `;
      }
      return html`
        <va-card-widget-editor
          .hass=${this.hass}
          .lovelace=${this.lovelace}
          .layoutDef=${layoutDef}
          .layout=${layout}
          .config=${widget}
          .slots=${slots}
          .widgets=${this._widgets}
          .index=${editing.index}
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
          this._updateHeaderElement(ev.detail.config)}
        @go-back=${back}
      ></va-card-header-element-editor>
    `;
  }

  /** The main page: the configuration's options, grouped (an alternate's own panel, then card settings). */
  private _renderMain() {
    return html`
      ${this._renderAlternateGroup()}
      <div class="group" id="group-card">
        <div class="group-title">${this._t('groups.card.title')}</div>
        <div class="group-help">${this._t('groups.card.help')}</div>
        ${this._renderVersionRow()}
        ${renderNavRow({
          id: 'header',
          icon: mdiPageLayoutHeader,
          title: this._t('tabs.header'),
          description: this._headerSummary(),
          onClick: () => (this._page = 'header'),
        })}
        ${renderNavRow({
          id: 'background',
          icon: mdiImageOutline,
          title: this._t('pages.background'),
          description: this._backgroundSummary(),
          onClick: () => (this._page = 'background'),
        })}
        ${renderNavRow({
          id: 'night_mode',
          icon: mdiWeatherNight,
          title: this._t('night_mode.title'),
          description: this._t('summaries.night_mode', {
            brightness: this._display.night_mode?.brightness ?? NIGHT_MODE_DEFAULTS.brightness,
          }),
          onClick: () => (this._page = 'night_mode'),
        })}
        ${renderNavRow({
          id: 'variables',
          icon: mdiVariable,
          title: this._t('variables.title'),
          description: this._variablesSummary(),
          onClick: () => (this._page = 'variables'),
        })}
      </div>
      <div class="group" id="group-layout">
        <div class="group-title">${this._t('groups.layout.title')}</div>
        <div class="group-help">${this._t('groups.layout.help')}</div>
        <va-card-layout-picker
          .hass=${this.hass}
          .selected=${this._layout.type}
          @layout-selected=${(ev: CustomEvent<{ type: string }>) =>
            this._setLayout({ type: ev.detail.type })}
          @layout-open=${() => (this._page = 'layout')}
        ></va-card-layout-picker>
      </div>
      <div class="group" id="group-widgets">
        <div class="group-title">${this._t('widgets')}</div>
        <div class="group-help">${this._t('groups.widgets.help')}</div>
        <va-card-widget-list
          .hass=${this.hass}
          .lovelace=${this.lovelace}
          .widgets=${this._widgets}
          @widgets-changed=${(ev: CustomEvent<{ widgets: WidgetConfig[] }>) =>
            this._updateConfig({ widgets: ev.detail.widgets })}
          @edit-widget=${(ev: CustomEvent<{ index: number }>) =>
            (this._editing = { kind: 'widget', index: ev.detail.index })}
        ></va-card-widget-list>
      </div>
    `;
  }

  private _headerSummary(): string {
    const header = this._display.header;
    if (!header || header.show === false) return this._t('summaries.header_hidden');
    let shown: HeaderElementConfig[] = [];
    try {
      shown = resolveHeader({ ...header, show: true })?.elements ?? [];
    } catch {
      // Invalid options: the card shows the error; the summary lists nothing.
    }
    const names = shown.map((element) => this._t(`header.element_types.${element.type}`));
    return names.length ? names.join(', ') : this._t('header.no_elements');
  }

  private _backgroundSummary(): string {
    let source = 'view_assist';
    try {
      source = normalizeBackground(this._display.background)?.source ?? source;
    } catch {
      // Invalid YAML: the page shows the defaults too.
    }
    return this._t(`background.options.source.${source}`);
  }

  /** A page opened from the main page, with a back arrow to it. */
  private _renderPage(page: PageId) {
    const back = () => (this._page = undefined);
    const layoutDef = getLayout(this._layout.type);
    const pages: Record<PageId, { title: string; icon?: string; content: () => unknown }> = {
      header: {
        title: this._t('tabs.header'),
        icon: mdiPageLayoutHeader,
        content: () => this._renderHeaderTab(),
      },
      background: {
        title: this._t('pages.background'),
        icon: mdiImageOutline,
        content: () => this._renderBackgroundPage(),
      },
      night_mode: {
        title: this._t('night_mode.title'),
        icon: mdiWeatherNight,
        content: () => this._renderNightModePage(),
      },
      variables: {
        title: this._t('variables.title'),
        icon: mdiVariable,
        content: () => html`
          <va-card-variables-editor
            .hass=${this.hass}
            .variables=${this._config?.variables}
            @variables-changed=${(
              ev: CustomEvent<{ variables: CardVariablesConfig | undefined }>,
            ) => this._setVariables(ev.detail.variables)}
          ></va-card-variables-editor>
        `,
      },
      layout: {
        title: localize(this.hass, `layouts.${this._layout.type}.name`),
        icon: layoutDef?.icon,
        content: () => this._renderLayoutTab(),
      },
      devices: {
        title: this._t('tabs.devices'),
        icon: mdiTabletCellphone,
        content: () => this._renderDevicesTab(),
      },
    };
    const { title, icon, content } = pages[page];
    return html`
      ${renderPageHeader(this.hass, title, icon, back)}
      <div class="page" id="page-${page}">${content()}</div>
    `;
  }

  /** The View Assist devices that show this alternate, picked from the devices set up in HA. */
  private _renderDevicesTab() {
    const alternate = this._config?.alternates?.find((c) => c.name === this._configName);
    if (!alternate) return nothing;
    const available = this._deviceNames;
    if (!available) {
      this._loadDeviceNames();
      return this._devicesGroup(nothing);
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
    return this._devicesGroup(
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
          >`,
    );
  }

  /** The Devices page's panel, like the rest of the editor. */
  private _devicesGroup(content: unknown) {
    return html`
      <div class="group" id="group-devices">
        <div class="group-title">${localize(this.hass, 'editor.devices.title')}</div>
        <div class="group-help">${localize(this.hass, 'editor.devices.help')}</div>
        ${content}
      </div>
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

  private _renderBackgroundPage() {
    return html`
      <va-card-background-editor
        .hass=${this.hass}
        .background=${this._display.background}
        @background-changed=${(ev: CustomEvent<{ background: BackgroundConfig | undefined }>) =>
          this._updateConfig({ background: ev.detail.background })}
      ></va-card-background-editor>
    `;
  }

  /** Variables are card-wide: the same in every configuration. */
  private _setVariables(variables: CardVariablesConfig | undefined): void {
    if (!this._config) return;
    const next = { ...this._config, variables };
    if (!variables) delete next.variables;
    this._setConfig(next);
  }

  /**
   * The configuration's `version` (card-wide, set in YAML only), shown but not editable; it is
   * kept as written whenever the editor saves. Nothing while unset.
   */
  private _renderVersionRow() {
    const version = this._config?.version;
    if (version === undefined || version === null || String(version).trim() === '') return nothing;
    return renderInfoRow({
      id: 'version',
      icon: mdiTagOutline,
      title: this._t('config_version'),
      value: String(version),
    });
  }

  private _variablesSummary(): string {
    const names = Object.keys(this._config?.variables ?? {});
    return names.length
      ? names.map((name) => `{var:${name}}`).join(', ')
      : this._t('summaries.no_variables');
  }

  private _renderNightModePage() {
    return html`
      <va-card-night-mode-editor
        .hass=${this.hass}
        .nightMode=${this._display.night_mode}
        @night-mode-changed=${(ev: CustomEvent<{ nightMode: NightModeConfig | undefined }>) =>
          this._updateConfig({ night_mode: ev.detail.nightMode })}
      ></va-card-night-mode-editor>
    `;
  }

  /** The layout's own options (the layout itself is chosen on the main page). */
  private _renderLayoutTab() {
    const layoutDef = getLayout(this._layout.type);
    this._loadLayoutData();
    const schema = this._layoutSchema();
    if (!schema.length && !layoutDef?.editorElement) {
      return html`<p class="secondary">${this._t('layout_no_options')}</p>`;
    }
    // The options in a group like the main page's (title and help per layout, else "Options").
    const type = this._layout.type;
    const help = tryLocalize(this.hass, `layouts.${type}.page.help`);
    return html`
      ${
        schema.length
          ? html`<div class="group" id="group-layout-options">
              <div class="group-title">
                ${tryLocalize(this.hass, `layouts.${type}.page.title`) ?? this._t('layout_options')}
              </div>
              ${help ? html`<div class="group-help">${help}</div>` : nothing}
              <ha-form
                .hass=${this.hass}
                .data=${{ ...layoutDef?.defaults, ...this._layout }}
                .schema=${schema}
                .computeLabel=${this._computeLayoutLabel}
                .computeHelper=${(field: HaFormSchema) =>
                  tryLocalize(this.hass, `layouts.${type}.helpers.${field.name}`)}
                @value-changed=${this._layoutChanged}
              ></ha-form>
            </div>`
          : nothing
      }
      ${layoutDef?.editorElement ? this._renderLayoutEditorElement(layoutDef.editorElement) : nothing}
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
    return layoutDef
      ? [
          ...layoutDef.schema(
            scopedLocalize(this.hass, `layouts.${layout.type}`),
            { ...layoutDef.defaults, ...layout },
            this.hass,
          ),
        ]
      : [];
  }

  private _computeLayoutLabel = (schema: HaFormSchema): string =>
    localize(this.hass, `layouts.${this._layout.type}.fields.${schema.name}`);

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
    this._setLayout({ ...ev.detail.value, type: this._layout.type });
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

  /** Stored under the element's key (`config` carries its type). */
  private _updateHeaderElement(config: HeaderElementConfig): void {
    this._updateConfig({ header: setHeaderElement(this._display.header ?? {}, config) });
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
    groupStyles,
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
      /* A compact version of the "+ Add" pill (add-picker.ts), beside the tabs. */
      .add-config {
        flex: none;
        align-self: center;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-inline-start: 4px;
        padding: 6px 14px 6px 10px;
        border: none;
        border-radius: 999px;
        background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.15);
        color: var(--primary-color);
        font: inherit;
        font-weight: var(--ha-font-weight-medium, 500);
        white-space: nowrap;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .add-config:hover {
        background: rgba(var(--rgb-primary-color, 3, 169, 244), 0.22);
      }
      .add-config:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .add-config ha-svg-icon {
        --mdc-icon-size: 18px;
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
      .config-name {
        display: block;
        margin: 8px 0;
      }
    `,
  ];
}
