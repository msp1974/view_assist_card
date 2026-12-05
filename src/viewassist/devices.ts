import type { HomeAssistant } from '../types/ha';
import type { VAInstance, VAInstances } from './types';

/**
 * The names of the View Assist devices set up in HA, sorted and unique, for the editor. They come
 * from View Assist's `window.viewassist.getAllInstances()` helper (view_assist.js), which calls the
 * `view_assist/get_all_instances` websocket command (core/websocket.py: every enabled display or
 * audio entry, so not the master config, as `{ config_entry_id, name }` with the entry title).
 * Without the helper (an older view_assist.js) the same command is called directly. Resolves to
 * an empty list when neither works.
 */
export async function loadViewAssistDeviceNames(
  hass: HomeAssistant | undefined,
): Promise<string[]> {
  let result: VAInstances | undefined;
  try {
    const helper = window.viewassist?.getAllInstances;
    result = helper
      ? await helper.call(window.viewassist)
      : await hass?.callWS<VAInstances>({ type: 'view_assist/get_all_instances' });
  } catch {
    return [];
  }
  const instances: unknown = result?.instances;
  if (!Array.isArray(instances)) return [];
  const names = (instances as VAInstance[])
    .map((instance) => instance?.name)
    .filter((name): name is string => typeof name === 'string' && name !== '');
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}
