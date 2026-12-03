import { mdiTune, mdiViewGridOutline } from '@mdi/js';
import { html, nothing } from 'lit';
import type { LayoutConfig, LayoutDefinition } from '../layouts';
import { localize, scopedLocalize, tryLocalize } from '../localize/localize';
import type { HaFormSchema, HomeAssistant } from '../types/ha';
import type { WidgetConfig } from '../widgets';
import './tabs';
import type { Tab } from './tabs';

/** Item sub-editor tabs: the item's own options, and its position (only in placing layouts). */
export type ItemTab = 'options' | 'position';

/** Which tab to show: the position tab only exists while the layout places items. */
export const activeItemTab = (
  layoutDef: LayoutDefinition | undefined,
  selected: ItemTab,
): ItemTab => (layoutDef?.placement ? selected : 'options');

/**
 * The Options / Position tab bar for a widget or card sub-editor. Nothing for layouts that arrange
 * items themselves, where the editor shows only the options.
 */
export function renderItemTabs(
  hass: HomeAssistant,
  layoutDef: LayoutDefinition | undefined,
  selected: ItemTab,
  onSelect: (tab: ItemTab) => void,
) {
  if (!layoutDef?.placement) return nothing;
  const tabs: Tab[] = [
    { id: 'options', label: localize(hass, 'editor.item_tabs.options'), icon: mdiTune },
    {
      id: 'position',
      label: localize(hass, `layouts.${layoutDef.type}.placement.title`),
      icon: mdiViewGridOutline,
    },
  ];
  return html`
    <va-card-editor-tabs
      .tabs=${tabs}
      .selected=${selected}
      @tab-changed=${(ev: CustomEvent<{ id: ItemTab }>) => {
        ev.stopPropagation();
        onSelect(ev.detail.id);
      }}
    ></va-card-editor-tabs>
  `;
}

/**
 * The active layout's item placement fields (e.g. grid box and size) for a widget or card
 * editor. Renders nothing for layouts that don't place items. `onChange` receives the item with
 * its new `placement` (removed when back to automatic).
 */
export function renderPlacement<T extends WidgetConfig>(
  hass: HomeAssistant,
  layoutDef: LayoutDefinition | undefined,
  layout: LayoutConfig | undefined,
  item: T,
  onChange: (item: T) => void,
) {
  const placement = layoutDef?.placement;
  if (!placement || !layout) return nothing;
  const scope = `layouts.${layoutDef.type}.placement`;
  const form = placement.toForm(item.placement, layout);
  return html`
    <ha-form
      .hass=${hass}
      .data=${form}
      .schema=${placement.schema(scopedLocalize(hass, scope), layout, form)}
      .computeLabel=${(schema: HaFormSchema) => localize(hass, `${scope}.fields.${schema.name}`)}
      .computeHelper=${(schema: HaFormSchema) => tryLocalize(hass, `${scope}.helpers.${schema.name}`)}
      @value-changed=${(ev: CustomEvent<{ value: Record<string, unknown> }>) => {
        ev.stopPropagation();
        const next = { ...item };
        const value = placement.fromForm(ev.detail.value, layout);
        if (value) next.placement = value;
        else delete next.placement;
        onChange(next);
      }}
    ></ha-form>
  `;
}
