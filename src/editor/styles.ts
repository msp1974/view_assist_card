import { css } from 'lit';

/** Shared editor styles, matching the spacing of HA's core card editors. */
export const editorStyles = css`
  :host {
    display: block;
  }
  /* Elements like ha-form set their own display, which would override the hidden attribute. */
  [hidden] {
    display: none !important;
  }
  va-card-editor-tabs + * {
    margin-top: 16px;
  }
  .section-title {
    margin: 24px 0 8px;
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
    color: var(--primary-text-color);
  }
  .section-title:first-child {
    margin-top: 0;
  }
  .secondary {
    color: var(--secondary-text-color);
    font-size: var(--ha-font-size-s, 12px);
  }
`;
