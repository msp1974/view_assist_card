import { describe, expect, it } from 'vitest';
import { resolveStatusItems } from '../src/viewassist/status-items';
import type { VAStatus } from '../src/viewassist/types';
import { mockEntity, mockHass } from './helpers';

const status = (overrides: Partial<VAStatus> = {}): VAStatus => ({
  entity_id: 'sensor.kitchen_va',
  status_icons: [],
  config: {
    core: { mic_device: 'assist_satellite.kitchen', mediaplayer_device: 'media_player.kitchen' },
    dashboard: { dashboard: '/view-assist', home: '/view-assist/clock' },
  },
  ...overrides,
});

const hass = mockHass([
  mockEntity('sensor.kitchen_va', 'normal', { mute_switch: ['switch.kitchen_mute'] }),
  mockEntity('light.kitchen', 'off', { friendly_name: 'Kitchen light' }),
  mockEntity('button.kitchen_wake', 'unknown'),
]);

const resolve = (s: VAStatus, currentView = 'clock') =>
  resolveStatusItems(s, hass, { currentView });

describe('View Assist status items', () => {
  it('is empty without a View Assist device', () => {
    expect(resolveStatusItems(undefined, hass)).toEqual([]);
    expect(resolveStatusItems({ status_icons: ['mic'] }, hass)).toEqual([]);
  });

  it('maps system items to the same icons and actions as the VA dashboard', () => {
    const items = resolve(status({ status_icons: ['mic', 'dnd', 'hold', 'mediaplayer', 'wake'] }));
    expect(items.map((i) => i.icon)).toEqual([
      'mdi:microphone-off',
      'mdi:minus-circle',
      'mdi:hand-back-left',
      'mdi:volume-off',
      'mdi:button-pointer',
    ]);
    expect(items[0].action.tap_action).toEqual({
      action: 'perform-action',
      perform_action: 'homeassistant.turn_off',
      data: { entity_id: 'switch.kitchen_mute' }, // list-wrapped attribute unwrapped
    });
    expect(items[1].action.tap_action).toMatchObject({
      perform_action: 'view_assist.set_state',
      data: { entity_id: 'sensor.kitchen_va', do_not_disturb: false },
    });
    expect(items[3].action.tap_action).toMatchObject({
      perform_action: 'media_player.volume_mute',
      data: { entity_id: 'media_player.kitchen', is_volume_muted: false },
    });
    expect(items[4].action.tap_action).toMatchObject({
      perform_action: 'button.press',
      data: { entity_id: 'button.kitchen_wake' },
    });
  });

  it("navigates weather, camera and music to the device's configured views", () => {
    const dashboard = {
      dashboard: '/my-dash',
      weather: '/my-dash/forecast',
      camera: 'cams',
      music: '/other/player',
    };
    const items = resolve(
      status({
        status_icons: ['weather', 'camera', 'music'],
        config: { ...status().config, dashboard },
      }),
    );
    expect(items.map((i) => i.action.tap_action)).toEqual(
      ['/my-dash/forecast', 'cams', '/other/player'].map((path) => ({
        action: 'perform-action',
        perform_action: 'view_assist.navigate',
        data: { device: 'sensor.kitchen_va', path },
      })),
    );
    // Hidden on their own view, by the configured path.
    const onForecast = resolve(
      status({ status_icons: ['weather', 'music'], config: { ...status().config, dashboard } }),
      'forecast',
    );
    expect(onForecast.map((i) => i.key)).toEqual(['music']);
  });

  it('assumes no dashboard path: without one, those icons are not tappable', () => {
    const items = resolve(
      status({
        status_icons: ['weather', 'camera', 'music', 'view:music|music', 'view:/lovelace/0'],
        config: { ...status().config, dashboard: {} },
      }),
    );
    expect(items.map((i) => i.action.tap_action.action)).toEqual([
      'none',
      'none',
      'none',
      'none',
      'perform-action',
    ]);
    expect(items[4].action.tap_action).toMatchObject({ data: { path: '/lovelace/0' } });
  });

  it('supports view:, entity: and service: items', () => {
    const items = resolve(
      status({
        status_icons: [
          'view:music|music-note',
          'view:/lovelace/0',
          'entity:light.kitchen|lightbulb,lightbulb-off',
          'service:script.goodnight|weather-night',
        ],
      }),
    );
    expect(items.map((i) => i.icon)).toEqual([
      'mdi:music-note',
      'mdi:view-dashboard',
      'mdi:lightbulb-off', // entity is off
      'mdi:weather-night',
    ]);
    expect(items[0].action.tap_action).toMatchObject({ data: { path: '/view-assist/music' } });
    expect(items[1].action.tap_action).toMatchObject({ data: { path: '/lovelace/0' } });
    expect(items[2].action).toEqual({ entity: 'light.kitchen', tap_action: { action: 'toggle' } });
    expect(items[2].label).toBe('Kitchen light');
    expect(items[3].action.tap_action).toEqual({
      action: 'perform-action',
      perform_action: 'script.goodnight',
      data: {},
    });
  });

  it('flags unknown names like the dashboard', () => {
    const [item] = resolve(status({ status_icons: ['bogus'] }));
    expect(item).toMatchObject({ icon: 'mdi:alert-circle-outline', unknown: true });
    expect(item.action.tap_action.action).toBe('none');
  });

  it('hides items for the current view, including home', () => {
    const s = status({ status_icons: ['weather', 'home', 'view:music|music', 'mic'] });
    expect(resolve(s, 'weather').map((i) => i.key)).toEqual(['home', 'view:music|music', 'mic']);
    expect(resolve(s, 'clock').map((i) => i.key)).toEqual(['weather', 'view:music|music', 'mic']);
    expect(resolve(s, 'music').map((i) => i.key)).toEqual(['weather', 'home', 'mic']);
  });

  it("leaves out VA's menu: its button and the items it opens (the menu element replaces it)", () => {
    const s = status({
      status_icons: ['mic', 'menu'],
      menu_items: ['camera', 'music'],
      menu_active: true,
      config: {
        ...status().config,
        dashboard: {
          ...status().config!.dashboard,
          display_settings: { menu_config: 'menu_enabled_button_visible' },
        },
      },
    } as VAStatus);
    expect(resolve(s).map((i) => i.key)).toEqual(['mic']);
  });
});
