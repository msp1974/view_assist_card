import { css, html, nothing } from 'lit';
import { html as staticHtml, unsafeStatic } from 'lit/static-html.js';
import type { LayoutConfig, LayoutDefinition } from '../layouts';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import type { WidgetConfig } from '../widgets';
import './icon-radio';
import './placement-grid';

/**
 * The active layout's item placement fields (e.g. grid box and size) for a widget or card
 * editor, then its icon choices (e.g. vertical alignment). Renders nothing for layouts that don't
 * place items. `onChange` receives the item with its new `placement` (removed when back to
 * automatic).
 */
/** The layout's items, and which one is being edited (for interactive placement). */
export interface PlacementContext {
  widgets: readonly WidgetConfig[];
  index: number;
}

export function renderPlacement<T extends WidgetConfig>(
  hass: HomeAssistant,
  layoutDef: LayoutDefinition | undefined,
  layout: LayoutConfig | undefined,
  item: T,
  onChange: (item: T) => void,
  context?: PlacementContext,
) {
  const placement = layoutDef?.placement;
  if (!placement || !layout) return nothing;
  const scope = `layouts.${layoutDef.type}.placement`;
  const t = scopedLocalize(hass, scope);
  const form = placement.toForm(item.placement, layout);
  const apply = (values: Record<string, unknown>) => {
    const next = { ...item };
    const value = placement.fromForm({ ...form, ...values }, layout);
    if (value) next.placement = value;
    else delete next.placement;
    onChange(next);
  };
  const setPlacement = (value: Record<string, unknown> | undefined) => {
    const next = { ...item };
    if (value) next.placement = value;
    else delete next.placement;
    onChange(next);
  };
  // The layout's own interactive placement (the grid picture), else its fields.
  const fields = placement.editorElement
    ? staticHtml`<${unsafeStatic(placement.editorElement)}
        class="placement"
        .hass=${hass}
        .layout=${layout}
        .widgets=${context?.widgets ?? [item]}
        .index=${context?.index ?? 0}
        @placement-changed=${(
          ev: CustomEvent<{ placement: Record<string, unknown> | undefined }>,
        ) => {
          ev.stopPropagation();
          setPlacement(ev.detail.placement);
        }}
      ></${unsafeStatic(placement.editorElement)}>`
    : undefined;
  return html`
    ${
      fields ??
      html`<ha-form
        class="placement"
        .hass=${hass}
        .data=${form}
        .schema=${placement.schema(t, layout, form)}
        .computeLabel=${(schema: HaFormSchema) => localize(hass, `${scope}.fields.${schema.name}`)}
        .computeHelper=${(schema: HaFormSchema) => tryLocalize(hass, `${scope}.helpers.${schema.name}`)}
        @value-changed=${(ev: CustomEvent<{ value: Record<string, unknown> }>) => {
          ev.stopPropagation();
          apply(ev.detail.value);
        }}
      ></ha-form>`
    }
    ${(placement.iconChoices?.(t, layout) ?? []).map(
      (choice) => html`
        <va-card-icon-radio
          class="placement-choice"
          data-name=${choice.name}
          .label=${localize(hass, `${scope}.fields.${choice.name}`)}
          .options=${choice.options}
          .value=${String(form[choice.name] ?? '')}
          @icon-radio-changed=${(ev: CustomEvent<{ value: string }>) => {
            ev.stopPropagation();
            apply({ [choice.name]: ev.detail.value });
          }}
        ></va-card-icon-radio>
      `,
    )}
  `;
}

/** Styles for the placement fields inside an item's Layout panel. */
export const placementStyles = css`
  .placement + .placement-choice,
  .placement-choice + .placement-choice {
    margin-top: 16px;
  }
  .placement {
    display: block;
  }
`;

/**
 * The Layout and Positioning panel at the top of a widget or card editor: where it sits in a
 * placing layout (the grid picture, vertical alignment). Nothing in layouts that don't place items.
 */
export function renderLayoutPanel<T extends WidgetConfig>(
  hass: HomeAssistant,
  layoutDef: LayoutDefinition | undefined,
  layout: LayoutConfig | undefined,
  item: T,
  onChange: (item: T) => void,
  context?: PlacementContext,
  /** The item's own Layout and Positioning fields (e.g. horizontal alignment), after these. */
  extra?: unknown,
) {
  if (!layoutDef?.placement || !layout) return nothing;
  return html`
    <div class="group" id="group-layout">
      <div class="group-title">${localize(hass, 'editor.sections.layout')}</div>
      ${renderPlacement(hass, layoutDef, layout, item, onChange, context)} ${extra ?? nothing}
    </div>
  `;
}
