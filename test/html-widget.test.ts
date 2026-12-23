import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/view-assist-card';
import type { ViewAssistCard } from '../src/view-assist-card';
import { escapeHtml, isUnsafeUrl, sanitizeHtml } from '../src/utils/html';
import { flattenFormSections } from '../src/utils/form-sections';
import { scopedLocalize } from '../src/localize/localize';
import { resolveWidgetVars } from '../src/variables/widgets';
import { fillTextPlaceholders } from '../src/viewassist/placeholders';
import { POLL_INTERVAL_MS } from '../src/viewassist/store';
import { htmlWidget, type HtmlWidgetConfig } from '../src/widgets/html';
import type { CardVariables } from '../src/variables/controller';
import type { WidgetConfig } from '../src/widgets/types';
import { mockHass } from './helpers';

type Updatable = HTMLElement & {
  updateComplete: Promise<boolean>;
  config: HtmlWidgetConfig;
  variables?: CardVariables;
  hass?: unknown;
};

async function createCard(
  options: Record<string, unknown> = {},
  { preview = false, variables }: { preview?: boolean; variables?: Record<string, unknown> } = {},
) {
  const card = document.createElement('view-assist-card') as ViewAssistCard;
  card.setConfig({
    type: 'custom:view-assist-card',
    ...(variables ? { variables } : {}),
    layout: { type: 'grid', columns: 1, rows: 1 },
    widgets: [{ type: 'html', ...options }],
  } as never);
  card.hass = mockHass([]);
  card.preview = preview;
  document.body.appendChild(card);
  await card.updateComplete;
  const el = card.shadowRoot!.querySelector('va-card-widget-html') as Updatable;
  await el?.updateComplete;
  return { card, el };
}

/** A widget element on its own, to set `variables` directly. */
async function createWidget(config: Partial<HtmlWidgetConfig>, variables?: CardVariables) {
  const el = document.createElement('va-card-widget-html') as Updatable;
  el.config = { type: 'html', layout: 'full', ...config } as HtmlWidgetConfig;
  el.hass = mockHass([]);
  el.variables = variables;
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

const root = (el: HTMLElement) => el.shadowRoot!.querySelector('.html') as HTMLElement;
/** The user content's own shadow root. */
const content = (el: HTMLElement) =>
  (el.shadowRoot!.querySelector('.content') as HTMLElement).shadowRoot;
/** The user content as HTML, without the base style before it. */
const contentHtml = (el: HTMLElement) =>
  [...(content(el)?.children ?? [])]
    .slice(1)
    .map((node) => node.outerHTML)
    .join('');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
  document.body.innerHTML = '';
  window.viewassist = undefined;
  vi.useRealTimers();
});

describe('html sanitizing', () => {
  const clean = (source: string) => {
    const div = document.createElement('div');
    div.append(sanitizeHtml(source));
    return div.innerHTML;
  };

  it('keeps ordinary markup and styles', () => {
    expect(clean('<style>b { color: red }</style><p class="x">Hi <b>there</b></p>')).toBe(
      '<style>b { color: red }</style><p class="x">Hi <b>there</b></p>',
    );
    expect(clean('<a href="https://example.com/">x</a><img src="/local/a.png">')).toBe(
      '<a href="https://example.com/">x</a><img src="/local/a.png">',
    );
    expect(clean('<ha-icon icon="mdi:fire"></ha-icon>')).toBe(
      '<ha-icon icon="mdi:fire"></ha-icon>',
    );
  });

  it('removes scripts and embedding elements', () => {
    expect(clean('<p>a</p><script>alert(1)</script>')).toBe('<p>a</p>');
    expect(clean('<iframe src="https://x"></iframe><object></object><embed>')).toBe('');
    expect(clean('<base href="https://x/"><link rel="stylesheet" href="x"><meta>')).toBe('');
    expect(clean('<template><script>alert(1)</script></template>')).toBe('');
  });

  it('removes event handlers and script URLs', () => {
    expect(clean('<img src="x" onerror="alert(1)">')).toBe('<img src="x">');
    expect(clean('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(clean('<a href=" JaVa\tScRiPt:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(clean('<iframe srcdoc="x"></iframe><div srcdoc="x"></div>')).toBe('<div></div>');
    expect(clean('<a href="data:text/html,x">x</a>')).toBe('<a>x</a>');
    expect(clean('<img src="data:image/png;base64,AA">')).toBe(
      '<img src="data:image/png;base64,AA">',
    );
    expect(clean('<img srcset="a.png 1x, javascript:x 2x">')).toBe('<img>');
    expect(
      clean('<svg><a><animate attributeName="href" values="javascript:alert(1)"/></a></svg>'),
    ).toBe('<svg><a></a></svg>');
  });

  it('checks URLs', () => {
    expect(isUnsafeUrl('javascript:x')).toBe(true);
    expect(isUnsafeUrl('vbscript:x')).toBe(true);
    expect(isUnsafeUrl('java\nscript:x')).toBe(true);
    expect(isUnsafeUrl('/local/javascript:x')).toBe(false);
    expect(isUnsafeUrl('https://x/a.png')).toBe(false);
    expect(isUnsafeUrl('data:image/png;base64,AA')).toBe(false);
    expect(isUnsafeUrl('data:text/html,x')).toBe(true);
  });

  it('escapes text for HTML', () => {
    expect(escapeHtml(`<b class="x">'&'</b>`)).toBe(
      '&lt;b class=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;',
    );
  });
});

describe('text placeholders', () => {
  it('fills VA values and variables through a format, leaving absent kinds alone', () => {
    const va = { mode: 'normal' } as never;
    expect(
      fillTextPlaceholders('{va:mode} {var:a} {va:missing}', { va, vars: { a: '<i>' } }, (v) =>
        v.toUpperCase(),
      ),
    ).toBe('NORMAL <I> ');
    expect(fillTextPlaceholders('{va:mode} {var:a}', { vars: { a: 1 } })).toBe('{va:mode} 1');
  });

  it("leaves the html option for the widget when the card fills a widget's variables", () => {
    const widget = { type: 'html', html: '{var:a}', title: '{var:a}' } as WidgetConfig;
    expect(resolveWidgetVars(widget, {}, { a: 'X' })).toEqual({
      type: 'html',
      html: '{var:a}',
      title: 'X',
    });
  });
});

describe('html widget', () => {
  it('renders the HTML in its own shadow root, after a base style', async () => {
    const { el } = await createCard({ html: '<style>p { color: red }</style><p>Hello</p>' });
    expect(el.dataset.layout).toBe('full');
    expect(root(el).classList.contains('full')).toBe(true);
    expect(root(el).classList.contains('surface')).toBe(false);
    const nodes = [...content(el)!.children];
    expect(nodes.map((node) => node.localName)).toEqual(['style', 'style', 'p']);
    expect(nodes[0]!.textContent).toContain('max-width:100%');
    expect(nodes[2]!.textContent).toBe('Hello');
    // The widget's own styles stay out of the content.
    expect(el.shadowRoot!.querySelector('p')).toBeNull();
  });

  it('scrolls like a touchscreen: no scrollbars, swipe / drag, edge fades', async () => {
    const { el } = await createCard({ html: '<p>Long</p>' });
    const scroller = el.shadowRoot!.querySelector('.scroller') as HTMLElement;
    expect(scroller.classList.contains('touch-scroll')).toBe(true);
    // happy-dom has no layout; with content taller than the box, the bottom edge fades.
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 300 });
    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.classList.contains('fade-bottom')).toBe(true);
    scroller.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', clientY: 200 }),
    );
    scroller.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientY: 120 }),
    );
    expect(scroller.scrollTop).toBe(80);
  });

  it('shows arrows at the right for more content above / below, as indicators only', async () => {
    const { el } = await createCard({ html: '<p>Long</p>' });
    const area = el.shadowRoot!.querySelector('.touch-scroll-area')!;
    const scroller = area.querySelector('.scroller') as HTMLElement;
    const hints = [...area.querySelectorAll('.scroll-hint')];
    // After the box (CSS shows each from the box's fade classes); not buttons, and hidden from
    // screen readers, since they only indicate.
    expect(hints.map((hint) => hint.className)).toEqual(['scroll-hint up', 'scroll-hint down']);
    expect(scroller.nextElementSibling).toBe(hints[0]);
    for (const hint of hints) {
      expect(hint.localName).toBe('span');
      expect(hint.getAttribute('aria-hidden')).toBe('true');
      expect(hint.hasAttribute('tabindex')).toBe(false);
    }
    expect(area.querySelector('button')).toBeNull();
  });

  it('removes unsafe markup', async () => {
    const { el } = await createCard({
      html: '<p onclick="alert(1)">A</p><script>alert(1)</script>',
    });
    expect(contentHtml(el)).toBe('<p>A</p>');
  });

  it('fills card variables and View Assist values as escaped text', async () => {
    window.viewassist = { config: { mode: 'normal' }, server_time_delta: 0 } as never;
    const { el } = await createCard(
      { html: '<p title="{var:name}">{var:name} is {va:mode}</p>' },
      { variables: { name: '<b>"Bob"</b>' } },
    );
    const p = content(el)!.querySelector('p')!;
    expect(p.textContent).toBe('<b>"Bob"</b> is normal');
    expect(p.getAttribute('title')).toBe('<b>"Bob"</b>');
    expect(p.querySelector('b')).toBeNull();
  });

  it('follows View Assist values, keeping the content while it is unchanged', async () => {
    window.viewassist = { config: { mode: 'normal', muted: false }, server_time_delta: 0 } as never;
    const { card, el } = await createCard({ html: '<p>{va:mode}</p>' });
    const first = content(el)!.querySelector('p')!;
    expect(first.textContent).toBe('normal');

    // A VA change that doesn't touch the HTML's values, and a hass update: the same node.
    window.viewassist = { config: { mode: 'normal', muted: true }, server_time_delta: 0 } as never;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    card.hass = mockHass([]);
    await card.updateComplete;
    await el.updateComplete;
    expect(content(el)!.querySelector('p')).toBe(first);

    window.viewassist = { config: { mode: 'night' }, server_time_delta: 0 } as never;
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await el.updateComplete;
    expect(content(el)!.querySelector('p')!.textContent).toBe('night');
  });

  it("waits for a template's first result, then updates with the variables", async () => {
    const el = await createWidget({ html: '<p>{var:t}</p>' }, { values: {}, pending: true });
    expect(content(el)).toBeNull();
    el.variables = { values: { t: 'Ready' }, pending: false };
    await el.updateComplete;
    expect(content(el)!.querySelector('p')!.textContent).toBe('Ready');
    el.variables = { values: { t: 'Again' }, pending: false };
    await el.updateComplete;
    expect(content(el)!.querySelector('p')!.textContent).toBe('Again');
  });

  it('is a titled surface in panel mode', async () => {
    const { el } = await createCard({
      layout: 'panel',
      title: 'Notes',
      transparency: 70,
      html: '<p>x</p>',
    });
    expect(el.dataset.layout).toBe('panel');
    expect(root(el).classList.contains('surface')).toBe(true);
    expect(root(el).classList.contains('solid')).toBe(false);
    expect(el.shadowRoot!.querySelector('.title')!.textContent).toBe('Notes');
    const { el: untitled } = await createCard({ layout: 'panel', html: '<p>x</p>' });
    expect(untitled.shadowRoot!.querySelector('.title')).toBeNull();
    expect(root(untitled).classList.contains('solid')).toBe(true);
  });

  it('has a background in full mode only when asked, and no title', async () => {
    const { el } = await createCard({ show_background: true, title: 'Ignored', html: 'x' });
    expect(root(el).classList.contains('surface')).toBe(true);
    expect(el.shadowRoot!.querySelector('.title')).toBeNull();
  });

  it('applies the alignment; sizes are left to the HTML', async () => {
    const { el } = await createCard({ align: 'center', html: 'x' });
    expect(root(el).style.getPropertyValue('--html-align')).toBe('center');
    expect(root(el).style.getPropertyValue('--html-font-size')).toBe('');
  });

  it('starts a new widget with example HTML, saved in its html key', () => {
    expect(htmlWidget.stub).toEqual({
      type: 'html',
      html: '<div><span><ha-icon icon="mdi:star"/></span> Make something marvelous here!</div>',
    });
    // Not a default: it stays in the YAML, and a widget without html shows nothing.
    expect(htmlWidget.defaults).not.toHaveProperty('html');
  });

  it('renders the example as HTML: a star icon, then the text', async () => {
    const { el } = await createCard({ html: htmlWidget.stub.html });
    // Parsed as HTML: the self-closing custom element is closed by its parent.
    expect(contentHtml(el)).toBe(
      '<div><span><ha-icon icon="mdi:star"></ha-icon></span> Make something marvelous here!</div>',
    );
  });

  it('shows a hint without HTML only in the preview', async () => {
    const { el } = await createCard();
    expect(el.shadowRoot!.querySelector('.hint')).toBeNull();
    expect(contentHtml(el)).toBe('');
    const { el: preview } = await createCard({}, { preview: true });
    expect(preview.shadowRoot!.querySelector('.hint')!.textContent).toBe(
      'Add the HTML in Settings.',
    );
  });
});

describe('html definition', () => {
  it('validates options', () => {
    const ok = (config: Partial<HtmlWidgetConfig>) => () =>
      htmlWidget.validate!({ type: 'html', ...config });
    expect(ok({ html: '<p>x</p>', layout: 'panel', title: 'T' })).not.toThrow();
    // An old font_size is ignored (and dropped by the editor), not an error.
    expect(ok({ font_size: 'huge' } as never)).not.toThrow();
    expect(ok({ layout: 'big' as never })).toThrow('html: layout must be one of full, panel');
    expect(ok({ html: 3 as never })).toThrow('html: html must be text');
    expect(ok({ title: 3 as never })).toThrow('html: title must be text');
    expect(ok({ align: 'up' as never })).toThrow('html: align must be one of');
    expect(ok({ transparency: 200 })).toThrow('html: transparency must be');
    expect(ok({ show_background: 'yes' as never })).toThrow('html: show_background must be');
  });

  it("normalizes: drops the other mode's options and the removed font size", () => {
    expect(htmlWidget.normalize!({ type: 'html', font_size: 24 } as never)).toEqual({
      type: 'html',
    });
    expect(
      htmlWidget.normalize!({ type: 'html', title: 'T', transparency: 20, html: 'x' }),
    ).toEqual({ type: 'html', html: 'x' });
    expect(
      htmlWidget.normalize!({ type: 'html', show_background: true, transparency: 20 }),
    ).toEqual({ type: 'html', show_background: true, transparency: 20 });
    expect(
      htmlWidget.normalize!({ type: 'html', layout: 'panel', show_background: true, title: 'T' }),
    ).toEqual({ type: 'html', layout: 'panel', title: 'T' });
  });

  it('puts its fields in the layout, style and settings panels, by mode', () => {
    const t = scopedLocalize(undefined, 'widgets.html');
    const common = scopedLocalize(undefined, 'common');
    const names = (config: Partial<HtmlWidgetConfig>) => {
      const schema = htmlWidget.schema(t, { type: 'html', ...config }, common);
      expect(schema.map((s) => s.name)).toEqual(['layout', 'style', 'settings']);
      return flattenFormSections(schema).map((s) => s.name);
    };
    expect(names({})).toEqual(['align', 'layout', 'show_background', 'html']);
    expect(names({ show_background: true })).toEqual([
      'align',
      'layout',
      'show_background',
      'transparency',
      'html',
    ]);
    expect(names({ layout: 'panel' })).toEqual([
      'align',
      'layout',
      'transparency',
      'title',
      'html',
    ]);
  });

  it('edits the HTML in a code editor without a template preview', () => {
    const t = scopedLocalize(undefined, 'widgets.html');
    const common = scopedLocalize(undefined, 'common');
    const field = flattenFormSections(htmlWidget.schema(t, { type: 'html' }, common)).find(
      (s) => s.name === 'html',
    );
    expect(field).toMatchObject({ selector: { template: { preview: false } } });
  });

  it('describes itself by its title and mode', () => {
    const t = scopedLocalize(undefined, 'widgets.html');
    expect(htmlWidget.describe!(t, { type: 'html' })).toBe('HTML · Full page');
    expect(htmlWidget.describe!(t, { type: 'html', layout: 'panel', title: 'Notes' })).toBe(
      'Notes · Panel',
    );
  });
});
