import type { HassEntity, HomeAssistant } from '../src/types/ha';

export function mockEntity(entityId: string, state: string, attributes = {}): HassEntity {
  return {
    entity_id: entityId,
    state,
    attributes,
    last_changed: '',
    last_updated: '',
    context: { id: '', parent_id: null, user_id: null },
  };
}

export function mockHass(
  states: HassEntity[] = [],
  locale: Partial<HomeAssistant['locale']> = {},
): HomeAssistant {
  return {
    states: Object.fromEntries(states.map((s) => [s.entity_id, s])),
    connected: true,
    language: 'en',
    config: { time_zone: 'UTC' },
    locale: {
      language: 'en',
      number_format: 'language',
      time_format: 'language',
      date_format: 'language',
      ...locale,
    },
    themes: { default_theme: 'default', darkMode: false, themes: {} },
    localize: (key: string) => key,
    formatEntityState: (stateObj: HassEntity) => stateObj.state,
    // As HA: a space before units other than a bare degree or percent.
    formatEntityAttributeValue: (stateObj: HassEntity, attribute: string, value?: unknown) => {
      const raw = value ?? stateObj.attributes[attribute];
      const unit = attribute === 'temperature' ? stateObj.attributes.temperature_unit : undefined;
      return typeof unit === 'string' ? `${String(raw)} ${unit}` : String(raw);
    },
  } as unknown as HomeAssistant;
}
