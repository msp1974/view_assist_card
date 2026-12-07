import {
  mdiCheckboxBlankCircleOutline,
  mdiCheckCircle,
  mdiChevronLeft,
  mdiChevronRight,
  mdiClipboardCheckOutline,
  mdiFormatListChecks,
  mdiSwapHorizontal,
} from '@mdi/js';
import { css, html, nothing, type PropertyValues } from 'lit';
import { state } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { localize } from '../localize/localize';
import type { HassEntity, PerformActionConfig } from '../types/ha';
import { fireTapAction } from '../utils/action';
import { ensureHandwritingFont } from '../utils/fonts';
import {
  isSolidSurface,
  surfaceBackground,
  surfaceStyles,
  transparencySelector,
  validateTransparency,
} from '../utils/surface';
import {
  cachedTodoItems,
  canUpdateItems,
  subscribeTodoItems,
  todoPages,
  type TodoItem,
  type TodoItemStatus,
  MAX_TODO_COLUMNS,
} from '../utils/todo';
import { getViewAssistStatus } from '../viewassist/store';
import { formSection, numberedChoice } from '../utils/form-sections';
import { VAWidget, defineWidget } from './base-widget';
import type { WidgetConfig } from './types';

/**
 * `full`: the whole screen, the list spread over up to three columns.
 * `panel`: a narrow (about a third of the screen) titled panel, one column (two when wide enough).
 */
export const TODO_LAYOUTS = ['full', 'panel'] as const;
export type TodoLayout = (typeof TODO_LAYOUTS)[number];

/** Most columns per layout; fewer when they would be too narrow (MIN_COLUMN_EM). */
const LAYOUT_COLUMNS: Record<TodoLayout, number> = { full: MAX_TODO_COLUMNS, panel: 2 };

/** `default`: the HA theme. `notepaper`: a handwritten list on lined notepaper. */
export const TODO_STYLES = ['default', 'notepaper'] as const;
export type TodoStyle = (typeof TODO_STYLES)[number];

export interface TodoWidgetConfig extends WidgetConfig {
  type: 'todo';
  layout?: TodoLayout;
  style?: TodoStyle;
  /** Heading; defaults to the list's name. */
  title?: string;
  /** Also list completed items (after the active ones). */
  show_completed?: boolean;
  /** Theme card background in the full layout (the panel always has one). */
  show_background?: boolean;
  /** Background transparency 0-100 (0 = the theme's solid card background). */
  transparency?: number;
  /** Item size in percent of the default (the rows, and so how many fit, scale with it). */
  scale?: number;
}

export const MIN_ITEM_SCALE = 50;
export const MAX_ITEM_SCALE = 200;

/** Row height in em of the list's font size. Must match `--todo-row-height` in the styles. */
const ROW_EM = 2.3;

/** Another column only when each would still be at least this wide (em). */
const MIN_COLUMN_EM = 11;

/** The list picked on this browser while the device has none (see `_chosen`). */
const CHOSEN_LIST_KEY = 'view-assist-card:todo-list';

function loadChosenList(): string | undefined {
  try {
    return localStorage.getItem(CHOSEN_LIST_KEY) || undefined;
  } catch {
    return undefined;
  }
}

function saveChosenList(entityId: string | undefined): void {
  try {
    if (entityId) localStorage.setItem(CHOSEN_LIST_KEY, entityId);
    else localStorage.removeItem(CHOSEN_LIST_KEY);
  } catch {
    // Storage blocked (private mode, kiosk settings): the choice lasts until the page reloads.
  }
}

const isAvailable = (stateObj: HassEntity | undefined): stateObj is HassEntity =>
  !!stateObj && stateObj.state !== 'unavailable';

interface Fit {
  rows: number;
  maxColumns: number;
}

/**
 * The View Assist device's to-do list: a title, then the items, each with a button to mark it done
 * (or, with completed items shown, not done). The list never grows past its space: it fills one
 * column, wraps into more as the width allows (up to three in the full layout, two in the panel),
 * then pages with controls in the bottom right. The panel is always on the theme's card
 * background; the full layout only with `show_background`.
 */
class TodoWidget extends VAWidget<TodoWidgetConfig> {
  /** The list's items as last received; undefined until the first message (or the cache). */
  @state() private _items?: TodoItem[];

  /** Items the user ticked or unticked that HA hasn't reported back yet. */
  @state() private _pending: ReadonlyMap<string, TodoItemStatus> = new Map();

  @state() private _page = 0;

  /** Rows and columns that fit, measured from the list area; undefined before the first layout. */
  @state() private _fit?: Fit;

  private _unsubscribe?: Promise<(() => void) | undefined>;

  private _subscribedTo?: string;

  private _seededFor?: string;

  private _resizeObserver?: ResizeObserver;

  /**
   * A list picked from the widget while the device has no list of its own (or off-device).
   * Remembered per browser, so a wall display keeps showing it after a reload.
   */
  @state() private _chosen = loadChosenList();

  private get _layout(): TodoLayout {
    return this.config?.layout === 'panel' ? 'panel' : 'full';
  }

  /** The device's list as read just before the last render (see `willUpdate`). */
  private _deviceListValue?: string;

  /** The View Assist device's list (its `list` status value), which always comes first. */
  private get _deviceList(): string | undefined {
    return this._deviceListValue;
  }

  /**
   * Read the device's list straight from View Assist rather than from `va`, which the card's
   * shared watcher only refreshes once a second. Asking for a list shows this view and updates
   * `list` together, so the card is often drawn just before the watcher sees the new value, which
   * would briefly show the previous list.
   */
  private _currentDeviceList(): string | undefined {
    const list = (getViewAssistStatus() ?? this.va)?.list;
    return typeof list === 'string' && list ? list : undefined;
  }

  /** Also render when the live list differs from the drawn one, whatever else triggered it. */
  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    if (this.config && this._currentDeviceList() !== this._deviceListValue) return true;
    return super.shouldUpdate(changedProps);
  }

  /** The list shown: the device's, else the one picked here while it still exists. */
  private get _entityId(): string | undefined {
    const deviceList = this._deviceList;
    if (deviceList) return deviceList;
    const chosen = this._chosen;
    if (chosen && isAvailable(this.hass?.states[chosen])) return chosen;
    // With a single list there is nothing to choose.
    const available = this._availableListIds();
    return available.length === 1 ? available[0] : undefined;
  }

  /** Ids of the to-do lists that can be shown (unsorted; for counting). */
  private _availableListIds(): string[] {
    const states = this.hass?.states ?? {};
    return Object.keys(states).filter((id) => id.startsWith('todo.') && isAvailable(states[id]));
  }

  /** Every to-do list, by name, for the picker. */
  private _lists(): HassEntity[] {
    const name = (s: HassEntity) => String(s.attributes.friendly_name ?? s.entity_id);
    return Object.values(this.hass?.states ?? {})
      .filter((s) => s.entity_id.startsWith('todo.'))
      .sort((a, b) => name(a).localeCompare(name(b), this.hass?.locale?.language));
  }

  /** The shown list, or while picking every list (their item counts are shown). */
  protected override get entities(): readonly string[] {
    const entityId = this._entityId;
    return entityId ? [entityId] : this._lists().map((s) => s.entity_id);
  }

  public override connectedCallback(): void {
    super.connectedCallback();
    // Re-attached (the device switched back to this view): re-read the list before it's painted;
    // `updated` then subscribes to whichever list that is.
    if (this.hasUpdated) this.requestUpdate();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver ??= new ResizeObserver(() => this._measure());
      this._resizeObserver.observe(this);
    }
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._unsubscribeItems();
    this._resizeObserver?.disconnect();
  }

  private get _subscriptionKey(): string | undefined {
    return this._entityId && this.hass ? this._entityId : undefined;
  }

  protected override willUpdate(changedProps: PropertyValues): void {
    super.willUpdate(changedProps);
    // Before anything uses the list (seeding, rendering, subscribing).
    this._deviceListValue = this._currentDeviceList();
    // The host's fallback shape depends on the layout (see styles).
    if (this.dataset.layout !== this._layout) this.dataset.layout = this._layout;
    // Before the first render, so the handwriting is in place for the first paint.
    if (this.config.style === 'notepaper') ensureHandwritingFont();
    // Seed from the page cache before rendering, so the first paint already shows the list.
    const key = this._subscriptionKey;
    if (key !== this._seededFor) {
      this._seededFor = key;
      this._items = key ? cachedTodoItems(key) : undefined;
      this._pending = new Map();
      this._page = 0;
    }
  }

  protected override updated(changedProps: PropertyValues): void {
    super.updated(changedProps);
    if (this._subscriptionKey !== this._subscribedTo) this._subscribe();
    // Measured here, before the browser paints, so the first frame already has its final columns.
    this._measure();
  }

  private _subscribe(): void {
    this._unsubscribeItems();
    const entityId = this._subscriptionKey;
    this._subscribedTo = entityId;
    if (!entityId) return;
    this._unsubscribe = subscribeTodoItems(this.hass!, entityId, (items) => {
      // A late message from a list we have since left (cached, but not shown).
      if (this._subscribedTo !== entityId) return;
      this._items = items;
      // Forget ticks HA has applied (or whose items are gone).
      if (this._pending.size) {
        const byUid = new Map(items.map((item) => [item.uid, item.status]));
        const still = [...this._pending].filter(
          ([uid, status]) => byUid.has(uid) && byUid.get(uid) !== status,
        );
        if (still.length !== this._pending.size) this._pending = new Map(still);
      }
    }).catch(() => undefined);
  }

  private _unsubscribeItems(): void {
    void this._unsubscribe?.then((unsub) => unsub?.());
    this._unsubscribe = undefined;
    this._subscribedTo = undefined;
  }

  /** How many rows fit the list area, and how many columns its width allows. */
  private _measure(): void {
    const area = this.shadowRoot?.querySelector<HTMLElement>('.area');
    if (!area) return;
    // Anchored in its grid box (--va-item-height: auto) the list is only as tall as its rows,
    // so the room left in the box counts too; filling the box, that is nothing.
    const root = area.closest<HTMLElement>('.todo');
    const spare = root ? Math.max(0, this.clientHeight - root.offsetHeight) : 0;
    const height = area.clientHeight + spare;
    // Hidden or not laid out yet: keep what we had.
    if (!height) return;
    const fontSize = parseFloat(getComputedStyle(area).fontSize) || 16;
    const fit: Fit = {
      rows: Math.floor(height / (fontSize * ROW_EM)),
      maxColumns: Math.max(
        1,
        Math.min(
          LAYOUT_COLUMNS[this._layout],
          Math.floor(area.clientWidth / (fontSize * MIN_COLUMN_EM)),
        ),
      ),
    };
    if (fit.rows !== this._fit?.rows || fit.maxColumns !== this._fit?.maxColumns) {
      this._fit = fit;
    }
  }

  /** Items to show, with pending ticks applied: active ones first, then completed. */
  private _visibleItems(): (TodoItem & { pending: boolean })[] {
    const items = (this._items ?? []).map((item) => {
      const pending = this._pending.get(item.uid);
      return { ...item, status: pending ?? item.status, pending: pending !== undefined, was: item };
    });
    const active = items.filter((item) => item.was.status !== 'completed');
    // A just-ticked item stays (shown done) until HA reports it, then leaves the active list.
    if (!this.config.show_completed) return active;
    return [...active, ...items.filter((item) => item.was.status === 'completed')];
  }

  /* ---------- Render ---------- */

  protected override render() {
    const t = (key: string, values?: Record<string, string>) =>
      localize(this.hass, `widgets.todo.${key}`, values);
    if (!this.hass) return nothing;
    const entityId = this._entityId;
    const stateObj = entityId ? this.hass.states[entityId] : undefined;
    if (!entityId) return this._renderFrame(t('choose_title'), this._renderPicker());
    if (!isAvailable(stateObj)) {
      return html`
        <div class="message">
          <ha-alert alert-type="warning">${t('entity_not_found', { entity: entityId })}</ha-alert>
        </div>
      `;
    }
    const title =
      this.config.title?.trim() ||
      (stateObj.attributes.friendly_name as string | undefined) ||
      t('title');
    return this._renderFrame(
      title,
      this._items === undefined ? nothing : this._renderList(title, stateObj.attributes),
      // A picked list can be swapped while there are others; the device's own list is set by
      // View Assist.
      !this._deviceList && this._availableListIds().length > 1,
    );
  }

  /** The background, title and the measured area the rows go in. */
  private _renderFrame(title: string, content: unknown, canChange = false) {
    const t = (key: string) => localize(this.hass, `widgets.todo.${key}`);
    const layout = this._layout;
    // Notepaper is its own (paper) background, in either layout.
    const notepaper = this.config.style === 'notepaper';
    const background = !notepaper && (layout === 'panel' || !!this.config.show_background);
    const transparency = this.config.transparency;
    return html`
      <div
        class=${classMap({
          todo: true,
          [layout]: true,
          notepaper,
          surface: background,
          solid: background && isSolidSurface(transparency),
        })}
        style=${styleMap({
          '--surface-background': background ? surfaceBackground(transparency) : undefined,
          '--todo-scale': String((this.config.scale ?? 100) / 100),
        })}
      >
        <div class="header">
          <div class="title" role="heading" aria-level="2">${title}</div>
          ${
            canChange
              ? html`<button
                  class="change"
                  aria-label=${t('change_list')}
                  title=${t('change_list')}
                  @click=${() => this._choose(undefined)}
                >
                  <ha-svg-icon .path=${mdiSwapHorizontal}></ha-svg-icon>
                </button>`
              : nothing
          }
        </div>
        <div class="area">${content}</div>
      </div>
    `;
  }

  private _emptyState(icon: string, text: string) {
    return html`
      <div class="empty-state">
        <ha-svg-icon .path=${icon}></ha-svg-icon>
        <div>${text}</div>
      </div>
    `;
  }

  private _renderList(title: string, attributes: Record<string, unknown>) {
    const items = this._visibleItems();
    if (!items.length) {
      return this._emptyState(mdiClipboardCheckOutline, localize(this.hass, 'widgets.todo.empty'));
    }
    const editable = canUpdateItems(attributes.supported_features);
    return this._renderPaged(
      items,
      (item) => item.uid,
      (item) => this._renderItem(item, editable),
      title,
    );
  }

  /** Every to-do list, to pick the one to show. */
  private _renderPicker() {
    const t = (key: string) => localize(this.hass, `widgets.todo.${key}`);
    const lists = this._lists();
    if (!lists.length) return this._emptyState(mdiFormatListChecks, t('no_lists'));
    return this._renderPaged(
      lists,
      (stateObj) => stateObj.entity_id,
      (stateObj) => this._renderChoice(stateObj),
      t('choose_title'),
    );
  }

  private _renderChoice(stateObj: HassEntity) {
    const available = isAvailable(stateObj);
    const name = String(stateObj.attributes.friendly_name ?? stateObj.entity_id);
    return html`
      <div class="item" role="listitem">
        <button
          class="choice"
          ?disabled=${!available}
          @click=${() => this._choose(stateObj.entity_id)}
        >
          <span class="check"><ha-svg-icon .path=${mdiFormatListChecks}></ha-svg-icon></span>
          <span class="summary">${name}</span>
          <span class="count">${this.hass!.formatEntityState(stateObj)}</span>
        </button>
      </div>
    `;
  }

  private _choose(entityId: string | undefined): void {
    this._chosen = entityId;
    saveChosenList(entityId);
  }

  /**
   * Rows in as many columns as fit, then pages with the controls in the last cell (see
   * `todoPages`). Shared by the items and the list picker.
   */
  private _renderPaged<T>(
    entries: readonly T[],
    key: (entry: T) => string,
    renderEntry: (entry: T) => unknown,
    label: string,
  ) {
    const t = (key: string, values?: Record<string, string>) =>
      localize(this.hass, `widgets.todo.${key}`, values);
    // Before the first measurement every row goes in one column (clipped); the measurement
    // happens before the first paint, so that is never seen in a browser.
    const layout = this._fit
      ? todoPages(entries.length, this._fit.rows, this._fit.maxColumns)
      : todoPages(entries.length, entries.length, 1);
    const page = Math.min(this._page, layout.pages - 1);
    const shown = entries.slice(page * layout.perPage, (page + 1) * layout.perPage);

    return html`
      <div
        class=${classMap({ list: true, fill: layout.fill })}
        role="list"
        aria-label=${label}
        style=${styleMap({
          'grid-template-columns': `repeat(${layout.columns}, minmax(0, 1fr))`,
          // A full column shares out the whole height, so no part-row is left empty below it.
          'grid-template-rows': `repeat(${layout.rows}, ${layout.fill ? '1fr' : 'var(--todo-row-height)'})`,
          // For the notepaper's ruled lines, one per row (filled or not).
          '--todo-rows': String(layout.rows),
        })}
      >
        ${repeat(shown, key, renderEntry)}
      </div>
      ${
        layout.pages > 1
          ? html`
              <div
                class="pager"
                style=${styleMap({
                  height: `${100 / layout.rows}%`,
                  width: `calc((100% - ${layout.columns - 1} * var(--todo-column-gap)) / ${layout.columns})`,
                })}
              >
                <button
                  aria-label=${t('previous')}
                  title=${t('previous')}
                  ?disabled=${page === 0}
                  @click=${() => (this._page = page - 1)}
                >
                  <ha-svg-icon .path=${mdiChevronLeft}></ha-svg-icon>
                </button>
                <span class="page">
                  ${t('page', { page: String(page + 1), pages: String(layout.pages) })}
                </span>
                <button
                  aria-label=${t('next')}
                  title=${t('next')}
                  ?disabled=${page >= layout.pages - 1}
                  @click=${() => (this._page = page + 1)}
                >
                  <ha-svg-icon .path=${mdiChevronRight}></ha-svg-icon>
                </button>
              </div>
            `
          : nothing
      }
    `;
  }

  private _renderItem(item: TodoItem & { pending: boolean }, editable: boolean) {
    const done = item.status === 'completed';
    const icon = done ? mdiCheckCircle : mdiCheckboxBlankCircleOutline;
    return html`
      <div class=${classMap({ item: true, done, pending: item.pending })} role="listitem">
        ${
          editable
            ? html`<button
                class="check"
                role="checkbox"
                aria-checked=${done ? 'true' : 'false'}
                aria-label=${item.summary}
                @click=${() => this._toggle(item)}
              >
                <ha-svg-icon .path=${icon}></ha-svg-icon>
              </button>`
            : html`<span class="check"><ha-svg-icon .path=${icon}></ha-svg-icon></span>`
        }
        <span class="summary">${item.summary}</span>
      </div>
    `;
  }

  /** Mark done (or not done) through HA's action handler, as the to-do list card's service. */
  private _toggle(item: TodoItem): void {
    const entityId = this._entityId;
    if (this.preview || !entityId) return;
    const status: TodoItemStatus = item.status === 'completed' ? 'needs_action' : 'completed';
    const tapAction: PerformActionConfig = {
      action: 'perform-action',
      perform_action: 'todo.update_item',
      target: { entity_id: entityId },
      data: { item: item.uid, status },
    };
    fireTapAction(this, { tap_action: tapAction });
    this._pending = new Map([...this._pending, [item.uid, status]]);
  }

  static override styles = [
    VAWidget.styles,
    surfaceStyles,
    css`
      /*
       * A size container like the other full-space widgets: stretched to its grid box, or a ratio
       * (landscape full, portrait panel) capped at the available height elsewhere, so the list
       * never runs off the screen. Height budget, roughly: padding 6 + title 8-10 + rows (cqh).
       */
      :host {
        container-type: size;
        width: 100%;
        aspect-ratio: var(--va-todo-aspect-ratio, 16 / 9);
        max-height: 100%;
        color: var(--primary-text-color);
      }
      :host([data-layout='panel']) {
        aspect-ratio: var(--va-todo-aspect-ratio, 3 / 4);
      }
      .message {
        padding: 16px;
      }
      .todo {
        height: var(--va-item-height, 100%);
        max-height: var(--va-item-max-height, 100%);
        flex: none;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        overflow: var(--va-item-overflow, hidden);
        /*
         * The item text size: scales with the widget (cq units) and the scale option. The title
         * is a step larger and follows it.
         */
        --todo-font-size: calc(
          var(--va-todo-font-size, var(--todo-base-size)) * var(--todo-scale, 1)
        );
      }
      /* Full: wide margins, text sized for reading across the room (~3 columns on a wall display). */
      .full {
        gap: max(10px, min(2cqw, 3cqh));
        padding: var(--va-card-padding, max(16px, min(3cqw, 4cqh)))
          var(--va-todo-padding-inline, max(24px, min(5cqw, 8cqh)));
        --todo-base-size: max(19px, min(2.6cqw, 4.4cqh));
      }
      /* Panel: a narrow column (about a third of the screen), sized by its width. */
      .panel {
        gap: max(8px, min(2.5cqw, 1.8cqh));
        padding: var(--va-card-padding, max(12px, min(4cqw, 3cqh)))
          var(--va-todo-padding-inline, max(12px, min(4cqw, 3cqh)));
        --todo-base-size: max(19px, min(5.6cqw, 4.25cqh));
      }
      .header {
        flex: none;
        display: flex;
        align-items: center;
        gap: 0.5em;
        min-width: 0;
      }
      .title {
        flex: 1;
        min-width: 0;
        font-size: var(--va-todo-title-font-size, calc(var(--todo-font-size) * 1.35));
        font-weight: var(--ha-font-weight-medium, 500);
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* The space the rows are measured against (see ROW_EM). */
      .area {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow: hidden;
        /* The scale option is part of the measured font size, so the rows that fit follow it. */
        font-size: var(--todo-font-size);
        /* The tick circle is 2em, leaving 0.3em between items. */
        --todo-row-height: 2.3em;
        --todo-column-gap: 1.5em;
      }
      /* Columns fill top to bottom, each after the one before. */
      .list {
        display: grid;
        grid-auto-flow: column;
        column-gap: var(--todo-column-gap);
      }
      .list.fill {
        height: 100%;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 0.5em;
        min-width: 0;
        box-sizing: border-box;
        transition: opacity 0.3s;
      }
      .check {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2em;
        height: 2em;
        padding: 0;
        border: none;
        border-radius: 50%;
        background: none;
        color: var(--va-todo-check-color, var(--primary-color));
        -webkit-tap-highlight-color: transparent;
      }
      button.check {
        cursor: pointer;
      }
      .check ha-svg-icon {
        --mdc-icon-size: 1.4em;
      }
      /* Back to the list picker; sized like the page buttons. */
      .change {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: var(--todo-font-size);
        width: 2.2em;
        height: 2.2em;
        padding: 0;
        border: none;
        border-radius: 50%;
        cursor: pointer;
        color: var(--secondary-text-color);
        background: none;
        -webkit-tap-highlight-color: transparent;
      }
      .change ha-svg-icon {
        --mdc-icon-size: 1.3em;
      }
      /* A list in the picker: the whole row is the button. */
      .choice {
        flex: 1;
        min-width: 0;
        height: 100%;
        display: flex;
        align-items: center;
        gap: 0.5em;
        padding: 0;
        border: none;
        border-radius: var(--ha-border-radius-md, 8px);
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .choice:disabled {
        cursor: default;
        opacity: 0.5;
      }
      .count {
        margin-inline-start: auto;
        padding-inline-end: 0.25em;
        color: var(--secondary-text-color);
        font-variant-numeric: tabular-nums;
      }
      .change:focus-visible,
      .choice:focus-visible,
      .check:focus-visible,
      .pager button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .summary {
        min-width: 0;
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .done .summary {
        color: var(--secondary-text-color);
        text-decoration: line-through;
      }
      .done .check {
        color: var(--va-todo-done-color, var(--secondary-text-color));
      }
      .pending {
        opacity: 0.6;
      }
      /* Exactly the last cell of the last column, which a paged list leaves free (sized inline). */
      .pager {
        position: absolute;
        right: 0;
        bottom: 0;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 0.25em;
        color: var(--secondary-text-color);
      }
      .page {
        font-size: 0.8em;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .pager button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2.2em;
        height: 2.2em;
        padding: 0;
        border: none;
        border-radius: 50%;
        cursor: pointer;
        color: var(--primary-text-color);
        background: rgba(var(--rgb-primary-text-color, 255, 255, 255), 0.08);
        -webkit-tap-highlight-color: transparent;
      }
      .pager button ha-svg-icon {
        --mdc-icon-size: 1.4em;
      }
      .pager button:disabled {
        cursor: default;
        opacity: 0.35;
      }
      .empty-state {
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 0.5em;
        color: var(--secondary-text-color);
      }
      /*
       * Notepaper: a handwritten list on lined paper. Paper, ink and line colours are fixed (it's
       * paper, whatever the theme) but themable. Rules are drawn per row on the list, so they line
       * up with the rows however they are stretched; the red margin is on the paper itself.
       */
      .todo.notepaper {
        --paper-color: var(--va-todo-paper-color, #fdf7dc);
        --paper-ink: var(--va-todo-paper-ink-color, #22386b);
        --paper-line: var(--va-todo-paper-line-color, rgba(66, 125, 196, 0.38));
        --paper-margin: var(--va-todo-paper-margin-color, rgba(214, 70, 70, 0.6));
        --paper-margin-x: calc(var(--todo-font-size) * 1.5);
        /* Handwriting fonts read small, so a little larger (the measured rows follow). */
        --todo-font-size: calc(
          var(--va-todo-font-size, var(--todo-base-size)) * var(--todo-scale, 1) * 1.1
        );
        --primary-text-color: var(--paper-ink);
        --secondary-text-color: color-mix(in srgb, var(--paper-ink) 65%, transparent);
        --va-todo-check-color: var(--paper-ink);
        --va-todo-done-color: color-mix(in srgb, var(--paper-ink) 55%, transparent);
        color: var(--paper-ink);
        text-shadow: none;
        /*
         * The embedded Patrick Hand (utils/fonts.ts), so every device looks the same. Fallbacks
         * while it loads or if it fails: readable print-style handwriting the device has (Android
         * Coming Soon via "casual", Chalkboard SE, Segoe Print), never the generic cursive, which
         * is a joined-up script on Android; the theme font last.
         */
        font-family: var(
          --va-todo-handwriting-font,
          'VA Patrick Hand',
          casual,
          'Chalkboard SE',
          'Segoe Print',
          'Comic Sans MS',
          'Comic Neue',
          'Bradley Hand',
          var(--ha-font-family-body, Roboto, sans-serif)
        );
        padding-inline-start: calc(var(--paper-margin-x) + var(--todo-font-size) * 0.6);
        border-radius: var(--va-todo-paper-radius, 3px);
        background:
          linear-gradient(
            to right,
            transparent var(--paper-margin-x),
            var(--paper-margin) var(--paper-margin-x),
            var(--paper-margin) calc(var(--paper-margin-x) + 2px),
            transparent calc(var(--paper-margin-x) + 2px)
          ),
          var(--paper-color);
        box-shadow: var(--va-todo-paper-shadow, 0 2px 10px rgba(0, 0, 0, 0.3));
      }
      /* The heading sits above a double rule, as on a notepad. */
      .notepaper .header {
        padding-bottom: 0.15em;
        border-bottom: 3px double var(--paper-margin);
      }
      /* Patrick Hand has one weight; a synthesised bold would smudge it. */
      .notepaper .title {
        font-weight: 400;
      }
      .notepaper .list {
        background-image: linear-gradient(
          to bottom,
          transparent calc(100% - 1px),
          var(--paper-line) calc(100% - 1px)
        );
        background-size: 100% calc(100% / var(--todo-rows, 1));
      }
      .notepaper .done .summary {
        text-decoration-thickness: 0.12em;
      }
      .notepaper .pager button {
        background: color-mix(in srgb, var(--paper-ink) 10%, transparent);
      }
      .empty-state ha-svg-icon {
        --mdc-icon-size: 3em;
        width: 3em;
        height: 3em;
        opacity: 0.6;
      }
    `,
  ];
}

export const todoWidget = defineWidget<TodoWidgetConfig>(
  {
    type: 'todo',
    element: 'va-card-widget-todo',
    icon: mdiFormatListChecks,
    defaults: {
      layout: 'full',
      style: 'default',
      show_completed: false,
      show_background: false,
      transparency: 0,
      scale: 100,
    },
    stub: { type: 'todo' },
    describe: (t, config) =>
      [
        config.title?.trim() || t('device_list'),
        t(`options.layout.${config.layout === 'panel' ? 'panel' : 'full'}`),
      ].join(' · '),
    // The list always comes from the View Assist device, so an old `entity` option is dropped. The
    // panel always has its background; the full layout's transparency needs one.
    normalize(config) {
      const next = { ...config };
      delete next.entity;
      if (next.style === 'notepaper') {
        // The paper is the background.
        delete next.show_background;
        delete next.transparency;
      } else if (next.layout === 'panel') delete next.show_background;
      else if (!next.show_background) delete next.transparency;
      return next;
    },
    validate(config) {
      if (config.layout !== undefined && !TODO_LAYOUTS.includes(config.layout)) {
        throw new Error(`todo: layout must be one of ${TODO_LAYOUTS.join(', ')}`);
      }
      if (config.style !== undefined && !TODO_STYLES.includes(config.style)) {
        throw new Error(`todo: style must be one of ${TODO_STYLES.join(', ')}`);
      }
      if (config.show_background !== undefined && typeof config.show_background !== 'boolean') {
        throw new Error('todo: show_background must be true or false');
      }
      if (config.title !== undefined && typeof config.title !== 'string') {
        throw new Error('todo: title must be text');
      }
      if (config.show_completed !== undefined && typeof config.show_completed !== 'boolean') {
        throw new Error('todo: show_completed must be true or false');
      }
      validateTransparency('todo', config.transparency);
      const scale: unknown = config.scale;
      if (
        scale !== undefined &&
        (typeof scale !== 'number' || !(scale >= MIN_ITEM_SCALE && scale <= MAX_ITEM_SCALE))
      ) {
        throw new Error(
          `todo: scale must be a percentage from ${MIN_ITEM_SCALE} to ${MAX_ITEM_SCALE}`,
        );
      }
    },
    schema: (t, config) => {
      const panel = config.layout === 'panel';
      const notepaper = config.style === 'notepaper';
      const select = (field: 'layout' | 'style', values: readonly string[]) => ({
        name: field,
        selector: {
          select: {
            mode: 'list' as const,
            options: values.map((value) => ({ value, label: t(`options.${field}.${value}`) })),
          },
        },
      });
      return [
        formSection('style', [
          // The `layout` option, shown as "Mode"; `style` is shown as "Theme".
          numberedChoice(
            'layout',
            TODO_LAYOUTS.map((value) => ({ value, label: t(`options.layout.${value}`) })),
          ),
          select('style', TODO_STYLES),
          {
            name: '',
            type: 'grid' as const,
            schema: [
              ...(panel || notepaper
                ? []
                : [{ name: 'show_background', selector: { boolean: {} } }]),
              ...(!notepaper && (panel || config.show_background)
                ? [{ name: 'transparency', selector: transparencySelector }]
                : []),
            ],
          },
          {
            name: 'scale',
            selector: {
              number: {
                min: MIN_ITEM_SCALE,
                max: MAX_ITEM_SCALE,
                step: 5,
                mode: 'slider' as const,
                unit_of_measurement: '%',
              },
            },
          },
        ]),
        formSection('settings', [
          { name: 'title', selector: { text: {} } },
          { name: 'show_completed', selector: { boolean: {} } },
        ]),
      ];
    },
  },
  TodoWidget,
);
