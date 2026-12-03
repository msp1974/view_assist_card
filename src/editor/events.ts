import type { HeaderConfig, HeaderElementConfig } from '../header/types';
import type { WidgetConfig } from '../widgets/types';

/** Events passed between the editor's sub-elements. */
declare global {
  interface HASSDomEvents {
    'widgets-changed': { widgets: WidgetConfig[] };
    'edit-widget': { index: number };
    'widget-config-changed': { config: WidgetConfig };
    'go-back': undefined;
    'header-changed': { header: HeaderConfig | undefined };
    'edit-header-element': { index: number };
    'header-element-changed': { config: HeaderElementConfig };
  }
}

export {};
