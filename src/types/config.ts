import type { BackgroundConfig } from '../background/types';
import type { HeaderConfig } from '../header/types';
import type { LayoutConfig } from '../layouts/types';
import type { NightModeConfig } from '../night-mode';
import type { LovelaceCardConfig } from './ha';
import type { WidgetConfig } from '../widgets/types';
import type { CardVariablesConfig } from '../variables/config';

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
  /**
   * The configuration's own version (e.g. of a dashboard template it came from), written in
   * YAML only: the editor shows it but can't change it. Card-wide; saved right after `type`.
   */
  version?: string | number;
  /**
   * Named values for embedded cards (`{var:name}`): plain, `{va:...}` or HA templates. Card-wide:
   * shared by every configuration.
   */
  variables?: CardVariablesConfig;
  alternates?: NamedDisplayConfig[];
}
