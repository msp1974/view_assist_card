import type { BackgroundConfig } from '../background/types';
import type { HeaderConfig } from '../header/types';
import type { LayoutConfig } from '../layouts/types';
import type { NightModeConfig } from '../night-mode';
import type { LovelaceCardConfig } from './ha';
import type { WidgetConfig } from '../widgets/types';

/** Card config as written in YAML. `layout` may be shorthand (`layout: stack`). */
export interface ViewAssistCardConfig extends LovelaceCardConfig {
  background?: BackgroundConfig | string;
  header?: HeaderConfig;
  layout?: string | LayoutConfig;
  widgets?: WidgetConfig[];
  night_mode?: NightModeConfig;
}
