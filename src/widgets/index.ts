/**
 * Widget registry. To add a widget: create `src/widgets/<name>.ts` exporting a definition made with
 * `defineWidget()`, add it to WIDGET_LIST below, and add its strings under `widgets.<name>` in the
 * language files.
 */
import { alertWidget } from './alert';
import { cardWidget } from './card';
import { cardGridWidget } from './card-grid';
import { clockWidget } from './clock';
import { htmlWidget } from './html';
import { timersWidget } from './timers';
import { todoWidget } from './todo';
import { weatherWidget } from './weather';
import type { WidgetDefinition } from './types';

export type { WidgetConfig, WidgetDefinition } from './types';

/** Order = order in the editor's add menu. The embedded-card item goes last. */
const WIDGET_LIST: readonly WidgetDefinition[] = [
  clockWidget,
  weatherWidget,
  timersWidget,
  todoWidget,
  alertWidget,
  htmlWidget,
  cardGridWidget,
  cardWidget,
];

const WIDGETS = new Map(WIDGET_LIST.map((widget) => [widget.type, widget]));

export const getWidget = (type: string): WidgetDefinition | undefined => WIDGETS.get(type);

export const widgetList = (): readonly WidgetDefinition[] => WIDGET_LIST;
