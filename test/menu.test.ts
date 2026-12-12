import { afterEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import { entityIconColor, resolveCardMenuItems } from '../src/viewassist/card-menu';
import type { VAStatus } from '../src/viewassist/types';
import { mockEntity, mockHass } from './helpers';

type Updatable = HTMLElement & { updateComplete: Promise<boolean>; requestUpdate(): void };

/** The device's menu on, with its button shown: the only time the menu element shows. */
const MENU_ON: VAStatus = {
  config: { dashboard: { display_settings: { menu_config: 'menu_enabled_button_visible' } } },
};

const STATUS: VAStatus = {
  entity_id: 'sensor.kitchen_va',
  config: {
    dashboard: {
      ...MENU_ON.config!.dashboard,
      // As View Assist's Menu options save them.
      menu: [
        { name: 'Home', icon: 'mdi:home', action: 'navigate', view: '/view-assist/clock' },
        {
          name: 'Kitchen',
          icon: 'mdi:lightbulb',
          action: 'toggle_entity',
          entity: 'light.kitchen',
        },
        { name: 'Weather', action: 'navigate', view: 'view-assist/weather' },
      ],
    },
  },
};

const hass = mockHass([mockEntity('light.kitchen', 'off', { friendly_name: 'Kitchen light' })]);

async function createCard(config: Record<string, unknown>, status?: VAStatus) {
  window.viewassist = status ? { config: status } : undefined;
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({ type: 'custom:view-assist-card', ...config });
  card.hass = hass;
  document.body.appendChild(card);
  await card.updateComplete;
  const menu = card.shadowRoot!.querySelector('va-card-menu') as Updatable | null;
  await menu?.updateComplete;
  return { card, menu };
}

const rows = (menu: Updatable) =>
  [...menu.shadowRoot!.querySelectorAll('.item')].map((row) => [
    row.querySelector('.label')!.textContent,
    (row.querySelector('ha-icon') as (HTMLElement & { icon: string }) | null)?.icon ?? null,
  ]);

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
});

describe('header menu element', () => {
  it('is a header element with a position (default right) and an optional name', async () => {
    const { getHeaderElement } = await import('../src/header/elements');
    const { resolveHeader } = await import('../src/header/config');
    const menu = getHeaderElement('menu')!;
    expect(menu.defaults.position).toBe('right');
    expect(menu.tapAction).toBe(false);
    expect(menu.stub).toEqual({ type: 'menu' });
    // The panel transparency is a slider in the editor (default 10%); name is YAML only.
    expect((menu.defaults as { transparency?: number }).transparency).toBe(10);
    expect(menu.schema((k) => k, { type: 'menu' })).toEqual([
      {
        name: 'transparency',
        selector: expect.objectContaining({
          number: expect.objectContaining({ mode: 'slider', min: 0, max: 100 }),
        }),
      },
    ]);
    expect(menu.describe!((k) => k, { type: 'menu', name: 'More' })).toBe('More');
    expect(
      resolveHeader({ menu: { name: 'More' } })!.elements.find(
        (element) => element.type === 'menu',
      ),
    ).toEqual({ type: 'menu', show: true, name: 'More', position: 'right', transparency: 10 });
    // The panel sizes itself now: an old width is dropped by the editor.
    expect(menu.normalize!({ type: 'menu', width: 50 } as never)).toEqual({ type: 'menu' });
    expect(() => resolveHeader({ menu: { transparency: 120 } } as never)).toThrow(
      /transparency must be a number from 0 to 100/,
    );
    expect(() => resolveHeader({ menu: { name: 3 } } as never)).toThrow(/name must be text/);
  });
});

const navigateTo = (path: string) => ({
  tap_action: {
    action: 'perform-action',
    perform_action: 'view_assist.navigate',
    data: { device: 'sensor.kitchen_va', path },
  },
});

describe('card menu items', () => {
  it("colours a toggle's icon from its entity's state with the theme's state colours", () => {
    const states = mockHass([
      mockEntity('light.on', 'on'),
      mockEntity('light.off', 'off'),
      mockEntity('cover.open', 'open'),
      mockEntity('lock.front', 'locked'),
      mockEntity('switch.gone', 'unavailable'),
    ]);
    expect(entityIconColor(states, 'light.on')).toBe(
      'var(--state-light-active-color, var(--state-active-color, var(--primary-color)))',
    );
    expect(entityIconColor(states, 'light.off')).toBe(
      'var(--state-light-inactive-color, var(--state-inactive-color, var(--state-icon-color)))',
    );
    expect(entityIconColor(states, 'cover.open')).toContain('--state-cover-active-color');
    expect(entityIconColor(states, 'lock.front')).toContain('--state-lock-inactive-color');
    expect(entityIconColor(states, 'switch.gone')).toBe(
      'var(--state-unavailable-color, var(--disabled-text-color))',
    );
    // Unknown entity, no entity or no hass: the default icon colour.
    expect(entityIconColor(states, 'light.missing')).toBeUndefined();
    expect(entityIconColor(states, undefined)).toBeUndefined();
    expect(entityIconColor(undefined, 'light.on')).toBeUndefined();
  });

  it('turns each config.dashboard.menu item into a VA navigate or a toggle, in order', () => {
    const items = resolveCardMenuItems(STATUS, '/lovelace/0');
    expect(items.map((i) => [i.name, i.icon, i.action, i.active])).toEqual([
      ['Home', 'mdi:home', navigateTo('/view-assist/clock'), false],
      [
        'Kitchen',
        'mdi:lightbulb',
        {
          tap_action: {
            action: 'perform-action',
            perform_action: 'homeassistant.toggle',
            target: { entity_id: 'light.kitchen' },
          },
        },
        false,
      ],
      // The view exactly as written: no leading slash added.
      ['Weather', undefined, navigateTo('view-assist/weather'), false],
    ]);
  });

  it('marks the page the browser is on', () => {
    const active = (path: string) =>
      resolveCardMenuItems(STATUS, path)
        .filter((i) => i.active)
        .map((i) => i.name);
    expect(active('/view-assist/clock')).toEqual(['Home']);
    expect(active('/view-assist/weather/')).toEqual(['Weather']);
    expect(active('/view-assist/info')).toEqual([]);
  });

  it('skips unknown or incomplete items, names the rest, and is empty off-device', () => {
    const status: VAStatus = {
      entity_id: 'sensor.kitchen_va',
      config: {
        dashboard: {
          menu: [
            { name: 'No action', icon: 'mdi:help' },
            { name: 'Other', action: 'url', view: '/x' },
            { name: 'No view', action: 'navigate' },
            { name: 'No entity', action: 'toggle_entity', view: '/x' },
            { action: 'navigate', view: '/lovelace/2' },
            { action: 'toggle_entity', entity: 'switch.fan' },
            'oops' as never,
          ],
        },
      },
    };
    expect(resolveCardMenuItems(status, '/').map((i) => i.name)).toEqual([
      '/lovelace/2',
      'switch.fan',
    ]);
    // Without the device's entity there is nothing to navigate.
    expect(resolveCardMenuItems({ config: status.config }, '/').map((i) => i.name)).toEqual([
      'switch.fan',
    ]);
    expect(resolveCardMenuItems(undefined)).toEqual([]);
    expect(resolveCardMenuItems({ entity_id: 'sensor.kitchen_va' })).toEqual([]);
  });
});

const menuHeader = (element: Record<string, unknown> = {}) => ({
  header: { menu: element },
});

/** The header's menu button. */
const menuButton = (card: ViewAssistCard) =>
  card
    .shadowRoot!.querySelector('va-card-header')!
    .shadowRoot!.querySelector('.menu-button') as HTMLElement | null;

async function openMenu(card: ViewAssistCard, menu: Updatable) {
  menuButton(card)!.click();
  await menu.updateComplete;
}

describe('card menu', () => {
  it("shows the button only while the device's menu is on with its button visible", async () => {
    for (const menu_config of ['menu_disabled', 'menu_enabled_button_hidden', null]) {
      const { card } = await createCard(menuHeader(), {
        config: { dashboard: { display_settings: { menu_config } } },
      });
      expect(menuButton(card)).toBeNull();
      document.body.innerHTML = '';
    }
    const { card } = await createCard(menuHeader(), MENU_ON);
    expect(menuButton(card)).not.toBeNull();
  });

  it("is the only menu icon: the status icons never show VA's menu button", async () => {
    const vaMenu = (card: ViewAssistCard) =>
      card
        .shadowRoot!.querySelector('va-card-header')!
        .shadowRoot!.querySelector('.status-icon[data-item="menu"]');
    const status: VAStatus = { ...MENU_ON, entity_id: 'sensor.kitchen_va', status_icons: ['menu'] };
    const { card } = await createCard({ header: {} }, status);
    expect(menuButton(card)).not.toBeNull();
    expect(vaMenu(card)).toBeNull();
    document.body.innerHTML = '';
    const off = await createCard({ header: { menu: { show: false } } }, status);
    expect(vaMenu(off.card)).toBeNull();
  });

  it('renders no menu while the menu element is off', async () => {
    const { menu } = await createCard({
      header: { menu: { show: false } },
    });
    expect(menu).toBeNull();
  });

  it('shows the button in its zone, with the name beside the icon', async () => {
    const { card } = await createCard(
      { header: { menu: { position: 'left', name: 'More' } } },
      MENU_ON,
    );
    const button = menuButton(card)!;
    expect(button.closest('.zone')!.classList.contains('left')).toBe(true);
    expect(button.querySelector('.menu-name')!.textContent).toBe('More');
    expect(button.getAttribute('aria-label')).toBe('More');
    document.body.innerHTML = '';
    const plain = await createCard(menuHeader(), MENU_ON);
    expect(menuButton(plain.card)!.querySelector('.menu-name')).toBeNull();
    expect(menuButton(plain.card)!.getAttribute('aria-label')).toBe('Open menu');
    expect(menuButton(plain.card)!.closest('.zone')!.classList.contains('right')).toBe(true);
  });

  it('opens a panel listing the items, and closes', async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    const panel = menu!.shadowRoot!.querySelector('.panel') as HTMLElement;
    expect(menu!.hasAttribute('open')).toBe(false);
    expect(panel.hasAttribute('inert')).toBe(true);

    await openMenu(card, menu!);
    expect(menu!.hasAttribute('open')).toBe(true);
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(rows(menu!)).toEqual([
      ['Home', 'mdi:home'],
      ['Kitchen', 'mdi:lightbulb'],
      ['Weather', null],
    ]);

    // The backdrop closes it.
    (menu!.shadowRoot!.querySelector('.scrim') as HTMLElement).click();
    await menu!.updateComplete;
    expect(menu!.hasAttribute('open')).toBe(false);

    // So do the close button and Escape.
    await openMenu(card, menu!);
    (menu!.shadowRoot!.querySelector('.close') as HTMLElement).click();
    await menu!.updateComplete;
    expect(menu!.hasAttribute('open')).toBe(false);
    await openMenu(card, menu!);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await menu!.updateComplete;
    expect(menu!.hasAttribute('open')).toBe(false);
  });

  it("draws the panel as see-through as the element's transparency", async () => {
    const opacity = async (transparency?: number) => {
      document.body.innerHTML = '';
      const { card, menu } = await createCard(
        menuHeader(transparency === undefined ? {} : { transparency }),
        STATUS,
      );
      await openMenu(card, menu!);
      const panel = menu!.shadowRoot!.querySelector('.panel') as HTMLElement;
      return [
        panel.style.getPropertyValue('--va-card-menu-opacity'),
        panel.classList.contains('solid'),
      ];
    };
    // 10% by default.
    expect(await opacity()).toEqual(['90%', true]);
    expect(await opacity(0)).toEqual(['100%', true]);
    expect(await opacity(40)).toEqual(['60%', true]);
    // Mostly see-through: the card's own (light over an image) text colours.
    expect(await opacity(80)).toEqual(['20%', false]);
  });

  it('comes in from the side of its button, or from the top for a centred one', async () => {
    const { menuSide } = await import('../src/menu/menu');
    expect([menuSide('left'), menuSide('center'), menuSide('right'), menuSide(undefined)]).toEqual([
      'left',
      'top',
      'right',
      'right',
    ]);
    for (const [position, side] of [
      ['right', 'right'],
      ['left', 'left'],
      ['center', 'top'],
    ]) {
      const { menu } = await createCard(menuHeader({ position }), STATUS);
      // Set before opening, so the closed panel already waits on that side.
      expect(menu!.getAttribute('side')).toBe(side);
      document.body.innerHTML = '';
    }
  });

  it('is the card width from the top, its items wrapping across it', async () => {
    const { card, menu } = await createCard(menuHeader({ position: 'center' }), STATUS);
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 200 } as DOMRect);
    await openMenu(card, menu!);
    // Not measured: the stylesheet makes it the card's width.
    expect((menu!.shadowRoot!.querySelector('.panel') as HTMLElement).style.width).toBe('');
    rect.mockRestore();
    const css = String(
      (customElements.get('va-card-menu') as unknown as { styles: unknown }).styles,
    );
    expect(css).toMatch(/:host\(\[side='top'\]\) \.items \{[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/:host\(\[side='top'\]\) \{[^}]*translateY\(-100%\)/);
    expect(css).toMatch(/:host\(\[side='left'\]\) \{[^}]*translateX\(-100%\)/);
  });

  it('is as wide as its widest content plus 30%', async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    const panel = () => menu!.shadowRoot!.querySelector('.panel') as HTMLElement;
    // happy-dom doesn't lay out: report a max-content width of 200px for the panel.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { width: this.style.width ? 999 : 200 } as DOMRect;
      });
    await openMenu(card, menu!);
    expect(panel().style.width).toBe('260px');
    // Measured afresh (from max-content) on the next render.
    rect.mockImplementation(function (this: HTMLElement) {
      return { width: this.style.width ? 999 : 100 } as DOMRect;
    });
    menu!.requestUpdate();
    await menu!.updateComplete;
    expect(panel().style.width).toBe('130px');
    rect.mockRestore();
  });

  it('focuses without scrolling, so the panel slides in only as far as it needs', async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    const close = menu!.shadowRoot!.querySelector('.close') as HTMLElement;
    const focus = vi.spyOn(close, 'focus');
    await openMenu(card, menu!);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    const css = String(
      (customElements.get('va-card-menu') as unknown as { styles: unknown }).styles,
    );
    expect(css).toContain('overflow: clip');
  });

  it("closes after the device's menu timeout without a choice", async () => {
    vi.useFakeTimers();
    try {
      const withTimeout = (menu_timeout: number | undefined): VAStatus => ({
        ...STATUS,
        config: {
          dashboard: {
            ...STATUS.config!.dashboard,
            display_settings: { menu_config: 'menu_enabled_button_visible', menu_timeout },
          },
        },
      });
      const { card, menu } = await createCard(menuHeader(), withTimeout(5));
      await openMenu(card, menu!);
      await vi.advanceTimersByTimeAsync(4900);
      expect(menu!.hasAttribute('open')).toBe(true);
      await vi.advanceTimersByTimeAsync(200);
      expect(menu!.hasAttribute('open')).toBe(false);

      // Each opening starts afresh; closing first stops the timer.
      await openMenu(card, menu!);
      await vi.advanceTimersByTimeAsync(3000);
      (menu!.shadowRoot!.querySelector('.close') as HTMLElement).click();
      await menu!.updateComplete;
      await openMenu(card, menu!);
      await vi.advanceTimersByTimeAsync(3000);
      expect(menu!.hasAttribute('open')).toBe(true);
      document.body.innerHTML = '';

      // 0 or unset: no limit.
      for (const timeout of [0, undefined]) {
        const other = await createCard(menuHeader(), withTimeout(timeout));
        await openMenu(other.card, other.menu!);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(other.menu!.hasAttribute('open')).toBe(true);
        document.body.innerHTML = '';
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs an item's action and closes", async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    const actions = vi.fn();
    card.addEventListener('hass-action', (ev) => actions((ev as CustomEvent).detail));
    await openMenu(card, menu!);
    (menu!.shadowRoot!.querySelector('[data-index="1"]') as HTMLElement).click();
    await menu!.updateComplete;
    expect(actions).toHaveBeenCalledWith({
      action: 'tap',
      config: {
        tap_action: {
          action: 'perform-action',
          perform_action: 'homeassistant.toggle',
          target: { entity_id: 'light.kitchen' },
        },
      },
    });
    expect(menu!.hasAttribute('open')).toBe(false);
  });

  it("draws a toggle's icon in its entity's state colour, and follows the state", async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    await openMenu(card, menu!);
    const icon = (index: number) =>
      menu!.shadowRoot!.querySelector(`[data-index="${index}"] ha-icon`) as HTMLElement;
    expect(icon(0).classList.contains('state')).toBe(false);
    expect(icon(1).classList.contains('state')).toBe(true);
    expect(icon(1).style.getPropertyValue('--va-card-menu-item-icon-color')).toContain(
      '--state-light-inactive-color',
    );
    card.hass = mockHass([mockEntity('light.kitchen', 'on')]);
    await card.updateComplete;
    await menu!.updateComplete;
    expect(icon(1).style.getPropertyValue('--va-card-menu-item-icon-color')).toContain(
      '--state-light-active-color',
    );
  });

  it('runs no actions in the editor preview, and explains where items come from', async () => {
    const { card, menu } = await createCard(menuHeader(), STATUS);
    card.preview = true;
    await card.updateComplete;
    const actions = vi.fn();
    card.addEventListener('hass-action', actions);
    await openMenu(card, menu!);
    (menu!.shadowRoot!.querySelector('[data-index="0"]') as HTMLElement).click();
    expect(actions).not.toHaveBeenCalled();

    document.body.innerHTML = '';
    const offDevice = await createCard(menuHeader());
    // Off-device the button shows only in the editor preview.
    expect(menuButton(offDevice.card)).toBeNull();
    offDevice.card.preview = true;
    await offDevice.card.updateComplete;
    await (offDevice.card.shadowRoot!.querySelector('va-card-header') as Updatable).updateComplete;
    await openMenu(offDevice.card, offDevice.menu!);
    expect(offDevice.menu!.shadowRoot!.querySelector('.empty')!.textContent).toContain(
      'Menu options',
    );
  });
});
