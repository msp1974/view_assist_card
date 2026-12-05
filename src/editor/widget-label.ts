import { scopedLocalize } from '../localize/localize';
import type { HomeAssistant } from '../types/ha';
import { getWidget, type WidgetConfig } from '../widgets';
import { isCardItem } from '../widgets/card';

/** A widget's name, or an embedded card's type (as in the widget list), for editor pictures. */
export function widgetLabel(hass: HomeAssistant | undefined, widget: WidgetConfig): string {
  const definition = getWidget(widget.type);
  if (!definition) return widget.type;
  const t = scopedLocalize(hass, `widgets.${widget.type}`);
  return isCardItem(widget)
    ? (definition.describe?.(t, { ...definition.defaults, ...widget }) ?? t('name'))
    : t('name');
}
