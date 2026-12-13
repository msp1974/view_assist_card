import { css, LitElement, type CSSResultGroup, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import type { HomeAssistant } from '../types/ha';
import { safeDefine } from '../utils/define';
import { hasConfigOrEntitiesChanged } from '../utils/has-changed';
import type { CardVariables } from '../variables/controller';
import type { VAStatus } from '../viewassist/types';
import type { WidgetConfig, WidgetDefinition } from './types';

/**
 * Base class for widget elements.
 *
 * The card passes `hass` down on every state change, so each widget filters updates itself: override
 * `entities` to list the entity ids the widget renders, and only changes to those (plus
 * locale/theme/connection) trigger a re-render. Own `@state()` and `va` changes always re-render.
 *
 * `config` arrives with the definition's defaults already applied.
 */
export abstract class VAWidget<C extends WidgetConfig = WidgetConfig> extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;

  @property({ attribute: false }) public config!: C;

  /** Live View Assist device status, or undefined when not on a View Assist device. */
  @property({ attribute: false }) public va?: VAStatus;

  /**
   * The card's variables (`{var:name}`), for widgets embedding cards. Other widgets ignore it:
   * a change alone doesn't re-render them.
   */
  @property({ attribute: false }) public variables?: CardVariables;

  /** True while shown in the card editor preview: no side effects (actions etc.). */
  @property({ type: Boolean }) public preview = false;

  /** Entity ids this widget displays. */
  protected get entities(): readonly string[] {
    return [];
  }

  protected override shouldUpdate(changedProps: PropertyValues): boolean {
    if (!this.config) return false;
    if (changedProps.has('variables')) {
      if (changedProps.size === 1) return false;
      const rest = new Map(changedProps);
      rest.delete('variables');
      return hasConfigOrEntitiesChanged(rest, this.hass, this.entities);
    }
    return hasConfigOrEntitiesChanged(changedProps, this.hass, this.entities);
  }

  static override styles: CSSResultGroup = css`
    /*
     * A flex column, so a grid item anchored to the top, middle or bottom of its box
     * (--va-item-align, from the grid placement) can draw its content at its own height
     * (--va-item-height: auto) there. Unset, the content fills the host as before.
     */
    :host {
      display: flex;
      flex-direction: column;
      justify-content: var(--va-item-align, flex-start);
      min-width: 0;
    }
  `;
}

/** Register a widget's element and return its definition for the registry. */
export function defineWidget<C extends WidgetConfig>(
  definition: WidgetDefinition<C>,
  element: CustomElementConstructor,
): WidgetDefinition<C> {
  safeDefine(definition.element, element);
  return definition;
}
