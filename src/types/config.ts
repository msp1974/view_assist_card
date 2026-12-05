import type { BackgroundConfig } from '../background/types';
import type { HeaderConfig } from '../header/types';
import type { LayoutConfig } from '../layouts/types';
import type { NightModeConfig } from '../night-mode';
import type { LovelaceCardConfig } from './ha';
import type { WidgetConfig } from '../widgets/types';

/** One display configuration: everything the card draws. `layout` may be shorthand. */
export interface DisplayConfig {
  background?: BackgroundConfig | string;
  header?: HeaderConfig;
  layout?: string | LayoutConfig;
  widgets?: WidgetConfig[];
  night_mode?: NightModeConfig;
}

/** An alternate configuration, drawn on the View Assist devices it lists (configs.ts). */
export interface NamedDisplayConfig extends DisplayConfig {
  name: string;
  /** View Assist device names (`config.core.name`, the integration entry's name). */
  devices?: string[];
}

/**
 * Card config as written in YAML. The top-level display keys are the default configuration
 * (named `default`); `alternates` holds any further named ones (see configs.ts).
 */
export interface ViewAssistCardConfig extends LovelaceCardConfig, DisplayConfig {
  alternates?: NamedDisplayConfig[];
}
