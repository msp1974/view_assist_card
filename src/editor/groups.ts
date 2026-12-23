import { mdiArrowLeft, mdiChevronRight } from '@mdi/js';
import { css, html, nothing } from 'lit';
import { localize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';

/**
 * Building blocks of the editor's main page: groups (a rounded panel with a title and a line of
 * help), rows that open a page (icon, title, summary, chevron) and the back header of a page.
 */

export interface NavRow {
  /** Used as the row's id (`row-<id>`), for tests and anchors. */
  id: string;
  /** MDI path. */
  icon: string;
  title: string;
  description?: string;
  onClick: () => void;
}

export function renderNavRow(row: NavRow) {
  return html`
    <button class="nav-row" id="row-${row.id}" @click=${row.onClick}>
      <ha-svg-icon class="nav-icon" .path=${row.icon}></ha-svg-icon>
      <span class="nav-text">
        <span class="nav-title">${row.title}</span>
        ${row.description ? html`<span class="nav-description">${row.description}</span>` : nothing}
      </span>
      <ha-svg-icon class="chevron" .path=${mdiChevronRight}></ha-svg-icon>
    </button>
  `;
}

/** A row that only shows a value (the look of a nav row, without the chevron or a click). */
export function renderInfoRow(row: Omit<NavRow, 'onClick' | 'description'> & { value: string }) {
  return html`
    <div class="nav-row info-row" id="row-${row.id}">
      <ha-svg-icon class="nav-icon" .path=${row.icon}></ha-svg-icon>
      <span class="nav-text">
        <span class="nav-title">${row.title}</span>
        <span class="nav-description">${row.value}</span>
      </span>
    </div>
  `;
}

/** A page's header: back arrow, icon and title. */
export function renderPageHeader(
  hass: HomeAssistant | undefined,
  title: string,
  icon: string | undefined,
  onBack: () => void,
) {
  return html`
    <div class="page-header">
      <ha-icon-button
        class="back"
        .label=${localize(hass, 'editor.back')}
        .path=${mdiArrowLeft}
        @click=${onBack}
      ></ha-icon-button>
      ${icon ? html`<ha-svg-icon .path=${icon}></ha-svg-icon>` : nothing}
      <span class="page-title">${title}</span>
    </div>
  `;
}

export const groupStyles = css`
  .group {
    display: block;
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-card-border-radius, 12px);
    background: var(--card-background-color, var(--ha-card-background));
    padding: 16px;
    margin-bottom: 16px;
  }
  .group-title {
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
    color: var(--primary-text-color);
  }
  .group-help {
    margin: 4px 0 0;
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
    line-height: 1.5;
  }
  /*
   * The same gap under every panel's heading (title, or title and help), so a first field without
   * a label of its own (a switch, a slider, a list row) doesn't sit on the title. Rows that reach
   * the panel's edges have their own padding.
   */
  .group > .group-title + :not(.group-help):not(.nav-row),
  .group > .title-row + :not(.group-help):not(.nav-row),
  .group > .group-help + :not(.nav-row) {
    margin-top: 12px;
  }
  .group > .group-help + .nav-row {
    margin-top: 4px;
  }
  /*
   * Controls in a panel, one per line: icon tiles and forms placed one after another get the
   * same space as fields inside an ha-form, rather than touching.
   */
  .group > :is(va-card-icon-radio, ha-form) + :is(va-card-icon-radio, ha-form) {
    margin-top: 24px;
  }
  /* Forms and other parts take the gap above (custom elements are inline by default). */
  .group > ha-form,
  .group > ha-alert {
    display: block;
  }
  /* Rows reach the group's edges, as in HA's settings lists. */
  .nav-row {
    display: flex;
    align-items: center;
    gap: 16px;
    width: calc(100% + 32px);
    margin: 0 -16px;
    padding: 10px 16px;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .info-row {
    box-sizing: border-box;
    cursor: default;
  }
  .nav-row:not(.info-row):hover {
    background: rgba(var(--rgb-primary-text-color, 0, 0, 0), 0.04);
  }
  .nav-row:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  .nav-row:last-child {
    margin-bottom: -8px;
    border-radius: 0 0 var(--ha-card-border-radius, 12px) var(--ha-card-border-radius, 12px);
  }
  .nav-icon {
    flex: none;
    color: var(--secondary-text-color);
  }
  .nav-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .nav-title {
    color: var(--primary-text-color);
  }
  .nav-description {
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    flex: none;
    color: var(--secondary-text-color);
  }
  .page-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
  }
  .page-header ha-svg-icon {
    color: var(--secondary-text-color);
  }
  .page-title {
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
  }
`;
