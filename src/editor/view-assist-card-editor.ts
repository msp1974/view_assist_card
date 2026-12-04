import { mdiCardOutline, mdiPageLayoutHeader, mdiViewDashboardVariantOutline } from '@mdi/js';
import { css, html, LitElement, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import type { BackgroundConfig } from '../background/types';
import type { NightModeConfig } from '../night-mode';
import type { HeaderConfig, HeaderElementConfig } from '../header/types';
import { getLayout, layoutList, normalizeLayout, type LayoutConfig } from '../layouts';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import { migrateConfig } from '../migrate';
import type { ViewAssistCardConfig } from '../types/config';
import type { HaFormSchema, HomeAssistant, LovelaceCardEditor } from '../types/ha';
import { stripDefaults } from '../utils/config';
import { fireEvent } from '../utils/fire-event';
import { loadHaComponents } from '../utils/load-ha-components';
import type { WidgetConfig } from '../widgets';
import { isCardItem } from '../widgets/card';
import './background-editor';
import './night-mode-editor';
import './card-item-editor';
import './events';
import './header-editor';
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

type TabId = 'card' | 'header' | 'layout';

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

  public setConfig(config: ViewAssistCardConfig): void {
    // Edit the up-to-date shape; it's saved with the next change (like LEGACY_KEYS).
    this._config = migrateConfig(config);
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    void loadHaComponents();
  }

  private get _layout(): LayoutConfig {
    return normalizeLayout(this._config?.layout);
  }

  private get _widgets(): WidgetConfig[] {
    return Array.isArray(this._config?.widgets) ? this._config.widgets : [];
  }

  private get _headerElements(): HeaderElementConfig[] {
    const elements = this._config?.header?.elements;
    return Array.isArray(elements) ? elements : [];
  }

  protected override render() {
    if (!this.hass || !this._config) return nothing;
    return this._renderSubEditor() ?? this._renderMain();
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
              : this._renderLayoutTab()
        }
      </div>
    `;
  }

  private _renderHeaderTab() {
    return html`
      <va-card-header-editor
        .hass=${this.hass}
        .header=${this._config?.header}
        @header-changed=${(ev: CustomEvent<{ header: HeaderConfig | undefined }>) =>
          this._updateConfig({ header: ev.detail.header })}
        @edit-header-element=${(ev: CustomEvent<{ index: number }>) =>
          (this._editing = { kind: 'header_element', index: ev.detail.index })}
      ></va-card-header-editor>
    `;
  }

  /** Card-wide options: the background, then night mode. */
  private _renderCardTab() {
    return html`
      <va-card-background-editor
        .hass=${this.hass}
        .background=${this._config?.background}
        @background-changed=${(ev: CustomEvent<{ background: BackgroundConfig | undefined }>) =>
          this._updateConfig({ background: ev.detail.background })}
      ></va-card-background-editor>
      <va-card-night-mode-editor
        .hass=${this.hass}
        .nightMode=${this._config?.night_mode}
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

  private _layoutChanged(ev: CustomEvent<{ value: LayoutConfig }>): void {
    ev.stopPropagation();
    const value = ev.detail.value;
    const layoutDef = getLayout(value.type);
    // Switching layout drops the previous layout's options; they rarely mean the same thing.
    const layout =
      value.type !== this._layout.type || !layoutDef
        ? { type: value.type }
        : { ...stripDefaults(value, layoutDef.defaults), type: value.type };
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
    this._updateConfig({ header: { ...this._config?.header, elements } });
  }

  /* ---------- Helpers ---------- */

  private _updateConfig(changes: Partial<ViewAssistCardConfig>): void {
    if (!this._config) return;
    const config = { ...this._config, ...changes };
    if (config.header === undefined) delete config.header;
    if (config.background === undefined) delete config.background;
    if (config.night_mode === undefined) delete config.night_mode;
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
    `,
  ];
}
