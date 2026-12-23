# View Assist Card – Development Guidelines

A Home Assistant Lovelace custom card written in TypeScript + Lit, bundled into a single minified
ES module (`dist/view_assist_card.js`) that ships inside the View Assist integration
(`custom_components/view_assist/js_modules/`).

The design standard is the **Home Assistant frontend itself** (`home-assistant/frontend`, mainly
`src/panels/lovelace/cards/` and `src/panels/lovelace/editor/config-elements/`). When unsure how
something should look or behave, copy the approach of a core card such as `hui-tile-card`,
`hui-entity-card` or `hui-button-card`. Do not use other custom cards as the reference.

## Commands

| Command                     | Purpose                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `npm start`                 | Watch build (unminified + sourcemaps), served at `http://<host>:5000/view_assist_card.js` |
| `npm run build`             | typecheck → lint → minified production bundle in `dist/`                                  |
| `npm run build:only`        | Production bundle without checks                                                          |
| `npm test`                  | Vitest unit tests (happy-dom)                                                             |
| `npm run typecheck`         | `tsc --noEmit`                                                                            |
| `npm run lint` / `lint:fix` | ESLint (typescript-eslint, lit, wc)                                                       |
| `npm run format`            | Prettier                                                                                  |
| `npm run deploy`            | Copy the bundle to `$VA_JS_MODULES` (a View Assist `js_modules` folder)                   |

**Before calling any task done:** `npm run format && npm test && npm run build` must all pass.
Report failures honestly; never disable a lint rule or test to get green without saying so.

## Project layout

```
src/
  view-assist-card.ts         Entry point: card (renders header + layout + widgets), registration
  migrate.ts                  migrateConfig(): older configs -> current shape (setConfig + editor)
  night-mode.ts               Night mode options, isNightMode() (VA `night_mode`), nightFilter()
  variables/
    config.ts                 Card variables: validateVariables(), isTemplate(), VARIABLE_NAME
    controller.ts             VariablesController: plain values + render_template subscriptions
    template.ts               fillVaInTemplate(): {va:} in templates (typed Jinja vars in code)
    template-test.ts          templateTestConnection(): the template editor test renders as cards do
    widgets.ts                {var:} in widgets' own options (validate without, resolve at render)
  menu/
    menu.ts                   <va-card-menu>: slide-in panel of VA dashboard.menu items (header `menu` element)
  configs.ts                  Alternate display configurations, selectConfigName() (by device), preview name
  background/
    types.ts, config.ts       Background options, shorthand, validation, backgroundUrl()
    background.ts             <va-card-background>: cross-fading <img> layers + dim overlay
  header/
    types.ts                  Header element config types, STATUS_ATTRIBUTES suggestions
    config.ts                 resolveHeader(): validate + apply defaults; migrateHeader()
    elements.ts               Header element definitions (defaults, editor schema, validation)
    header.ts                 <va-card-header>: renders each element in its left/center/right zone
    weather.ts, clock.ts,     Header items with their own update logic
    timers.ts
  viewassist/
    types.ts                  window.viewassist shapes (VAStatus, VATimer), getStatusValue()
    store.ts                  Shared watcher for window.viewassist.config
    controller.ts             ViewAssistController (Lit reactive controller)
    timers.ts                 Timer selection (pill / list) + countdown formatting
    status-items.ts           VA status bar items (status_icons/menu) -> icons + actions
    placeholders.ts           {va:path} placeholders in embedded card configs
    screen-taps.ts            ScreenTapController: screen taps / long press to VA helpers.screenTapAction()
    devices.ts                loadViewAssistDeviceNames(): VA device names (getAllInstances), editor
    card-menu.ts              resolveCardMenuItems(): VA config.dashboard.menu -> rows with actions
  layouts/
    index.ts                  Layout registry, normalizeLayout(), DEFAULT_LAYOUT
    types.ts                  LayoutConfig, LayoutDefinition
    base-layout.ts            VALayout base element + defineLayout()
    <name>.ts                 One file per layout (grid, view)
  widgets/
    index.ts                  Widget registry
    types.ts                  WidgetConfig, WidgetDefinition
    base-widget.ts            VAWidget base element + defineWidget()
    <name>.ts                 One file per widget (clock, weather, timers, todo, alert, html)
    card.ts                   Built-in `card` item: embeds any HA/custom card
    card-grid.ts              `card_grid`: HA cards, arranged automatically
  editor/
    view-assist-card-editor.ts  Main editor: configuration tabs, grouped main page, pages, sub-editors
    confirm-dialog.ts         <va-card-confirm-dialog>: "Delete ...?" confirmation window
    card-picker-dialog.ts     <va-card-picker-dialog>: "Add card" window with HA's card picker
    groups.ts                 Group panels, nav rows (renderNavRow) and page headers (renderPageHeader)
    layout-picker.ts          <va-card-layout-picker>: layout tiles (radio, picture, name, description)
    add-picker.ts             <va-card-add-picker>: "+ Add ..." pill that lists the types to add
    background-editor.ts      Background options (Background page)
    night-mode-editor.ts      Night mode options (Night mode page)
    header-editor.ts          Header page: show toggle + fixed element list (show switch / open)
    header-element-editor.ts  One header element's options (sub-editor)
    widget-list.ts            Add / reorder / remove / open widgets
    widget-editor.ts          One widget's options (sub-editor)
    card-grid-editor.ts       The card grid's Cards panel (list, HA card picker + card editor)
    variables-editor.ts       Variables page (name + HA template editor, its test rendering as cards do)
    card-item-editor.ts       Embedded card: HA card picker + HA card element editor
    item-list.ts              Reusable list rows (move/edit/remove) + moveItem()
    sub-editor-header.ts      Back arrow + title shared by sub-editors
    tabs.ts                   <va-card-editor-tabs> accessible tab bar
    events.ts, styles.ts      Editor-internal event types, shared editor styles
  const.ts                    Tag names, card metadata, version (__CARD_VERSION__ from package.json)
  types/ha.ts                 Minimal HA frontend types (mirrors home-assistant/frontend)
  types/config.ts             Card config interface
  localize/                   localize()/scopedLocalize() + languages/*.json
  fonts/                      Embedded fonts (.woff2, inlined as data URLs by rollup) + licences
  utils/                      fireEvent, safeDefine, hasConfigOrEntitiesChanged, loadHaComponents,
                              datetime (locale/12-24h/time zone), config (stripEmpty/stripDefaults),
                              css (isCssSize/cssSize, FONT_WEIGHTS/cssFontWeight), clock (ClockController/withoutDayPeriod),
                              action (fireTapAction/hasAction/activateOnKey), cards (createCard),
                              lovelace (dashboard config cache, findView), surface (widget backgrounds),
                              html (sanitizeHtml/escapeHtml for the HTML widget),
                              touch-scroll (TouchScrollController + touchScrollStyles)
test/                         Vitest specs + mock hass helpers
scripts/deploy.mjs            Copy bundle into View Assist
```

## Architecture: header, layouts and widgets

```yaml
type: custom:view-assist-card
header: # omit (or show: false) for no header; {} = every element at its defaults
  # A key per element type, only with options that differ from its defaults.
  weather: # entity defaults to the VA device weather entity
    show: true # weather is off by default; the rest on
  status_icons:
    position: left
  menu: { show: false }
layout: # or shorthand `layout: grid`
  type: grid
  columns: 1
  rows: 1
widgets:
  - type: clock
    show_seconds: true
    slot: main # optional, defaults to the layout's first slot
```

- **Card** (`view-assist-card.ts`): validates config, merges each widget's and the layout's
  `defaults` **once in `setConfig`** (so config object identities stay stable across `hass`
  updates), then renders `<layout-element>` with every widget element as a light-DOM child carrying
  `slot="<slot>"`. Unknown layout/widget types render an `ha-alert` and never throw.
- **Grid is the default layout.** The stack layout was removed: `migrateConfig` (`migrateStack`)
  turns a stack, or a missing layout, into a grid with a box per widget (1 column for vertical,
  1 row for horizontal, capped at 3 rows / 4 columns, gap kept; align/justify dropped).
- **Layout** = a definition (`LayoutDefinition`) + an element extending `VALayout`. It arranges its
  named `<slot>`s and never knows which widgets it holds. It receives `config`, `hass` and `va`.
  Structural layouts (grid) ignore `hass`; layouts that show content (view) override
  `entities` or `shouldUpdate` and own any subscriptions (unsubscribe on disconnect and on change).
  Content belongs in widgets, so it can share a grid with other items (weather and timers started
  as layouts; `migrate.ts` turns old `layout: weather|timers` configs into a 1×1 grid holding that
  widget, in `setConfig` and the editor).
- **Clock widget** (size container host, 10/3 fallback ratio): `size_mode` `auto` (default) or
  `manual`; `clockSizeMode()` resolves it (unset with any font size/weight set = manual, for old
  configs). Auto: `autoFontSizes()` gives `min(Xcqw, Ycqh)` sizes from `textWidthEm()` (a
  per-character em estimate, 1-digit runs counted as 2) of the time and the date at `date_ratio`
  % (10-100, default 25), and the height of both lines; set on `.clock.auto` as
  `--clock-auto-time-size` / `--clock-auto-date-size` (no inline font-size/weight). `normalize()`
  drops the font options and the key in auto, `date_ratio` in manual (keeping `size_mode:
manual`). The editor shows `size_mode` tiles (default via the field's `default`), then the
  ratio slider (auto) or the font rows (manual). Manual: default font sizes are time
  `40vh` and date `10vh` (`--va-clock-time-font-size` / `--va-clock-date-font-size`); set font
  sizes are used as given. Both lines have `line-height: 1` (their box is their font's height);
  `date_spacing` (0-5, default 2, a slider) is a `margin-bottom` on the time of
  `timeLineHeight() - 1` em (0.8 + 0.1 × value - 1: -0.2em to 0.3em, only while the date shows),
  and auto sizing counts the height as max(1, that + date ratio). Dates come from
  `formatClockDate()` (all Intl, so the locale sets the order: `short` is weekday/month/day `short`/`short`/`numeric`, the rest `dateStyle`); an old CSS
  size string is ignored and dropped by `normalize()`.
  `align` (left/center/right) sets the flex column's `align-items` and `text-align`.
- **Timers widget** lists `listedTimers()` (active + expired, ringing first) from `va.timers`. It
  re-renders on `va`/locale changes only (`entities` is `[]`), and ticks on server-second
  boundaries only while something counts down (every minute while only day/time labels show).
  Interval timers (`isIntervalTimer`: VA `timer_type`, then class) show name/request/duration +
  countdown; time-based ones show name (only if set) + time + day. The kind is the icon only,
  never text. Layouts (`data-layout` on the host for the fallback ratio): `full` (two-wide tiles,
  centred with auto margins while they fit, `.single` enlarges a lone timer; optional
  `show_background`) and `panel` (always on a surface, a title defaulting to localised "Timers",
  one timer per row scrolling under the title). `normalize()` drops options of the other layout.
  Cancel/dismiss goes through `fireTapAction` with `view_assist.cancel_timer` (as the stock VA
  timers view), and the tile is dimmed until VA drops it. Full-space widgets that may overflow
  scroll inside their size-container host, so the card header stays put.
- **To-do widget** (`widgets/todo.ts`, data in `utils/todo.ts`): no entity option; the list is the
  VA device's top-level `list` status value (re-subscribing when it changes; an old `entity` key is
  ignored and dropped by `normalize()`). Without one (or off-device) it renders a picker of every
  `todo.*` entity (same rows/columns/pages via `_renderPaged`); the pick (`_chosen`) is kept in
  localStorage (`CHOSEN_LIST_KEY`), used only while the device has no list and the entity is
  available, and the title's swap button (shown only with more than one available list) clears it. A
  single available list is shown without the picker (not saved as a choice). The device list is read
  fresh from `getViewAssistStatus()` in `willUpdate` (not from `va`, which the watcher may not
  have refreshed yet), `shouldUpdate` also renders when the live list differs from the drawn one, a
  re-attach calls `requestUpdate()`, and subscribing happens only in `updated` (after the read),
  with messages from a left list ignored, so the previous list isn't drawn when the view opens.
  Items come from the `todo/item/subscribe` subscription, cached per entity for the page (seeded in
  `willUpdate`). Layouts: `full` (default, up to 3 columns, optional `show_background`, 16:9) and
  `panel` (at most 2 columns, always a surface, 3:4); `LAYOUT_COLUMNS` caps the columns per layout,
  and each layout sets its own `--todo-base-size`. `style: notepaper` (`.todo.notepaper`) is its own
  paper background (no surface; `normalize()` drops `show_background`/`transparency`), with fixed
  but themable paper colours (an intended exception to "theme colours only"), the embedded Patrick
  Hand font (`utils/fonts.ts` `ensureHandwritingFont()`, called in `willUpdate` only for notepaper;
  it adds a `FontFace` to `document.fonts` once, since `@font-face` in a shadow root is ignored;
  family `VA Patrick Hand`, one weight, so no bold) with print-style system fallbacks (Android
  `casual` = Coming Soon; never generic `cursive`, a script on Android), ruled lines drawn on
  `.list` with `background-size: 100% calc(100% / --todo-rows)` so they match the rows however they
  are stretched, and the red margin as a gradient on the paper. Both layouts have a title (default:
  the entity's friendly name). Rows are a fixed `ROW_EM` (`--todo-row-height`) of `--todo-font-size`
  (set on `.todo`: the responsive base times `scale` via `--todo-scale`; the title is 1.35× it);
  `_measure()` (in `updated`, so before paint, and on host resize) counts the rows that fit and
  allows as many columns as are each at least `MIN_COLUMN_EM` wide. `todoPages()` (pure, tested)
  picks one column, then as many as needed (column-major, up to the measured maximum), then pages,
  giving up only the last cell of the last column, where the pager sits (absolutely placed, sized to
  that cell). Once a column is full (`fill`) the rows are `1fr` over the whole area, so no part-row
  is left empty at the bottom. Ticking fires `todo.update_item` through `fireTapAction`, only with
  `UPDATE_TODO_ITEM` support; the item is shown pending until HA reports it.
- **Alert widget** (`widgets/alert.ts`): `icon` (`DEFAULT_ALERT_ICON` while unset, applied in
  render and deliberately not in `defaults`, so the picker shows it as its `placeholder` and the
  placeholder text box starts empty; `normalize()` drops it; `''` in YAML is no icon). In
  Settings it is a `chooseField()` (HA's choose selector: Built in = the icon picker,
  Placeholder = a text box; `alertIconSource()` picks the way shown on opening: placeholder when
  the icon holds `{va:}` / `{var:}`); HA before 2026.1 gets the picker alone (it takes typed
  text too). Then
  `icon_color` (Settings, under the icon; a `text` field: any CSS colour used as written, names / hex / `rgb()` /
  `var(--x)`, checked with `isCssColor()` in `utils/css.ts` (`CSS.supports`; a `{va:...}` value
  is checked at render and ignored if invalid; happy-dom accepts anything, so tests stub it);
  `--alert-icon-color` wins over the theme's `--va-alert-icon-color`; unset is the text colour;
  `header_color` / `lines_color`, each under its field, work the same through `ALERT_COLOR_OPTIONS`
  (`--alert-header-color` / `--alert-lines-color` over the theme's text / secondary text colour),
  `show_divider` (default true; only with an icon), `header` (the `.header`, bold,
  `role="heading"`; `alertHeader()`, none when empty) and `lines` (under it; a list, or one value
  such as a whole `{var:...}` holding a list; `alertLines()` makes text of them, skipping empty
  rows). Either may be missing: without a header the lines size up to fill. Always on a surface
  (`utils/surface.ts`, as the other widgets' panels: the theme card background, `.solid` up to
  50% `transparency`, so theme / dark / night mode apply with no night code); the header uses
  `--primary-text-color`, the lines `--secondary-text-color`. `--va-alert-background-color` /
  `--va-alert-text-color` still override for themes. No `show_background`.
  Icon, the colours, header and lines take `{var:...}` (filled by the card as for any widget) and `{va:...}`, which
  only this widget fills itself in render (`resolvePlaceholdersDetailed` with `va`; a missing whole
  icon falls back to the default). Layouts: `full` (a row: the icon box `30cqw - 2 × pad`, a
  vertical divider, the text; 16:9) and `panel` (stacked: icon in the top 30cqh, a horizontal
  divider, the text centred; 3:4); the user chose the stacked panel. `--alert-pad` is the same
  space at the edges and between parts. Auto header size: `min(width share, budget cqh /
--alert-text-em, cap)`, where `alertTextHeightEm(header, lines)` is the text's height in header em
  (header 1.2, then a 0.25 gap and 0.75 per line; no gap without a header); lines are 0.6 of the header (so a set
  `header_font_size` scales them too), and all lines ellipsise. `align` defaults by mode
  (`defaultAlertAlign()`: left / center, through the field's `default`, dropped by `normalize()`,
  which keeps empty rows, since HA's list editor adds a row as `''`, and drops only an empty list; `alertLines()` skips empty rows). In preview, no header and no lines shows a `.hint` (`widgets.alert.empty`).
- **HTML widget** (`widgets/html.ts`): `html` (HA's code editor: a `template` selector with
  `preview: false`, as the core Markdown card's content but without the Jinja test rendering;
  a new widget's `stub` has `html: DEFAULT_HTML`, an example saved in the YAML (deliberately
  not in `defaults`, which `stripDefaults` would drop); unset shows nothing), full / panel as usual
  (`show_background` full only, `transparency`, panel `title` with no default: empty shows none,
  a deliberate exception since a generic "HTML" heading would be noise), `align` (`text-align`);
  no size option (sizes go in the HTML; `normalize()` drops an old `font_size`). Safety: `utils/html.ts` `sanitizeHtml()` parses in an inert `<template>` and
  removes `BLOCKED_ELEMENTS` (script, iframe, object, embed, base, link, meta, template, ...),
  `on*` / `srcdoc` attributes, script and non-image `data:` URLs in `URL_ATTRIBUTES`, and SVG
  animations targeting `href`. Placeholders: `fillTextPlaceholders()` (`placeholders.ts`) fills
  `{va:}` and `{var:}` through `escapeHtml`, so values are text, never markup; `html` is in
  `SELF_RESOLVED_KEYS` (`variables/widgets.ts`) so the card doesn't fill `{var:}` in it
  unescaped. `shouldUpdate` also renders on a `variables` change when `html` uses them; while
  `variables.pending` the content isn't built (first paint waits). `willUpdate` rebuilds the
  fragment only when the filled HTML string changes; `updated` (before paint) mounts it in the
  `.content` div's own shadow root after `CONTENT_BASE_STYLE`, so user `<style>` reaches only the
  content and wins over the base. Overflow scrolls in `.scroller`, a `.touch-scroll` box run by
  `TouchScrollController` (`utils/touch-scroll.ts`, reusable for other widgets): no scrollbars,
  no text selection, real touch scrolls natively (it flings already), any other pointer (kiosk
  browsers / panels often report touch as a mouse) is dragged and flung in JS past
  `DRAG_THRESHOLD` (pointer capture, momentum from the last `VELOCITY_WINDOW_MS`, none with
  reduced motion; a press stops it), the click after a drag is swallowed, and `fade-top` /
  `fade-bottom` mask the edges with more content (scroll + ResizeObserver on the box and its
  first child; the widget calls `updateFades()` after mounting new content). Those classes also
  show `renderScrollHints()`'s bare chevrons (no background) at the box's top / bottom right (siblings after the box in
  a `.touch-scroll-area`, CSS `~` selectors; the down one nudges 3 times on appearing):
  indicators only, the user's choice: `aria-hidden` spans with `pointer-events: none`, never
  tappable (swipes over them scroll).
- **View layout** (`layouts/view.ts`) shows an existing dashboard view. Dashboard configs come
  from `utils/lovelace.ts`: fetched once per page with `lovelace/config`, refetched on
  `lovelace_updated`, failures retried by the next subscriber. Cards are built with
  `utils/cards.ts` `createCard()` (shared with the `card` widget) and arranged like HA's panel /
  masonry / sections views. Sections mirror hui-sections-view: the column count is measured in
  JS (`sectionColumnCount`, ResizeObserver), sections span `min(column_span, columns)` with
  `12 × span` card columns, and sizes come from HA's `--ha-view-sections-*` variables. Every `hass` goes straight to the built cards from `shouldUpdate`
  without re-rendering the layout; cards are rebuilt only when that view's config changes. A view
  layout inside another showing the same view renders a warning instead (nesting check).
- Layout definitions can also have `validate()` (called with defaults applied in `setConfig`),
  `normalize()` (the editor applies it before `stripDefaults`, as for widgets) and
  `editorElement`: the tag of an extra element rendered under the layout's form, given `hass` and
  `config` (defaults applied), firing `layout-changed` with the new layout options.
- **Grid spacing**: `gap` (px, 0-48 slider, default 8) is only between boxes; `padding` (same
  range and default) is between the grid and the card edge (`--grid-padding`; a theme's
  `--va-card-padding` still wins). Both validated as numbers from 0.
- **Grid alignment and overflow**: every grid item fills its box (`align-self:
stretch`, so size-container widgets measure the box). `align` is `stretch` (default: the
  content fills the box) / `start` / `center` / `end` (content at its own height at that edge).
  `.grid` sets `--va-item-align: flex-start` and `--va-item-height: 100%` for every item (also
  resetting them for nested cards); `placementStyle()` sets `--va-item-align` (flex-start /
  center / flex-end) plus `--va-item-height: auto` for the anchored ones only, never
  `align-self`. Widgets read them: `VAWidget` hosts are flex columns justified
  by `--va-item-align`, and each widget's root (`.clock`, `.weather`, `.timers`, `.todo`) has
  `height: var(--va-item-height, 100%)`, `max-height: var(--va-item-max-height, 100%)`, `flex:
none` and `overflow: var(--va-item-overflow, hidden)`; the card item does the same on `.fill`
  (host `overflow: var(--va-item-card-overflow)` + `overflow-clip-margin` for the shadow). The
  todo's `_measure()` adds the room left in the host, since an anchored list is only as tall as
  its rows. The grid's `overflow` option sets those `--va-item-*overflow`/`max-height` vars on
  `.grid` (and resets `--va-item-align`/`--va-item-height` there for nested cards).
- **Grid sizes** (experimental): `column_widths` / `row_heights` are % lists used as `fr` shares
  (`trackTemplate()`; `trackSizes()` ignores a list of the wrong length, `normalize()` drops it
  or an all-equal one). `va-card-grid-sizer` (`editor/grid-sizer.ts`, the grid's
  `editorElement`) draws the grid at 16:9 with a % label per track and a `role="separator"`
  divider between each pair, plus each widget as a filled `.item` over its boxes (`gridAreas()`
  in `layouts/grid.ts` mirrors the browser: boxed items first, then automatic ones row-dense into
  the first free fit; ones that only fit in implicit rows are left out); dragging (pointer capture, live local state, saved on release) or
  arrow keys move a divider with `resizePair()`, which keeps the pair's total and a
  `MIN_TRACK_PERCENT` minimum.
- Layout definitions can take `hass` in `schema()` and provide `loadEditorData()` for options
  listed from HA (the editor awaits it and re-renders).
- **Item placement** (grid layout; `editorElement` replaces the fields with an interactive
  placer, `iconChoices` adds icon-tile choices such as alignment): a layout can define `placement` (`LayoutPlacement` in
  `layouts/types.ts`): `validate` (called from `setConfig`), `style` (the card applies it to each
  item element; slotted items are the layout container's grid items because `<slot>` is
  `display: contents`) and `schema`/`toForm`/`fromForm` for the item editors, which render it with
  `editor/placement.ts`. Items keep it in `placement`; other layouts ignore it. Strings live in
  `layouts.<type>.placement.*`.
- **Weather widget layouts**: `full` (tiles row, optional hourly), `panel` (current on top,
  day rows below; no hourly, so it isn't fetched) and `element` (the header's
  `va-card-header-weather` centred in the box via `--va-header-icon-size` and font-size, with a
  tighter icon / temperature gap via `--va-header-weather-gap` (header default 0.3em, element
  `--va-weather-element-gap` 0.08em). In element mode the host is not a size container
  (`container-type: normal`), so the default sizes (icon 10cqi, temperature 7cqi) are of the
  card (ha-card), the same in any grid box. `icon_font_size` / `temperature_font_size` (CSS
  sizes) and `temperature_font_weight` are set inline on `.weather.element`; the header's
  `icon_size` / `text_size` scales aren't used (`normalize()` drops old keys). `unit` uses
  `weatherUnitField()` / `validateWeatherStyle()` from `header/elements.ts`, shared with the
  header element; no forecast subscription, `normalize()` drops the forecast options, and the
  other layouts drop the element's). The host carries `data-layout` for its fallback
  aspect ratio. `show_background` + `transparency` draw a surface (below).
- **Weather text boxes**: `.weather` has `line-height: 1` (and no 1.2 inside) and no padding;
  `.weather.surface` (and its panel / element variants) adds the padding only on the background.
  Ellipsised lines use `overflow: hidden` then `overflow: clip visible`, so descenders below a
  line height of 1 aren't cut.
- **Widget surfaces** (`utils/surface.ts`, weather and timers; the transparency maths is shared
  with embedded cards): the theme card background as `--surface-background` on a `.surface`
  element. Up to 50% transparency it is `.solid`, which restores the theme text colours captured
  on the card host (`--va-theme-*-text-color`), since `ha-card.has-background` lightens them over
  images. A widget
  definition's `normalize()` drops options that stop applying (the editor calls it before
  `stripDefaults`).
- **Weather data**: forecasts come only from `weather/subscribe_forecast` (HA 2024.3+), never
  the removed `forecast` attribute. Pick the type from `supported_features` (daily → twice_daily →
  hourly) and normalise with `toForecastDays()` (`utils/weather.ts`). The optional hourly strip
  is a second `hourly` subscription, shared with the day forecast when hourly is the only type. Condition icons and colours
  live there too, and the weather entity defaults to the VA device's `weather_entity`. The
  weather widget has no entity option: it always uses `config.default.weather_entity` (an old
  `entity` key is ignored and dropped by `normalize()`); the header weather element keeps its
  optional `entity`.
- **Widget** = a definition (`WidgetDefinition`) + an element extending `VAWidget`. It receives
  `hass` + `config` (defaults applied) and is self-contained: own styles, timers, formatting.
  `VAWidget.shouldUpdate` skips `hass` updates unless an entity from the widget's `entities` getter
  changed (or locale/theme/connection did). The card re-renders on every `hass`, which is cheap
  because it only re-binds properties.
- **Header** (`src/header/`) is card chrome, not a layout. Its YAML has a key per element type
  (`HEADER_ELEMENT_TYPES`, also the fixed order in the editor and within a zone: clock,
  weather, timers, status_icons, menu) holding that element's options without `type`, left out
  while all are defaults (`setHeaderElement()` in `header/config.ts`: normalize, `stripDefaults`,
  drop `type`, delete the key when empty; `headerElements()` reads them back as a typed list
  for the editor). Every definition's `defaults` include `show` (weather false, the rest true)
  and `position`; no element has a `tap_action` (clock, weather and timers navigate to their
  VA view, every VA status icon has its own action, the menu opens the menu; the definitions'
  `tapAction` option support is kept for future elements). Clock, weather and timers taps use
  `vaViewAction(device, path)` (`status-items.ts`: `view_assist.navigate` with `va.entity_id`
  and `config.dashboard.home` / `.weather` / `.timers` exactly as configured (no `/` added),
  undefined off-device or without a path, so not tappable); their definitions have `tapAction:
false` (the editor's panel is then just "Position") and `normalize()` drops an old
  `tap_action`. The weather widget's element mode passes no device, so it isn't tappable.
  `migrateHeader()` (run by `migrateConfig` in `setConfig` and the editor) turns an older
  `elements` list into keys (first entry per type, `show` set from the list: unlisted clock,
  status icons and menu were on (`ON_WHEN_UNLISTED`), weather and timers off; repeats and the
  removed custom `status_icon` (`REMOVED_TYPES`) dropped; `view_assist_icons` renamed
  `status_icons` (`RENAMED_TYPES`)), a pre-list `view_assist_icons` key into `status_icons`
  (off unless `show: true`), and drops a `status_icons` array (old custom icons); untouched
  headers are returned as-is. `resolveHeader()` checks an `elements` list as written (unknown
  types throw), then validates each key (`header.<type>: ...` errors) and keeps only shown
  elements, in the fixed order. The grid is `minmax(0, 1fr) auto minmax(0, 1fr)` so the center
  zone stays centred (crowded items overlap rather than push it), and `va-card-header-timers` is
  `z-index: 1`, over anything that runs into it.
  `header.height` (`small` | `default` | `large` | `x_large`) picks a `size-*` class with responsive
  `--va-header-icon-size` / `--header-font-size` clamps (about 0.7× / 1× / 1.35× / 1.8×; medium
  is `default`, 7cqi icons). `.header` is a fixed `height: var(--va-header-height,
--va-header-icon-size)` (content box, one 100% row), never sized by its items, so the body
  doesn't resize as status icons come and go; taller items overflow it, centred.
  Status icons are flex boxes (not inline, whose text line made them taller than the header)
  sized `min(--va-header-icon-size, --va-header-height)`, in one `.status-icons` group (not
  rendered without icons) whose gap is 0.15 × that size (`--va-header-status-icon-gap`), tighter
  than the zone's 0.6em between elements.
  `header.overlay` absolutely positions `va-card-header` over `.body` (z-index 1,
  `pointer-events: none` with items re-enabled), so the body fills the card from the top.
  The editor calls `status_icons` "Status icons", with no options. VA's own menu (its `menu`
  status bar button, `view_assist.toggle_menu`, and the `menu_items` it opens) is not supported:
  the `menu` element replaces it, so `resolveStatusItems()` skips a `menu` item and the old
  `show_menu` option is dropped by `normalize()`.
  The header weather element has `unit` (`none` / `degree` / `full`: `formatTemperature()`
  trims HA's formatted value, so the number keeps HA's number format) and `icon_size` /
  `text_size` (-50 to 50 %, step 10, `sizeScale()` -> `--va-header-weather-icon-scale` /
  `--va-header-weather-text-scale`). Element definitions may group fields with `formSection()`
  (the element editor makes each a panel, e.g. Style, after Options; `iconChoice()` fields render
  as tiles anywhere) and take `hass` in `schema()` (the weather unit tiles show an example in
  HA's temperature unit, `weatherUnitExample()`). A new element type needs: config type in
  `types.ts` and an entry in `HEADER_ELEMENT_TYPES`, a definition in `elements.ts` (`defaults`
  incl. `show` and `position`, `stub`, own `schema`, `tapAction` default or false, `normalize`, `validate`,
  `describe`), a render case in `header.ts`, and `editor.header.element_types.*` / `fields.*`
  strings. The editor has no per-element code: `header-editor.ts` lists every element
  (`va-card-item-list` with `fixed`: no add / move / remove; each item's `shown` renders an
  `ha-switch` firing `item-toggled`, and off rows are muted), `header-element-editor.ts` renders
  the definition schema plus position and tap action (`headerElementSchema`); the main editor
  stores its result with `setHeaderElement()`. Toggles write `show` only where it differs from
  the default. Turning the header on with no config writes `header: {}`; hiding it drops the
  header when no element is on.
- Logic shared with a widget (e.g. the header clock and clock widget both use `ClockController` +
  `formatTimeParts`) lives in `utils/`, never duplicated. The header clock is time-only by design;
  the date belongs to the clock widget.
- **Background** (`src/background/`) is card-wide. `source: view_assist` (default) follows the VA
  device `background` status value, so rotation is picked up through the VA store. `image` uses a
  custom URL, `color` a hex `color` (shorthand `background: '#1e3a5f'`; a `.color` layer in
  `va-card-background`, with light text via `ha-card.dark-color` when `isDarkColor()`; the editor
  uses HA's `color_rgb` picker and saves hex) and `none` uses the theme card background. Images render as `<img>` layers behind the
  header/body, never via CSS `url()`, so config never reaches CSS. While an image is shown, the card
  switches `--primary/secondary-text-color` to light values (`--va-background-text-color` etc.),
  and all card text must use those variables to stay readable.
- **Alternate configurations** (`configs.ts`, experimental): the display keys (`DISPLAY_KEYS`:
  background, night_mode, header, layout, widgets) at the top level are the `default`
  configuration; `alternates: [{ name, devices, ...display keys }]` adds named ones (`validateConfigs()`:
  unique, non-empty, not `default`; `migrateConfig` migrates each). `setConfig` resolves every
  configuration once into a `Map` (errors prefixed `alternates "<name>":`), and the card's `_config`
  getter picks one per render: in `preview`, the editor's open configuration
  (`getPreviewConfigName()`, a page-level value the editor sets and clears on disconnect, since
  HA builds the preview card separately), else `selectConfigName()`: the first alternate whose
  `devices` list the VA device name (`va.config.core.name`), falling back to `default` (also
  off-device and before VA registers). `getGridOptions()` uses the default. In the editor a
  configuration tab bar (`va-card-editor-tabs.configs`, a delete `action` on each alternate's
  tab, plus an "Add config" pill button, `.add-config`) sits above the main page; every page and sub-editor works on
  `_display` (`getDisplayConfig`) and `_updateConfig` writes back with `setDisplayConfig`. Added
  alternates (`Alt1`, `Alt2`, ...) copy the default; an alternate's main page starts with an
  **Alternate configuration** group: its name field (invalid names stay a draft with an error)
  and a **Devices** row (summary: the device names) opening the Devices page: a multi-select (`select` list) of `loadViewAssistDeviceNames(hass)`
  (`viewassist/devices.ts`: VA's `window.viewassist.getAllInstances()` helper, else the same
  `view_assist/get_all_instances` websocket command directly; entry titles, master config
  excluded server-side; loaded once per editor when the Devices page first opens), with saved names no longer set up kept and marked, and
  names an earlier alternate uses marked with it. An empty list drops `devices`. Everything else (night mode, background, widgets) is per configuration.
- **Card menu**: a `menu` header element (`HeaderMenuConfig`: `position`, default right,
  `name`, text beside the icon, and the panel's `transparency` 0-100, default `MENU_TRANSPARENCY` (10), the
  editor's only option, a `transparencySelector` slider; no `tap_action`; an old `width` is
  dropped by `normalize()`; `name` is YAML only) renders a `.menu-button` only while `isMenuButtonVisible(va)` (`status-items.ts`:
  `display_settings.menu_config === 'menu_enabled_button_visible'`; also in `preview`
  off-device)
  that fires `va-card-menu-open` (`{ trigger, panel: { transparency } }`). The card renders `<va-card-menu>` (`src/menu/menu.ts`) last
  in `ha-card` only while the header has a menu element, and its `_openMenu` calls `show(trigger, panel)`. The panel is `max-content` wide (capped at 100%), then
  `_fitWidth()` (in `updated` while open, before paint) measures it and sets that × `MENU_WIDTH_FACTOR`
  (1.3) inline; a long `.empty` message is capped so it wraps
  (focus returns to the trigger on close). Focus always uses `preventScroll` and the host is
  `overflow: clip`: focusing the close button while the panel is still off-screen would otherwise
  scroll it into view, adding to the slide (an overshoot and snap back). The panel background is a
  `color-mix()` of the theme card background at `--va-card-menu-opacity` (the card's
  `--va-card-base-background` is only set on `.body`); `.solid` (up to 50%) restores the theme
  text colours, as widget surfaces do. The panel host is absolute (`inset: 0`, z-index 2 above
  an overlaid header, taps only while `open`); the panel slides in from `side` (reflected;
  the card sets it from the menu element's position with `menuSide()`: left -> `left`, right ->
  `right`, center -> `top`, so it is in place before opening). The closed position is the host
  variable `--va-menu-closed` (translateX(±100%) per side and direction, translateY(-100%) for
  top), so it never competes with the open rule; `inert` while closed. From the top the panel
  is full width, only as tall as its items (max 100%), the `.items` wrapping as centred pills
  and `_fitWidth()` skipped. It lists `resolveCardMenuItems()` (`viewassist/card-menu.ts`): the device's
  `config.dashboard.menu` (VA's Menu options, `MENU_OPTIONS_SCHEMA` in config_flow.py; VA's
  `card_menu_items` from `menu.yaml` is no longer read), objects with `name`, `icon` and `action`:
  `navigate` (`view` -> `vaViewAction()`, `view_assist.navigate` with the view exactly as
  written; skipped off-device) or `toggle_entity` (`entity` -> `perform-action` `homeassistant.toggle`
  with `target.entity_id`; the row keeps `entity`, and `entityIconColor()` colours its icon
  (`ha-icon.state`, `--va-card-menu-item-icon-color`) with HA's `--state-<domain>-(in)active-color`
  -> `--state-(in)active-color`, or `--state-unavailable-color`; off states are `OFF_STATES`). Other actions, or items missing their view / entity, are skipped; a
  missing name falls back to the path / entity. A `navigate` item for the current
  `location.pathname` is `active` (highlighted, `aria-current="page"`). A row fires its
  action through `fireTapAction` (never in `preview`) and closes; the backdrop, close button and Escape close too. It also closes after
  `display_settings.menu_timeout` seconds (VA's own menu timeout; unset, 0 or off-device: no
  limit) from opening, unless an item is chosen (`_startTimeout()` on open, cleared on close and
  disconnect). Off-device (no `va`) it explains where
  items come from.
- **Screen taps** (`viewassist/screen-taps.ts`): `ScreenTapController` (the card's; disabled in
  `preview`, and inactive without VA's `window.viewassist.helpers.screenTapAction()`) listens to
  pointer events on the card host and calls `screenTapAction('single-tap' | 'double-tap' |
'triple-tap' | 'long-press')` (`screenTapHelper()`: called on `window.viewassist.helpers`, throws and
  rejections swallowed). VA decides the action; the card has no option. Presses whose
  `composedPath()` hits `OWN_TAPS` (embedded cards `va-card-widget-card`, `va-card-menu`, links,
  buttons, form controls, `role` button / link / checkbox / switch / slider) don't count, a move
  over `MOVE_TOLERANCE` px or pointercancel resets, `LONG_PRESS_MS` (500) held reports
  `long-press` (the release and earlier taps dropped; `contextmenu` prevented while active), and
  taps count within `MULTI_TAP_MS` (300): a third reports `triple-tap` at once, fewer after the
  window. While active the card reflects `screen-taps` (`touch-action: manipulation`, no text
  selection / touch callout).
- **Night mode** (`night-mode.ts`, card-wide): always on while the VA device status `night_mode` is
  true (VA sets it for mode `night` without changing `mode`, clears it for `normal`); the only
  option is `night_mode.brightness` (0-50, default 10; an old `enabled` key is ignored and dropped
  by the editor). The card drops the background image, adds `ha-card.night` and sets
  `--va-night-filter` (`brightness(b) sepia(0.4) saturate(1.2)`). The `.night` CSS first gives the
  card a dark palette (black background, `--va-night-surface-color` for widget surfaces and embedded
  cards, light text including the `--va-theme-*` captures, dark notepaper vars), then one `filter`
  on `ha-card` dims and warms everything, embedded cards and images included, with a 1 s transition.
  New widgets need no night code if they use theme variables / surfaces; a widget with its own fixed
  colours (like notepaper) gets night values for its custom properties in the card's `.night` rule.
  Options are on the editor's Night mode page (`va-card-night-mode-editor`).
- **VA placeholders in embedded cards**: `{va:<dot.path>}` anywhere in a `card` item's `card:`
  config (`viewassist/placeholders.ts`). Whole-value placeholders keep the VA value's type, or
  drop the key when missing; text placeholders interpolate. The syntax must never collide with
  HA (`{{ }}`/`{% %}`/`{# #}`) or custom-card template syntaxes. The card item resolves on config
  change and, only when the config has placeholders, on `va` change; a changed result goes to the
  existing element's `setConfig` (no flicker). It rebuilds instead on a type change, a throw, a
  build in flight, or when the previous build had missing values (HA then built
  `hui-error-card`, which `setConfig` never turns into the real card). On a registered device
  (`isViewAssistDevice()`: VA's `view_assist_status` localStorage flag) the first build waits for
  `va` (VA fills `window.viewassist.config` only after its websocket registers), up to
  `VA_STATUS_WAIT_MS`; non-devices and the editor preview build at once. The saved config keeps
  the raw placeholders.
- **Configuration version**: an optional top-level `version` (text or number,
  `validateVersion()` in `configs.ts`; card-wide, not a display key) labels the configuration
  itself, e.g. a dashboard template's version. It does nothing in the card. The editor shows it
  read-only as the first entry of Card settings (`renderInfoRow()` in `groups.ts`: a nav row's
  look without chevron or click, `#row-version`, `editor.config_version`; no row while unset),
  keeps it as written on every save, and `orderConfig()` puts it right after `type`.
- **Card variables** (`src/variables/`): `variables:` (card-wide, top level only, not a display
  key: every configuration uses it; `orderConfig` puts it right after `type`) maps names (`VARIABLE_NAME`, Jinja-safe) to a string /
  number / boolean (`validateVariables()` in `setConfig`). Embedded cards use them as
  `{var:name}` (dot paths into object values): `placeholders.ts` resolves both kinds
  (`resolvePlaceholdersDetailed(config, { va, vars })`; `vars` unset leaves `{var:...}` alone, so
  `resolveVaPlaceholders` is unchanged; no `va` key leaves `{va:...}`). `VariablesController` (the
  card's, updated in its `willUpdate`): plain values get `{va:...}` filled (whole values
  typed, missing ones dropped); templates (`isTemplate`: `{{` / `{%`) are `render_template`
  subscriptions, `{va:...}` filled by `fillVaInTemplate()` (`variables/template.ts`: in code,
  i.e. inside `{{ }}` / `{% %}` and outside quotes, a Jinja variable `_va_<n>` holding the value,
  null when missing; inside quotes, comments and plain text, as text), with the plain values plus
  those as Jinja `variables`,
  re-subscribed when that changes, unsubscribed on disconnect (results kept for the first paint,
  re-subscribed on reconnect). `current` (`{ values, pending }`, a new object only when it
  changes) goes to every widget as `variables`; `VAWidget.shouldUpdate` ignores a change of
  `variables` alone, the card item (and the Card Grid, passing it on) use it: `_usesVars`,
  refresh on change, and `_mustWait()` also while `variables.pending` (any template without a
  first result, in the preview too) up to `VA_STATUS_WAIT_MS`. Errors (level ERROR, or a rejected
  subscription) are no value plus a console warning (`quiet` option off) and `errors[name]`;
  `pendingNames` lists templates without a first result. **Widget options**
  (`variables/widgets.ts`): `setConfig` validates a widget without its `{var:...}` options
  (`withoutVarOptions`); the card's `_widgetConfig()` fills them (`resolveWidgetVars`: `{var}`
  only, `card` / `cards` left for the widget, missing values fall back to `defaults`), validates
  the result (a throw renders `card.invalid_widget`), and caches it per widget object and
  `variables.current` (keeping the object while the JSON is unchanged). The Card Grid's `cards`
  may be a whole `{var:name}` (`isWholePlaceholder` / `resolveWholePlaceholder`; `_fromVars`,
  re-read on `variables` changes, drawn nothing while `pending`). Editor:
  **Variables** row in Card settings (summary: the `{var:...}` names) opening
  `va-card-variables-editor` (one bordered panel per variable: name + HA `template` selector
  value, remove after confirming, "Add variable"; a local draft: invalid / repeated names show
  an error and aren't saved; a YAML number / boolean stays typed until its text is edited;
  written card-wide by the main editor's `_setVariables`). No preview of our own: HA's template
  editor's test function (`ha-selector-template`, `render_template`) is made to render as the
  card does by `templateTestConnection()` (`variables/template-test.ts`: a Proxy of the real
  connection whose `subscribeMessage` fills `{va:...}` with `fillVaInTemplate` and adds the
  draft's `plainValues()` as Jinja variables; other messages and members untouched). Current HA
  gets the connection from its `@lit/context` `hassConnection` context, so the editor answers
  `context-request` events for it from its children (subscribers kept and re-notified), wrapping
  the value it requests from above (`contextTarget` itself ignored); older HA uses the `hass`
  given to ha-form, which gets the same connection (`_formHass`, one copy per `hass`).
- **Card grid widget** (`widgets/card-grid.ts`): `cards` (Lovelace configs),
  `align` (`horizontalAlignField`, default center: where a shorter row sits; the grid
  placement's vertical alignment places the widget). No column option (removed, `normalize()`
  drops `columns`): `cardGridLayout(count, shape)` (pure, tested) picks it: `ceil(sqrt(n))`
  columns, or one more if that fills every row; transposed in a `portrait` box; capped at
  `shape.maxColumns` (`cardGridShape()`: how many `MIN_CARD_WIDTH` (180px) cards fit, max 6);
  `tracks` / `span`: `2 × columns` tracks, 2 per card, except 1 column (2 of 4: up to 50%) and
  2 columns (4 of 10: up to 40%), the `CAPPED_TRACKS`, used only while `maxColumns` >= 3 and
  `max_size` is off (`max_size: true`, a Style switch, default false: `cardGridLayout(..., capped
= false)`, same arrangement, cards share the full width at their own height / aspect ratio; `_fit()` still
  narrows to stop clipping); rows balanced (differ by at most 1) with the longer ones placed symmetrically (middle block, or
  top and bottom), else first. The shape is measured in `willUpdate` before the first render
  (`getBoundingClientRect`) and by a ResizeObserver on the host, re-rendering only when the shape
  changes. An intended exception to the full / panel rule: one mode only (the
  user removed them). `card_vertical_align` (top / middle / bottom, default middle: where the cards sit in a
  box-filling widget, a `.scroller` class setting its `justify-content`, `safe` so overflow scrolls
  from the top; local `iconChoice`), `transparency` (the widget's surface, default 100 = none: no
  `.surface` or padding then; no `show_background`) and `card_transparency` (default 0, passed as
  each card item's `transparency`; a change alone makes new item configs without rebuilding,
  since the card item rebuilds only on `card` changes). `normalize()` drops the old `layout`,
  `title` and `show_background`. Each card renders
  as a `va-card-widget-card` (so placeholders, missing custom cards and rebuilds work as for a
  card item), from per-card item configs kept between renders (`_items`, reused while the card's
  JSON is unchanged). It forwards every `hass` (`shouldUpdate` only needs `config`). `.grid` is a
  CSS grid of those `tracks` (`--va-card-grid-gap`; `width: 100%` and auto margins by `align`, so `_fit()` can narrow it:
  in `updated` on config / va / shape changes and from `_fitObserver` (host + `.grid`, as cards
  load), it removes the width, compares `.grid` `offsetHeight` with the `.scroller` room, and
  checks `MIN_FIT_WIDTH` % first (no shorter: fixed height) then searches `FIT_STEPS` times for the
  widest that fits (heights needn't be proportional: HA caps camera video heights), keeping the
  full width when narrowing doesn't shorten it (fixed-height cards scroll)); each card spans `span` at an inline
  `grid-row` / `grid-column`, a row's free tracks before it (right), split (centre) or after (left), with no DOM moves (cards aren't rebuilt when the arrangement changes); cards get `--va-item-height: auto` etc., so each is its own height whatever its grid
  box sets. `.scroller` scrolls (`--va-item-overflow`, default auto). `cards` may be a whole-value `{va:path}` placeholder
  (`isVaPlaceholder()` / `resolveVaValue()` in `placeholders.ts`; `setConfig` accepts it unchecked):
  `cardList()` reads a list (or one card) from the status, dropping non-card entries, and
  `willUpdate` re-reads it on `va` changes, reusing unchanged cards. On a registered device
  without `va` yet (and not `preview`) nothing is drawn (`_waitingForVa`), not the empty message.
  The Cards panel then shows an info alert with the value and **Use a list of cards** (asks,
  then saves an empty list, i.e. drops `cards`) instead of the list. No cards: an `.empty` message
  (`widgets.card_grid.empty`), plus `empty_hint` in `preview`. Its Cards panel is the
  definition's `editorElement` (`WidgetDefinition.editorElement`: the widget editor renders it in
  a last panel titled from `widgets.<type>.sections.editor`, passing `hass`, `lovelace` and
  `config` with defaults; its `widget-config-changed` goes through `_setValue`, so normalize and
  `stripDefaults` apply): `va-card-card-grid-editor` lists the cards (`va-card-item-list`, move,
  remove after `va-card-confirm-dialog`), adds them with `va-card-picker-dialog`, and edits the
  open one inline with `hui-card-element-editor` (its own back button, not `go-back`, which would
  close the widget editor; HA's `config-changed` / `GUImode-changed` stopped).
- **Embedded HA cards** are items in the same `widgets:` list with `type: card` and
  `card: <any card config>`, so slots, ordering and the add menu work identically. The item renders
  through HA's `loadCardHelpers().createCardElement()` (core, custom and error cards), forwards
  every `hass` (the inner card filters itself), rebuilds only when `card` changes or on
  `ll-rebuild`, and passes `preview`. While the item fills its box (`--va-item-height` not `auto`, read with
  `getComputedStyle` on build and config change, `_setLayout`) the card gets `layout = 'grid'`,
  as HA's sections view sets on its cards: the map / iframe / area cards then drop their
  aspect-ratio padding (the map card's `padding-bottom` under `height: 100%` made it far taller
  than the box), calendars / logbooks fill, tiles fix their info height (most other `grid`
  changes need `grid_options.rows`). Anchored or in a Card Grid it stays unset (own height). Its editor is HA's own `hui-card-picker` (in the Add card window) /
  `hui-card-element-editor`, as in HA's stack card editor. These fire `config-changed`, which must
  be stopped inside our editor and re-emitted (`widget-config-changed`), or HA would treat it as
  this card's config. `loadHaComponents()` loads them via the vertical-stack editor. The main
  editor accepts and forwards `lovelace`.
- Adding a Home Assistant card opens `va-card-picker-dialog` (`editor/card-picker-dialog.ts`): a
  native `<dialog>` (`showModal()`, so it's in the top layer above HA's edit dialog, with backdrop,
  Escape and focus built in; no HA dialog element) holding `hui-card-picker`, created only while
  open. Its `config-changed` is stopped there; the pick is added as `{ type: card, card }` and that
  item's editor opens. The card item editor uses the same window for "Change card type" (the pick
  replaces `card`, keeping the item's options; closing keeps the current card) and, for an item
  without a card, a "Choose a card" button. No picker is shown inline.
- Deleting asks first: `va-card-confirm-dialog` (`editor/confirm-dialog.ts`, a native `<dialog>`
  like the Add card window; `ask({ title, message, confirm, cancel })` resolves true only for the
  confirm button, Cancel focused first; it answers before closing, since closing fires `close`,
  which answers no). Used for an alternate's delete (tab icon or Delete key) and a widget's or
  card's remove in the widget list.
- A `custom:` card whose element isn't defined is not handed to HA (which would build its
  "configuration error" card): the card item waits up to `CUSTOM_CARD_WAIT_MS` (2 s, as HA) for
  `customElements.whenDefined`, rendering nothing, then shows a solid error bar at the
  bottom of its area (`.missing-bar`, cqi-sized, themable with `--va-card-missing-background` /
  `--va-card-missing-color`; `widgets.card.not_installed`) and still builds the card if it is defined later.
- **Panel views** (how View Assist dashboards host this card) square off their card by setting
  `--ha-card-border-radius` / `--ha-card-border-width` / `--ha-card-box-shadow` on it, which every
  nested card inherits. HA stashes the theme values in `--restore-card-*`. Like HA's stack cards,
  we track the `layout` property HA sets, reflect `ispanel`, and restore those variables on
  `.body` only. Anything that hosts nested cards must sit inside `.body`.
- Panel views give the card only a `min-height` (and `--header-height` stays 56px even when the
  header is hidden), so `height: 100%` never resolves. `ViewportFitController`
  (`utils/viewport-fit.ts`) measures the card's top and sets `--va-card-viewport-height` in panel
  views, so the card fills the screen exactly and `.body` is the height left under our header.
- Full-space widgets (weather, timers, to-do, clock) are `container-type: size` on their host with an `aspect-ratio`
  fallback (plus `max-height: 100%`) where nothing gives them a height, and size everything as
  `min(Xcqw, Ycqh)` so they fit both dimensions. Keep a rough cqh height budget in a comment. The
  grid layout sets `align-self: stretch` on items, because grid items with an aspect ratio would
  otherwise sit at their ratio height instead of filling the box.
- Embedded card `transparency` (0-100) only overrides that card's `--ha-card-background`. It uses a
  `color-mix()` of `--va-card-base-background`, which `.body` captures from the theme, because a
  custom property can't reference its own inherited value. Text, border and shadow are untouched.
  `show_border: false` sets `--ha-card-border-width: 0` on the item host (inherited by the card
  and its nested cards; it overrides the panel view restore on `.body`). `scale` (25-200 %) is
  CSS `zoom` on the `.fill` wrapper, not a transform, so the scaled card still fills its box.
- **Definitions drive the editor.** `schema(t, config)` returns an ha-form schema (it can be
  conditional on current config), `stub` is what "Add widget" inserts, `validate()` throws for
  `setConfig`, and `describe()` gives the summary line in the widget list. The editor has no
  per-widget code.
- Element tags: `va-card-layout-<name>`, `va-card-widget-<name>`, `va-card-<editor-part>`.

### View Assist device data (`src/viewassist/`)

- Source of truth is `window.viewassist.config`, which View Assist's `view_assist.js` sets from the
  `registered` / `status_change` websocket events. It is the device `Status.as_dict()`
  (`devices/status.py`): `muted`, `do_not_disturb`, `mode`, `timers`, `status_icons`, ... and
  `config.{core,dashboard,default}`.
- VA replaces the object on every change. `store.ts` (one shared watcher) notifies subscribers
  at once, in a microtask (a burst notifies once), on whichever comes first: VA's
  `viewassist-status-changed` window event (`VA_STATUS_EVENT`, dispatched by newer view_assist.js
  after `process_config` / unregistering), or a setter `hookConfig()` installs on
  `window.viewassist.config` (older VA, no event; skipped if not configurable). A 1 s interval
  comparing references remains the safety net (VA not loaded yet, object replaced), and hooks a
  newly found object. Use `ViewAssistController` in elements and never read `window.viewassist`
  directly in render code.
- The card owns one controller and passes `va` down to the header and every widget (`VAWidget.va`).
  `va` is `undefined` off-device (desktop, editor), so everything must render sensibly without it.
- Timers: datetimes are ISO strings. Apply `server_time_delta` (`getServerTimeDelta()`) to
  countdowns. Statuses `running` / `snoozed` / `sounding` count as active.
- Header timers pill: one timer, `pillTimer()` (`viewassist/timers.ts`: the interval timer due
  first, a sounding one included, else the alarm/reminder due first), plus a `.badge` (inside the pill at its end, never above the header) with
  `activeTimers().length` when 2 or more (also the pill's `aria-label`, `card.timers.active`).
  No `count` option (`normalize()` drops an old one; it no longer validates).
  No `tap_action` (definition `tapAction: false`, `normalize()` drops an old
  one); tapping performs `view_assist.navigate` (`vaViewAction()`, see Header above).
  The pill is 0.85em (`--va-header-pill-font-size`) on `--va-card-base-background` at 75% (25% transparent; the card
  also sets it on `va-card-header`, night included) with the `--va-theme-*` text colours.
- Time format `auto` precedence: VA device `display_settings.time_format` (`hour_12`/`hour_24`) →
  HA profile → language (`resolveHourCycle(..., deviceFormat)`). The header clock has no
  `time_format` option (always `auto`; its `normalize()` drops an old key) and renders 12-hour
  time without AM/PM (`withoutDayPeriod()` in `utils/clock.ts`, which also drops the marker's
  space in any locale position). The clock widget has `time_format` (`auto` | `12` | `24`, a
  YAML number is accepted and normalised to a string) and `time_style` (`h:mm` | `hh:mm` |
  `h:mm a` | `hh:mm a`: leading zero via `formatTimeParts`' `leadingZero` plus `withoutHourZero()`,
  since some locales pad `numeric` hours; AM/PM only in 12 hour, `normalize()` drops it for `24`).
  The widget draws AM/PM as a `.period` span at `PERIOD_SCALE` (0.6em, on the time's baseline) right beside the time
  (`splitDayPeriod()` drops the space and keeps a leading marker first, e.g. Korean), and auto
  sizing counts it at that size (`timeWidthEm()`).
  Unset `time_style` is HA's way (`defaultTimeStyle()`: 09:05 in 24 hour, 9:05 in 12). Its
  editor tiles: 12/24 hour, then the time styles for it (all four for `auto`, two for `24`),
  labelled with 9:05 written in each (`timeStyleExample()`); the unset tile shows as selected
  through the schema field's `default` (the widget editor's icon tiles fall back to it).
- **Header status icons.** The `status_icons` element shows the device's own status bar
  (VA's `status_icons`, without its menu); custom `status_icon` elements were removed. `status-items.ts` must stay behaviour-compatible with the stock VA
  dashboard (`status_icons_content` + item templates in VA's dashboard.yaml): same system item
  names, icons and services, the `view:`/`entity:`/`service:` formats, and current-view hiding. When VA adds items there, add them here too.
  No dashboard path is hard-coded: weather / camera / music navigate to the device's
  `config.dashboard.<name>` exactly as configured (`configuredView()`), relative `view:` targets
  go under `config.dashboard.dashboard`, and without the setting the icon has action `none`
  (not tappable). Current-view hiding compares the item name and its configured path's last
  segment (`VIEW_ITEMS`).
- Type only the VA fields we use in `viewassist/types.ts`, and keep comments pointing at the Python
  source of each shape.

### Adding a widget

1. Create `src/widgets/<name>.ts` (use `clock.ts` as the template) with:
   - a `<Name>WidgetConfig extends WidgetConfig` interface with `type: '<name>'`,
   - a class extending `VAWidget<<Name>WidgetConfig>`,
   - `export const <name>Widget = defineWidget(...)` with `type`, `element`
     (`va-card-widget-<name>`), `icon`, `defaults`, `stub`, `schema` and optionally `validate` and
     `describe`.
2. Add it to `WIDGET_LIST` in `src/widgets/index.ts`.
3. Group its fields with `formSection()` into `style` (first its full/panel `layout` as
   `numberedChoice('layout', ...)`, labelled "Mode"; then background, transparency, sizes, font
   weights, spacing) and `settings` (the rest),
   and add `widgets.<name>.{name, fields.*, helpers.*, options.*}` (plus optional
   `sections.<section>.help`) to `en.json`.
4. If it shows entities, override `entities` and use `hass.formatEntityState()`. For View Assist
   device data, read `this.va`.
5. Add `test/<name>.test.ts`.
6. Give it both layouts (see below) without being asked.

### Widget layouts: full and panel (required)

Every widget we create has a `layout` option with **`full`** (default) and **`panel`**, following
the weather and timers widgets (`<NAME>_LAYOUTS` const, `data-layout` on the host, a conditional
schema, `normalize()` dropping the other layout's options, `options.layout.*` strings, tests and
README for both). Do this by default; don't ask whether to.

- **`full`**: designed for the whole card (a 1×1 grid) on a wall display, landscape: content
  spread across the width, sized against both dimensions (`min(Xcqw, Ycqh)`), 16:9 fallback ratio.
- **`panel`**: by default a **single column about a third of the screen wide** (e.g. one column
  of a 3-column grid), portrait: a title on top (`title` option with a localised default), then the
  content stacked vertically, always on a surface (`utils/surface.ts`, `transparency` option),
  3:4 fallback ratio.
- The panel must still look designed, not like the full layout squeezed. In a third-width column:
  generous but even padding, a clear size step from title to content, text sizes driven by cqw so
  they suit the narrow width (with px minimums so nothing gets tiny), consistent row heights and
  spacing, ellipsis instead of wrapping where rows must stay aligned, and nothing that only works
  wide (side-by-side groups, multi-column grids) unless it collapses gracefully. Check that both
  a short and an overflowing amount of content look right.
- If it isn't clear how a particular widget's panel should be structured (what to drop, merge or
  reorder for a single column), **ask the user before building it**. Otherwise use the
  single-column default above.

Adding a layout works the same way in `src/layouts/` (`defineLayout`, `LAYOUT_LIST`,
`layouts.<name>.*` strings), declaring its `slots` and optional `gridOptions`.

### Options conventions

- `snake_case` option keys, like HA.
- Every option has a default in `defaults`. The editor shows defaults and writes back only values
  that differ (`stripDefaults`), so YAML stays minimal.
- Select options are string values, localised via `options.<field>.<value>`.
- Size options (`*_font_size`, etc.) accept a number (px) or a CSS length (`6rem`, `20cqi`).
  Validate with `isCssSize` and apply with `cssSize()` through `styleMap`. When unset, fall back to
  the widget's responsive CSS default. Editor fields for sizes are `text` selectors with an
  examples helper.
- Font weight options use the named weights in `FONT_WEIGHTS` (`light`, `bold`, ...), never raw
  numbers. Validate with `isFontWeight`, apply with `cssFontWeight()`, and build the editor
  dropdown with `fontWeightSelector(common)`. Its labels come from `common.font_weights.*`.
- Text styling fields go one row per text element (a `grid` holding that element's size + weight),
  so the editor reads as "time: size | weight", then "date: size | weight".
- Strings shared across widgets live under `common.*`. `schema(t, config, common)` gets a
  translator for them.
- Validate in `validate()` with a clear `"<widget>: <field> must be ..."` message.
- Fields that only apply to some choices are hidden in the editor (conditional schema) and dropped
  from the saved config when they stop applying.
- Conditions on values mirror HA's conditional card: `state` (value or list), `state_not`, or
  neither (truthy). Compare as strings, since YAML and VA may differ in types.
- Positions are `left` | `center` | `right` (labels "Left / Middle / Right").
- Tap actions use HA's `ActionConfig` and `ui_action` selector and are dispatched with
  `fireTapAction()`. Never perform them while `preview` is set.

## Deployment with View Assist

- Output must remain **one self-contained ES module** (`inlineDynamicImports`, no chunks, no
  external CDN imports). View Assist serves `js_modules/` at `/view_assist/js/` and registers each
  file as a Lovelace resource from the `JSMODULES` list in `const.py`
  (`{"name", "filename", "version"}`), using the version as a cache-buster.
- When releasing: bump `package.json` version, build, copy `dist/view_assist_card.js` into
  `js_modules/`, and bump the matching `version` in `JSMODULES`.
- The file may be loaded twice (manual resource + View Assist, or stale cache). All element
  registration goes through `safeDefine()` and the `window.customCards` push is guarded. Never use
  `@customElement` or bare `customElements.define`.
- Target devices are often low-powered wall tablets / Android displays running the View Assist
  Companion App or Fully Kiosk. Keep the bundle small and rendering cheap.
- **First paint must be final.** Cards are created or re-attached when the device switches view,
  and on slow tablets anything that arrives a frame or a round trip later is visibly "building".
  Do the work before the first render where possible: seed state in `willUpdate` (not
  `updated`/`firstUpdated`), keep page-level caches of async data (forecast cache in
  `utils/weather.ts`, loaded background URLs, last panel height), keep data on re-attach instead
  of clearing it, and hold the space of anything still loading with placeholders so nothing
  reflows when it arrives.

## Coding standards

### TypeScript

- `strict` mode, no `any` (use `unknown` + narrowing). `import type` for type-only imports
  (`verbatimModuleSyntax` is on).
- Lit decorators use `experimentalDecorators` + `useDefineForClassFields: false` – same as the HA
  frontend. Don't switch decorator modes.
- Types for HA objects live in `src/types/ha.ts` and mirror the HA frontend names and shapes. Add
  only what is used. Do **not** add `custom-card-helpers` (unmaintained, out of date with HA).
- `home-assistant-js-websocket` is a dev dependency used for types only.

### Card contract (as HA core cards)

- `setConfig(config)` validates and **throws** an `Error` on invalid config. HA renders that as an
  error card. Apply defaults there, never mutate the incoming object.
- Implement `getCardSize()` (masonry) **and** `getGridOptions()` (sections view, 12-column grid).
- `static getConfigElement()` returns the editor; `static getStubConfig(hass)` returns a sensible
  working config (where a widget needs an entity, pick one from the user's real entities).
- `hass` is `@property({ attribute: false })`; internal state is `@state()` and `_`-prefixed.
- `hass` changes on every state change in the system. Widgets must not re-render for unrelated
  entities: list rendered entities in the `entities` getter (see Architecture).
- Handle missing or unavailable entities gracefully (`<ha-alert alert-type="warning">`). Never
  throw from `render()`.
- Never throw from a widget's `render()`. Bad or missing data renders a fallback.
- Respect `preview`: no side effects (actions, service calls) while previewing in the editor.

### Rendering & HA building blocks

- Wrap output in `<ha-card>`. Reuse HA elements rather than reimplementing them: `ha-state-icon`,
  `ha-icon`, `ha-alert`, `ha-form`, `ha-button`, `ha-tile-*` etc. These are HA internals and are
  lazy-loaded. Only use elements a core card already uses, and degrade gracefully if one is undefined.
- Display state with `hass.formatEntityState()` / `formatEntityAttributeValue()`, never raw
  `stateObj.state`, so units, translations and number formatting match HA.
- Dates/times: use `Intl` with the HA language (`hass.locale.language`), the HA 12/24h profile
  setting and the HA time-zone setting via `utils/datetime.ts`. Never hand-format dates. Cache
  `Intl.DateTimeFormat` instances.
- Actions (for interactive widgets): support `tap_action` / `hold_action` (and `double_tap_action` if needed) with the standard
  HA `ActionConfig` shape and dispatch `hass-action`. HA performs the action, so don't call services
  directly for standard actions. Interactive elements need `role="button"`, `tabindex="0"` and
  Enter/Space handling.

### Styling

- Styles only via `static styles = css` tagged templates. No inline style strings except dynamic
  values via `styleMap`. Subclasses compose with `[Base.styles, css...]`.
- Use HA theme variables (`--primary-text-color`, `--secondary-text-color`, `--primary-color`,
  `--ha-card-*`, `--ha-font-size-*`, `--state-icon-color`, ...) so every theme and dark mode work.
  No hard-coded colours.
- Expose sizing knobs as custom properties with HA-variable fallbacks (`--va-card-*` for the card and
  layouts, `--va-<widget>-*` for widgets), so View Assist dashboards/themes can scale for large
  displays.
- `ha-card` is an inline-size container: size widget text with `cqi` units inside `clamp()` so it
  scales with the card. Don't put `container-type: size` on `ha-card`, because it collapses masonry cards (full-space widgets use it on their own host, with an `aspect-ratio` fallback).
- The card should fill its grid cell (`:host { height: 100% }` in sections view) and handle text
  overflow (ellipsis) instead of breaking layout.

### Editor

- Above everything, one tab per display configuration (`configs.ts`); the main page below edits
  the selected one. The look follows grouped settings editors (e.g. Calendar Card Pro): rounded
  **groups** (`.group`, `.group-title`, `.group-help` in `groups.ts`), each with a short help line.
  `groupStyles` puts a 12px gap under every heading (title, title row or help) before the first
  part, whatever it is, and 24px between consecutive controls (icon tiles / ha-forms), so panel
  content goes directly in the `.group` (block-level: `ha-form`
  and `ha-alert` are made block there).
- The main page, in order: **Alternate configuration** (alternates only: name + Devices row),
  **Card settings** (`#group-card`, nav rows with summaries: Header, Background, Night mode),
  **Layout** (`va-card-layout-picker` tiles: the radio chooses a layout, the rest of the tile
  chooses it and opens its options page) and **Widgets & cards** (the item list + an
  `va-card-add-picker` pill). Rows (`renderNavRow`, ids `row-<page>`) open a page (`PageId`, rendered by
  `_renderPage` with `renderPageHeader`'s back arrow, content in `#page-<page>`). The
  configuration tabs show only on the main page. Every page is panels too, one control per line
  (no side-by-side rows): Header (Header: show; Appearance: size as icon tiles Small / Medium /
  Large / Extra large, overlay; Elements: list + add), Background (Source: source as icon tiles with short
  labels `editor.background.tiles.source.*`, then the image URL or colour picker; Appearance: fit as icon tiles Fill / Fit, dim, only for image sources), Night mode (one panel
  with help) and Devices (one panel). The layout's page puts its options in a group too
  (`#group-layout-options`, title/help from `layouts.<type>.page.*`, else `editor.layout_options`),
  and a layout's `editorElement` should render itself as a `.group` (the grid sizer does). New areas get a row in the group they belong
  to and their own page. Sub-editors (an item's options) replace the page, and the open page
  is kept so "back" returns to it (a header element goes back to the Header page). List rows
  (`va-card-item-list`) open the item from the row itself (chevron), with move up/down and
  remove beside it. "Add" lists are `va-card-add-picker` (our own, with icons), not HA menus or
  an ha-form dropdown. Item editors are panels too,
  on one page (no tabs): a widget's schema is split into panels by `formSection(name, fields)`
  (`utils/form-sections.ts`: HA's `expandable` with `flatten`, so data stays flat;
  `splitFormSections()` in the widget editor, one ha-form per panel sharing the data, empty panels
  dropped; titles/help from `widgets.<type>.sections.<name>.{title,help}`, loose fields in an
  "Options" panel). Every widget/card editor has three panels, in this order: **Layout and Positioning**,
  **Style** and **Settings** (section names `layout` / `style` / `settings`, titles from
  `editor.sections.*`, optional help from `widgets.<type>.sections.<name>.help`). Style holds the
  widget's mode (its `layout` option, labelled "Mode": `numberedChoice()` tiles numbered 1, 2, 3
  in option order), the background (`show_background`, `transparency`), sizes, font weights and
  spacing (and choices such as the to-do `style`, labelled "Theme": Home Assistant / Notepaper);
  Settings holds everything else. The first panel (`renderLayoutPanel` in
  `editor/placement.ts`) is where the item sits, in a placing layout: its position
  (`renderPlacement`: the placement's `editorElement` if it has one, else its ha-form fields;
  then its `iconChoices`, e.g. the grid's vertical alignment, as `va-card-icon-radio` tiles),
  then the widget's own `formSection('layout', ...)` fields (the widget editor takes that
  section out of its panels and passes it as `renderLayoutPanel`'s `extra`; without a placing
  layout it stays a panel of its own). Horizontal alignment is such a field:
  `utils/align.ts` `horizontalAlignField(common)` (left/center/right format-align tiles,
  `common.align.*`), `validateHorizontalAlign`, `FLEX_ALIGN`; used by the clock (default center)
  and the weather widget (`--weather-align` / `--weather-text-align` on `.weather`, moving the
  current weather, or the element; unset is the mode's own, `defaultWeatherAlign()`: left in
  full, center in panel/element, shown through the field's `default` and not saved).
  The grid's is `va-card-placement-grid` (`editor/placement-grid.ts`): the grid in proportion,
  other items muted (`gridAreas`), this one highlighted where it lands (an automatic item in its
  next free box; nothing saved until it changes). Drag it to move (pointer capture, live
  `_preview`, saved on release), drag an edge handle to resize (`resizeArea`), click a box to
  move there, arrows / Shift+arrows to move / resize, "Place automatically" to clear the box.
  Pure helpers `trackAt`, `moveArea`, `resizeArea`, `areaPlacement` are tested. The item editors
  get `widgets` + `index` from the main editor for it (`PlacementContext`). No panel when there's neither. The card item editor's Style is transparency, scale and border, and its Settings
  is HA's card editor. Header element editors: the element's own Options, then Position (&
  tap action); `headerElementSchema()` gives `position` as an `iconChoice()` (left / middle / right
  `mdiAlignHorizontal*` tiles), which `header-element-editor.ts` renders as `va-card-icon-radio`. Tests that read a widget's fields use `flattenFormSections()`. A choice can be shown
  as icon tiles with `iconChoice(name, [{ value, label, icon }])` (a plain `mode: 'list'` select
  for ha-form, plus our `icon_choice` key; the widget editor renders it as `va-card-icon-radio`
  and writes back each option's typed `value`, so booleans stay booleans).
  An option edited one of several ways (e.g. an icon picker or a placeholder text box) uses
  HA's own `choose` selector (`ha-selector-choose`, HA 2026.1+: label, toggle buttons, the
  chosen way's selector), via `chooseField(name, { way: selector }, { active, translationKey })`
  in `utils/form-sections.ts`, only when `hasChooseSelector(hass)` (else a single selector).
  HA's element works on `{ active_choice, [way]: value }`; the option stays plain: the widget
  editor gives the form that shape (`active` = the definition's `choose_active`, matching the
  saved value, or the way picked since, kept in `_chosen`, reset when another item opens; a
  plain field, not `@state`: an editor render of its own before the new config comes back hands
  fields their old value, and HA's code editor then undoes the edit),
  turns value changes back into the chosen way's value (a way not used yet has none, so
  switching clears the option), and labels the buttons through the form's `localizeValue`
  (`widgets.<type>.<translationKey>.choices.<way>`). The clock uses icon tiles for
  the date format (each tile labelled with
  today in that format, `dateFormatExample()`, from the `hass` the editor passes as `schema()`'s
  fourth argument; the format names without it) (show seconds / show
  date are switches, one per line); its `language` is YAML only.
- Tabs can carry an `action` icon button (`tab-action` event; also the Delete key on that tab).
  It is a sibling of the tab button inside a `.tab` wrapper, never nested in it.
  Tabs grow to fill the bar but never shrink below their label + action (no ellipsis); a bar
  with too many scrolls sideways.
- The editor ends with the card name and version (`CARD_VERSION`, `.version`), under the main
  view and every sub-editor, so a stale cached bundle is easy to spot.
- Tabs use our own `va-card-editor-tabs` (WAI-ARIA tabs pattern, HA theme variables), not HA's tab
  element, whose implementation has changed between releases.

- Build editors with HA's `<ha-form>` and a **declarative schema** from the definition using HA selectors (`entity`, `icon`,
  `ui_action`, `boolean`, `number`, `select`, …), like core card editors. Use `grid` and
  `expandable` schema types for grouping. Write custom form controls only when no selector fits.
- Call `loadHaComponents()` on connect so `ha-form` exists even if no core editor has been opened.
- The main editor saves keys in a fixed order (`orderConfig()` in `configs.ts`: type, version,
  variables, header,
  background, night_mode, layout, widgets, alternates (each name, devices, then the same), then
  any other keys), since HA writes the YAML in key order. Each widget / card item is
  `orderWidget()`: `type` first, then its other keys alphabetically (nested values such as
  `placement` or an embedded `card` config keep their order).
- On change, fire `config-changed` with a **new** config object and strip empty/cleared keys so the
  YAML stays minimal. Stop propagation of the inner `value-changed`.
- Labels and helpers come from `localize()`: `editor.*` for card-level fields,
  `widgets.<type>.fields.*` / `helpers.*` and `layouts.<type>.fields.*` for definitions. Helpers
  are optional and looked up with `tryLocalize`.
- Only use HA elements that have been stable for a long time (`ha-form`, `ha-icon-button`,
  `ha-svg-icon`, `ha-alert`). The exceptions are `hui-card-picker` / `hui-card-element-editor` for
  embedded cards: there is no alternative, and they are the de-facto API for stack-style custom
  cards. Use only their documented-by-usage surface (`hass`, `lovelace`, `value`, `toggleMode()`,
  `config-changed`, `GUImode-changed`). Prefer an ha-form `select` over `ha-select`/`ha-button-menu`, whose
  APIs change between HA releases.
- Icons come from `@mdi/js` paths (tree-shaken), as in HA core.

### Localisation

- All user-facing strings go through `localize(hass, key, values)` (or `scopedLocalize` in
  definitions). English in
  `src/localize/languages/en.json` is the source of truth. New languages are added as JSON and
  imported in `localize.ts`. Placeholders use `{name}`.
- Exception: `setConfig` errors (no `hass` available) are English.

### Events & utilities

- Dispatch events with `fireEvent()` (bubbles + composed), and declare new event detail types in
  the global `HASSDomEvents` interface.
- Clean up timers/listeners in `disconnectedCallback`. Cards are frequently detached and re-attached
  by HA.

### Testing

- Every behaviour change needs a Vitest spec in `test/`. Use `mockHass()` / `mockEntity()` from
  `test/helpers.ts`. Test config validation, rendering of each option, `shouldUpdate` filtering,
  timers (with `vi.useFakeTimers`), and editor `config-changed` output.
- Make time-based tests deterministic: fake system time, plus `time_zone: 'server'` in the mock
  locale (the mock server zone is UTC). Test at least one non-English locale.
- HA's own elements (`ha-card`, `ha-form`, …) are not defined in tests. Assert on our DOM and
  events, not on their internals.
- View Assist data in tests: set `window.viewassist = { config: {...}, server_time_delta }` and
  advance fake timers by `POLL_INTERVAL_MS` to propagate changes (or set
  `window.viewassist.config` and await a microtask once hooked; `test/viewassist-store.test.ts`). Reset it in `afterEach`.

### Dependencies

- Embedded assets: `.woff2` imports are inlined as data URLs by the `inlineFonts` rollup plugin
  (vitest resolves them to a URL). Vendor the file into `src/fonts/` with its licence, use a
  Latin subset, and keep its licence notice in a `/*! ... Open Font License ... */` comment, the
  only comment terser keeps. The only embedded font is Patrick Hand (~32 KB).
- Runtime dependencies are limited to `lit` and `@mdi/js` (plus small, tree-shakable libs when strongly
  justified). Everything else is a devDependency. Check bundle size after adding anything.
- TypeScript is pinned to 6.0.x because `typescript-eslint` doesn't yet support TS 7.

### Style & workflow

- Prettier (100 cols, single quotes, trailing commas) and ESLint are authoritative. Don't
  hand-format against them.
- Keep files focused: one element per file (one layout/widget per file), shared logic in `utils/`.
- Comment the _why_ (HA quirks, View Assist constraints), not the obvious _what_.
- Git: `origin` is the working fork (`msp1974/view_assist_card`), `upstream` is the project repo
  (`dinki/view_assist_card`). Work on branches from `main` and raise PRs to upstream; keep `main`
  in step with `upstream/main`.
- Don't commit, tag or publish unless asked. Commit messages are imperative and scoped
  (e.g. `card: add hold action support`).
