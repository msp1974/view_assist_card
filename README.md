# View Assist Card

A Home Assistant Lovelace card distributed with the [View Assist](https://github.com/dinki/View-Assist) integration.

## Configuration

```yaml
type: custom:view-assist-card
version: 1.2.0 # optional: your configuration's own version, shown (not editable) in the editor
background:
  source: view_assist # view_assist (default) | image | none
  image: /local/backgrounds/kitchen.jpg # when source is image
  fit: cover # cover | contain
  dim: 20 # darken 0-90 %
header: # header: {} is a header with every element at its defaults
  # show: false hides the header but keeps its options
  height: default # small | default | large | x_large
  overlay: false # true: draw the header over the content, which starts at the top
  # One key per element, only needed for options that differ from the defaults shown here.
  clock: # time only - use the clock widget for a date
    show: true # on by default
    position: left # left | center | right
    show_seconds: false
    font_size: 2rem # optional, defaults to the header text size
  weather:
    show: false # off by default
    entity: weather.home # optional, YAML only; defaults to the View Assist device weather entity
    position: left
    unit: full # none (21) | degree (21°) | full (21 °C, default)
    icon_size: 0 # -50 to 50: % smaller / larger than the header's icons
    text_size: 0 # -50 to 50: % smaller / larger than the header's text
  timers:
    show: true
    position: center
    show_name: false
  status_icons: # the device's own View Assist status icons
    show: true
    position: right
  menu:
    show: true
    position: right
layout:
  type: grid # layout: grid  (shorthand also accepted); the default
  columns: 1
  rows: 2
  gap: 8
widgets:
  - type: clock # 12/24 hour follows the View Assist device, then your HA profile
    show_seconds: false
    show_date: true
    date_format: full # short (Sun, Dec 6 / Sun 6 Dec) | medium | long | full; all in your language's order
    time_format: auto # auto (View Assist device, then HA profile) | 12 | 24
    time_style: 'h:mm' # h:mm | hh:mm (leading zero) | 'h:mm a' | 'hh:mm a' (AM/PM, 12 hour only)
    align: center # left | center | right (time and date)
    language: fr # optional, YAML only (not in the editor); defaults to your HA language
    size_mode: auto # auto (fit the box) | manual (the font options below)
    date_ratio: 25 # auto: the date's size as % of the time's (10-100)
    date_spacing: 2 # 0-5: space between time and date (2 = none; each step 0.1 of the time's size)
    # manual only:
    time_font_size: 8rem # optional: px number or CSS size (rem, em, %, vw, cqi = % of card width)
    date_font_size: 32 # optional, 32 = 32px
    time_font_weight: light # optional: thin | extra_light | light | regular | medium | semi_bold | bold | extra_bold | black
    date_font_weight: medium # optional
```

`version` is a label for your own use, such as the version of a dashboard template the card came
from. It is text or a number, written in YAML. The visual editor shows it at the top of Card
settings as **Configuration version**, but can't change it, and it is always saved right after
`type`. It does nothing else.

**Text size** (`size_mode`): `auto` (the default, **Fit the box**) makes the time as large as fits
its box, width and height, with the date at `date_ratio` % of the time's size (**Date size**,
default 25%). The fit is worked out from the text's length, so it allows a little room; the time
keeps its size when the hour gains a digit. `manual` (**Set sizes**) shows the font size and weight
options: by default the time is 40vh and the date 10vh (a share of the screen height), and set
font sizes are used exactly as given. A clock saved before this option with a font size or weight
set stays manual. The clock widget's `time_format` sets 12 or 24 hour; `auto` (the default) uses the 12/24-hour
setting of the View Assist device, then your Home Assistant profile, then the language.
`time_style` adds or removes the hour's leading zero and, in 12-hour time, AM/PM (drawn smaller,
right beside the time); without it the
time is written as Home Assistant does (09:05 in 24 hour, 9:05 in 12 hour, no AM/PM, like a
bedside or kitchen clock). The header clock always follows the device / profile, with no AM/PM; an
old `time_format` option on it is ignored and removed on the next edit.

All options are optional and everything can be configured in the visual editor. The header
appears when `header:` is present (`show: false` hides it but keeps its settings).

### The editor

The visual editor groups the options on one page: **Card settings** (the header, background and
night mode, each with a summary, opening its own page), **Layout** (pick a layout from the tiles;
select the chosen one to change its settings) and **Widgets & cards** (open one to change it;
**Add widget or card** lists what can be added). Every page has a back arrow to return. A widget's or card's
options are in three panels: **Layout and Positioning** (in a grid, an interactive picture to drag
it into place and size it, and its vertical alignment; for the clock and weather, also their
horizontal alignment), **Style** (its **Mode**, full page or panel,
as numbered tiles; background, sizes, font weights and spacing; the to-do list's **Theme**: Home
Assistant or Notepaper) and **Settings** (everything else).

### Background

By default the card shows the View Assist device's background, including rotating backgrounds,
with a cross-fade when it changes. Set `source: image` with an `image` URL to use a different
picture, or `source: none` for the normal theme background. Shorthand works too:
`background: none` or `background: /local/kitchen.jpg`. While an image is shown, text switches to
white (override with `--va-background-text-color`).

### Night mode

While the View Assist device's `night_mode` is on (set by choosing the `night` mode by voice, an
automation or the device's mode select, and turned off again by the `normal` mode), the card
switches to night mode so it can stay on in a bedroom: the
background image is hidden, the card turns black with dark panels and light text (the notepaper
to-do list becomes dark paper too), and then everything, including embedded Home Assistant cards
and images, is dimmed and warmed (less blue light). It switches back when the mode changes.

```yaml
night_mode:
  brightness: 10 # 0-50, % brightness at night; lower is darker, 0 is a black screen (default 10)
```

The options are on the editor's **Night mode** page (under **Card settings**). Colours can be themed with `--va-night-background`,
`--va-night-surface-color`, `--va-night-text-color` and `--va-night-secondary-text-color`.

### Screen taps

On a View Assist device, a single, double or triple tap or a long press anywhere on the card is
passed to View Assist, which performs the action set for that gesture on the device (if any).

Taps on things that have their own taps don't count: embedded Home Assistant cards, the menu,
header icons, buttons and other controls. A press that moves is a scroll, not a tap. A tap waits
0.3 seconds for another, so a single tap is passed on after that; a long press is half a second.
Nothing happens in the editor preview, off a View Assist device, or with a View Assist version
that doesn't handle screen taps.

### Alternate configurations (experimental)

A card can hold alternate configurations for particular View Assist devices, each with its own
background, night mode, header, layout and widgets. The top-level options are the main
configuration, `default`; `alternates` lists the others with the same options plus a `name` and
the `devices` that show it:

```yaml
type: custom:view-assist-card
layout: { type: grid, columns: 1 }
widgets:
  - type: clock
alternates:
  - name: music
    devices: # View Assist device names, as set up in the integration
      - Kitchen
      - Lounge
    header:
      timers: { show: false } # everything else at its defaults
    layout: { type: grid, columns: 2 }
    widgets:
      - type: card
        card: { type: media-control, entity: media_player.kitchen }
```

On a View Assist device, the card draws the first alternate whose `devices` include that device's
name (its `config.core.name`), and `default` everywhere else, including browsers that aren't View
Assist devices. An alternate inherits nothing from `default`. Names must be unique, and `default`
is taken by the main configuration.

In the editor, each configuration is a tab above its options, and the preview shows the one being
edited. **+** adds an alternate as a copy of the default, the delete icon on an
alternate's tab removes it (after asking), and an alternate's page starts with its name and a **Devices** row, which lists the
View Assist devices set up in Home Assistant to tick; a device another alternate already uses is
marked, since the first one wins.

### Header

The header always has the same five elements: clock, weather, timers, status icons and menu. The
editor's **Header** page (under **Card settings**) lists them all, in that fixed order, each with
a switch to turn it on or off; select one to change it. Elements can't be added, removed,
repeated or reordered. In YAML each element has its own key under `header` (`clock`,
`weather`, `timers`, `status_icons`, `menu`) holding its options, and the key is left out while
they are all defaults. Each has `show` (on by default, except the weather), a `position`
(`left`, `center` or `right`; elements in the same zone are drawn in the fixed order; by default
clock and weather left, timers in the middle, status icons and menu right), plus its own
options. No element has a `tap_action`: each does what it does on the View Assist dashboard (an
old `tap_action` is ignored and removed on the next edit).

Older headers with an `elements` list keep working: each element moves to its key (an element
the list left out stays as it was: the clock, status icons and menu on, the weather and timers
off), and the editor saves the new form on the next change. The old `view_assist_icons` element
is now `status_icons`.

`height` sets the size of the header's icons and text, and so its height: `small` (about 0.7×),
`default` (medium), `large` (about 1.35×) or `x_large` (about 1.8×). Every size scales with the card width between a minimum and a
maximum, so it suits phones and large wall displays alike. The height is fixed by the size (the
icon size plus padding), not by what the header shows, so the layout below doesn't move when
status icons appear or disappear; anything taller overflows it, centred. Themes can still
override the text size with `--va-header-font-size` and the height with `--va-header-height`.

The timers pill sits on the theme's card background (the night palette in night mode) with the
theme's text colour, 25% see-through, drawn over any other header item that runs into it, at 0.85× the header text. Themes can override these with
`--va-header-pill-background` and `--va-header-pill-font-size`.

`overlay: true` draws the header over the content instead of above it, so the layout (e.g. a grid
or a full-page widget) starts at the very top of the screen and uses the whole height. The
header's empty space lets taps through to the content underneath; its own items stay tappable.

- **Weather**: condition icon and current temperature. Tapping it shows the device's weather
  view, as set in its View Assist dashboard settings (`weather`), through View Assist's
  `view_assist.navigate` service, as the timers pill does. It has no `tap_action` option (an old
  one is ignored and removed on the next edit), and isn't tappable off a View Assist device.
- **Clock**: time only (no date), with seconds and font size options. Like the clock widget, it
  follows the device / Home Assistant 12/24-hour setting and shows no AM/PM. Tapping it shows the device's home
  view (dashboard setting `home`) through View Assist's `view_assist.navigate` service; it isn't
  tappable off a View Assist device.
- **Timers**: a pill with one View Assist timer: the interval timer due to expire first, or, when
  none is running, the next alarm or reminder. Timers count down, while alarms and reminders show
  their time (with weekday if more than a day away). Sounding timers flash. With two or more
  timers, alarms and reminders active, a badge at the end of the pill shows how many (themable with
  `--va-header-pill-badge-color` / `--va-header-pill-badge-text-color`). An old `count` option is
  ignored and removed on the next edit. Tapping it shows the device's timers view, as set in its View Assist dashboard
  settings (`timers`, by default `/view-assist/alarm`), through View Assist's
  `view_assist.navigate` service. It has no `tap_action` option (an old one is ignored and
  removed on the next edit), and isn't tappable off a View Assist device.
- **Status icons** (`status_icons`): the device's own status bar, exactly as on the stock View Assist
  dashboard: mic muted, do not disturb, hold, `view:`/`entity:`/`service:` items added with
  `view_assist.add_status_item`. Tapping does the same as on the dashboard, so this element has
  no `tap_action` of its own. The weather, camera and music icons open the device's own weather,
  camera and music views as set in View Assist, and a `view:` item without a leading `/` is under
  the device's dashboard path; nothing is assumed, so without that setting the icon isn't
  tappable. View Assist's own menu button (and the menu items it opens) is left
  out: the menu element replaces it. An old `show_menu` option is ignored and removed on the next
  edit. The icons sit close together as one group (a gap of 15% of the icon size;
  theme it with `--va-header-status-icon-gap`).
- **Menu**: opens the card menu (below). Even when on, it only shows while the View Assist
  device's menu is enabled with its button visible (dashboard display setting `menu_config:
menu_enabled_button_visible`), as on the stock dashboard. In the editor preview on a browser
  that isn't a View Assist device it always shows, so it can be placed.

Custom status icons (`type: status_icon`, shown while a View Assist value matched) were removed:
old ones are ignored, and the editor drops them on the next change.

Timers, status icons and the default weather entity come from the live View Assist device data
(`window.viewassist`). In a browser that isn't a View Assist device, set the weather element's
`entity` explicitly; timers and status icons stay hidden.

Headers written before the `elements` list (`header: { weather: ..., view_assist_icons: ...,
status_icons: [...] }`) are read with the current meaning of each key: `view_assist_icons`
becomes `status_icons` (off unless it had `show: true`), and the old custom `status_icons` list
is dropped. Their `weather` now follows the weather's current default (off): add `show: true`
to keep it.

#### Menu element

A `menu` header element is a menu button (with an optional `name` beside the icon) that opens a
panel listing the View Assist device's menu items. The panel comes in from the side the button is
on: from the left or right edge (as tall as the card, one item per row) for a button on the left
or right, or from the top (as wide as the card, the items wrapping across it) for a button in the
middle. Tapping an item runs its action and closes the panel (so do the backdrop, the close button and Escape). The
item for the page the device is on is highlighted. Like View Assist's own menu, the panel closes
by itself when nothing is chosen within the device's menu timeout (View Assist's `menu_timeout`
display setting, in seconds; 0 keeps it open).

The items come from the View Assist device's Menu options (`config.dashboard.menu`). Each has a
`name`, an optional `icon` and an `action`:

- `navigate`: shows the `view` on the device with `view_assist.navigate`, passing `view` exactly as
  written;
- `toggle_entity`: toggles the `entity` with `homeassistant.toggle`. Its icon takes the theme's
  state colour: the on colour while on, the off colour while off, the unavailable colour when
  unavailable.

```yaml
menu:
  - name: Home
    icon: mdi:home
    action: navigate
    view: /view-assist/clock
  - name: Kitchen light
    icon: mdi:lightbulb
    action: toggle_entity
    entity: light.kitchen
```

Items with another action, or without their `view` / `entity`, are left out.

In the editor the menu element has its position and a panel transparency slider (default 10%);
`name` is set in YAML.

```yaml
header:
  menu:
    position: right # left | center | right (default right)
    name: Menu # optional text beside the icon
    transparency: 10 # 0-100 %: how much of the card shows through the panel (default 10)
```

From the left or right, the panel is as wide as its widest item plus 30% (at most the card's
width). Up to 50%
transparency the panel keeps the theme's text colours; beyond that it uses the card's
(light over a background image).

Theme the panel with `--va-card-menu-background`, `--va-card-menu-font-size`, `--va-card-menu-icon-color` and `--va-card-menu-scrim`.

### Home Assistant cards

Any Home Assistant or custom card can be placed alongside widgets:

```yaml
widgets:
  - type: clock
  - type: card
    transparency: 40 # optional 0-100, see-through card background (0 = solid)
    show_border: false # optional, removes the card's border (default true)
    scale: 120 # optional 25-200, % size of the card's content (default 100)
    card:
      type: entities
      entities: [light.kitchen, light.lounge]
```

In the editor, choose **Home Assistant card** from **Add widget or card**: an **Add card** window
opens with Home Assistant's own card picker. Pick a card and its editor (visual or code) opens.
**Change card type** in that editor uses the same window, keeping the card's transparency, scale and
border.

In a grid box with vertical alignment **Stretch** (the default), the card fills the box the way
a sections view fills its cells: cards that normally keep an aspect ratio, such as the map, iframe
and area cards, fill the whole box instead. With top, middle or bottom alignment, or inside a
Card Grid, the card keeps its own height (for the map, its `aspect_ratio`, square by default).

If a custom card (`custom:...`) isn't installed, a large error bar at the bottom of its area says
so, instead of Home Assistant's configuration error. It shows the card as soon as it is installed.

#### View Assist values in card options

Any option of an embedded card (at any depth, including cards inside stacks) can use a View Assist
device value with a `{va:<path>}` placeholder. The path is a dot path into the device's View Assist
status (`window.viewassist.config`), e.g. `config.default.weather_entity`:

```yaml
- type: card
  card:
    type: weather-forecast
    entity: '{va:config.default.weather_entity}' # the whole value: keeps its type
- type: card
  card:
    type: markdown
    content: "Mode: {va:mode} · {{ states('sun.sun') }}" # inside text, next to an HA template
```

- As the whole value, the placeholder is replaced by the value itself, so numbers, true/false and
  lists keep their type. Inside longer text it is inserted as text (lists joined with commas).
- When there is no value (unknown path, or a browser that isn't a View Assist device, such as the
  editor preview), a whole-value placeholder removes that option so the card uses its default, and
  a placeholder in text becomes empty.
- On a View Assist device, a card with placeholders waits (up to 10 seconds) for the device's View
  Assist data before it is first built, since that data arrives a moment after the dashboard
  loads.
- When the View Assist value changes, the card is updated in place. It is rebuilt instead if its
  card type changes, or if it was first built with values missing.
- It doesn't clash with HA's own templates (`{{ }}`, `{% %}`) or other custom card syntaxes
  (`[[[ ]]]`, `${ }`): only `{va:...}` is replaced. Placeholders are saved as typed; the code
  editor is the easiest place to enter them, as visual pickers (e.g. for entities) may not show
  them.

#### Card variables

`variables:` (card-wide: shared by the default and every alternate configuration) gives names to
values used as `{var:<name>}`: anywhere in an embedded card's options (and the Card Grid's
cards), just like `{va:...}`, and in the View Assist widgets' own options. Each value is plain text (or a
number, or true/false), a View Assist value, or a Home Assistant template, which Home Assistant
renders and keeps up to date as the states it uses change:

```yaml
type: custom:view-assist-card
variables:
  room: '{va:config.core.name}' # a View Assist value (a whole value keeps its type)
  light: light.kitchen
  outside: "{{ states('sensor.outside_temperature') | round(0) }}°" # a template
  greeting: "{{ 'Good morning' if now().hour < 12 else 'Hello' }}, {{ room }}"
widgets:
  - type: card
    card:
      type: tile
      entity: '{var:light}'
      name: '{var:greeting} · {var:outside}'
```

- Names use letters, digits and `_`, starting with a letter or `_`.
- Inside a template's code (`{{ }}` / `{% %}`), `{va:...}` is the value itself, so lists,
  numbers and true/false keep their type: `{{ {va:cameras} | count }}`, `{% if {va:muted} %}`
  (a missing value is `none`). Inside quotes (`states('{va:config.default.weather_entity}')`) and
  in the template's plain text it is inserted as text. The plain (non-template) variables are
  available by name (`{{ room }}` above). Variables can't use other templates'
  results.
- A template's result keeps its type when it is the whole value (`{var:count}` of
  `{{ states('sensor.x') | int }}` is a number), and a template that returns a mapping can be
  read with a dot path (`{var:info.unit}`).
- A card using a template variable waits (up to 10 seconds) for its first result, then updates
  in place when it changes. A template with an error counts as no value (see the browser
  console); a variable that isn't defined is the same.
- In a widget's own options (e.g. `time_format: '{var:clock_format}'` on the clock), a missing
  value uses the option's default, and a value the widget doesn't accept shows a warning in its
  place. These are YAML only: the visual editor can't show them, and changing that option there
  replaces the variable. `{va:...}` isn't filled in widget options (use a variable holding it), except in the
  alert widget's icon and lines.
- The Card Grid's `cards` can be a variable, e.g. a template returning a list of card configs
  (`cards: '{var:my_cards}'`); entries that aren't cards are left out.
- In the editor they are under **Card settings → Variables**. Each value is in Home Assistant's
  template editor, whose test button shows the result as cards get it: `{va:...}` filled in and
  the other plain variables available by name. View Assist values are only filled in on a View
  Assist device (elsewhere they are empty, or `none` in template code).

### Layouts

| Type   | Slots  | Description                                                                                                                               |
| ------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `grid` | `main` | A 1×1 to 4×3 grid of boxes (equal, or sized per column and row); each widget or card picks its box and how many columns and rows it fills |
| `view` | `main` | An existing dashboard view shown inside the card (widgets sit above)                                                                      |

The grid is the default layout. The stack layout has been removed: a card that used it, or had no
layout, is shown as a grid with a box per widget (one column for a vertical stack, one row for a
horizontal one, keeping its gap), and the editor saves it that way on the next change.

Grid layout options:

```yaml
layout:
  type: grid
  columns: 2 # 1-4
  rows: 2 # 1-3
  gap: 8 # px between boxes
  padding: 8 # px between the grid and the edge of the card (screen)
  column_widths: [50, 25, 25] # optional, experimental: % of the width per column (default equal)
  row_heights: [70, 30] # optional, experimental: % of the height per row (default equal)
  overflow: false # true lets items draw beyond their box
widgets:
  - type: clock
    placement: { row: 1, column: 1, column_span: 2 } # top row, both columns
  - type: card
    card: { type: weather-forecast, entity: weather.home }
    placement: { row: 2, column: 2, align: center } # align: stretch (fill the box, default), start (top), center (middle), end (bottom)
  - type: card # no placement: fills the next free box
    card: { type: tile, entity: light.kitchen }
```

The grid fills the card, with equal boxes unless sized (below). In the editor, each widget's and
card's **Layout and Positioning** panel shows the grid with the other items in it: drag the item to
another box, drag its edges to fill more or fewer columns and rows, or click a box to move it there
(an item on **Automatic** is shown in the next free box until you move it; **Place automatically**
puts it back). Below the grid is its **vertical alignment**: fill the box (default), or the top,
middle or bottom of it. Items left on **Automatic** fill the free boxes in
order. If the grid is made smaller later, items are kept inside it.

Every item takes its whole box, and alignment decides where its content sits in it: with
**Fill the box** the content (a widget's panel or background, or an embedded card) stretches to
the box's height; with top, middle or bottom it is drawn at its own height at that edge. Widgets still size their text from the box, and font sizes you set (e.g. the clock's) are
used as given, whichever alignment is chosen.

`overflow` (**Let items extend beyond their box**): off (default), anything larger than its box is
cut off at the box's edge (an embedded card's shadow still shows); on, it is drawn over the
boxes around it.

**Column and row sizes (experimental):** under the grid options, the editor shows a picture of the
grid with each column's and row's share in %, and each widget or card filling the boxes it uses
(its name, or the card type), so empty boxes stand out. Drag the lines between them to resize (or focus a
line and use the arrow keys, with Shift for 5% steps); each stays at least 5%, and the change is
saved when you let go. **Make equal** goes back to equal boxes. The sizes are shares of the space
left after the gaps, so they needn't add up to exactly 100. Sizes for a different number of
columns or rows are ignored, and the editor drops them when you change the count.

View layout options:

```yaml
layout:
  type: view
  view: music # view path (as in its URL) or position (0 = first)
  dashboard: view-assist # optional, defaults to the dashboard the card is on
```

Shows the cards of an existing view under the card's header and background, arranged as the view
arranges them: panel views show their first card filling the space, masonry views flow their cards
into columns, and sections views use HA's 12-column section grid with each card's own size, and each
section's width (including full width) and height. As in HA, a section never spans more columns
than fit the screen. Edits to
the view show up live, and a view too tall for the screen scrolls inside the card. Not reproduced:
view badges, card and section visibility conditions, and automatically generated (strategy) views.
A view can't contain a card that shows the same view. Theme with `--va-view-gap`,
`--va-view-padding` and `--va-view-column-width`; sections follow HA's own
`--ha-view-sections-*` theme variables.

### Screen height

In a panel view (how View Assist shows dashboards) the card fills the screen from its top edge to
the bottom, whether or not the Home Assistant header is shown. Themes can set a fixed height
instead with `--va-card-panel-height`.

### Widgets

| Type        | Description                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------- |
| `clock`     | Digital clock and date, follows the device/HA 12/24h, language and time zone (no AM/PM)           |
| `weather`   | Current weather, optional hourly forecast and an N-day forecast                                   |
| `timers`    | All View Assist timers, alarms, reminders and delayed commands with countdowns and cancel buttons |
| `todo`      | A Home Assistant to-do list, with a button to tick off each item                                  |
| `alert`     | An icon, a bold header and lines of text on the theme's card background                           |
| `html`      | Your own HTML, with View Assist values and card variables filled in                               |
| `card`      | Any Home Assistant or custom card (`card:` holds its config)                                      |
| `card_grid` | Several Home Assistant cards, arranged automatically by how many there are                        |

#### Weather widget

```yaml
widgets:
  - type: weather # shows the View Assist device's weather entity
    layout: full # full | panel | element
    style: default # default (the HA theme) | notepaper
    days: 5 # 3-7, starting tomorrow (today is shown with the current weather)
    show_details: true # feels like, humidity, wind
    show_hourly: false # hourly forecast to the right of the current weather (full layout only)
    hours: 6 # 3-12, starting with the current hour
    show_background: false # the theme's card background behind the weather
    transparency: 0 # 0-100, how see-through that background is
    align: left # left | center | right: the current weather across the box (default: left in full, center in panel and element)
    # element layout only:
    unit: full # none (21) | degree (21°) | full (21 °C)
    icon_font_size: 96px # px or a CSS length (default 10cqi: a tenth of the card width)
    temperature_font_size: 4rem # px or a CSS length (default 7cqi)
    temperature_font_weight: bold # thin | light | regular | medium | bold | ...
```

The widget always shows the View Assist device's weather entity (its `default.weather_entity`
setting), so each device shows its own weather. Off-device (e.g. a desktop browser) it shows a
message instead. Older configs with an `entity` option keep working; the option is ignored and
removed on the next edit.

Layouts:

- `full` (default): the current weather on top, optionally with the hourly forecast to its right,
  and the days as a row of tiles below.
- `panel`: the current weather centred on top, and the days listed below it, one row each with the
  icon, chance of rain, and the high (large) with the low (smaller, muted). Rows share the height evenly up to a maximum
  (`--va-weather-row-max`). Suited to a narrow grid box; without a given height it is 3:4.
- `element`: just the icon and temperature, drawn as the header's weather element and centred.
  Its sizes don't depend on the box it is in: by default they are a share of the card's width
  (icon 10cqi, temperature 7cqi; themable with `--va-weather-element-icon-size` /
  `--va-weather-element-font-size`), or the `icon_font_size` / `temperature_font_size` you set,
  with `temperature_font_weight`. `--va-weather-element-gap` (default 0.08em) is the space
  between the icon and temperature. It has the header element's `unit` option. No forecast is
  fetched; without a given height it is 2:1. An older `icon_size` / `text_size` is ignored and
  removed on the next edit.

The clock and weather text lines are only as tall as their font, and the weather has no padding
unless its background is shown, so an item anchored to the top, middle or bottom of its box (or
sharing one) is only as tall as what it shows.

`show_background` puts the theme's card background behind the widget (with some padding inside it), in any layout, and
`transparency` lets the View Assist background show through it (like an embedded card's). On a
mostly solid background (transparency up to 50) the theme's own text colours are used instead of
the light text shown over background images.

Forecasts use Home Assistant's forecast subscription: daily when the integration provides it,
otherwise twice-daily or hourly data merged into days. The hourly strip needs a weather entity that
provides hourly data (it is left out otherwise), lists the hours in one column (split over two when there are more than 6) and follows the 12/24-hour setting like the clock. Condition colours can be themed with
`--va-weather-<condition>-color` (e.g. `--va-weather-sunny-color`).

The weather widget scales to both the width and the height of the space it has, so it never runs
off the bottom of the screen: in a grid it fills its box (a 1×1 grid makes it full page), and
elsewhere it uses a 16:9 shape capped at the available height, changeable with
`--va-weather-aspect-ratio`. Forecast tiles share the width equally and the row is centred; each tile is capped (by default relative to the page height) so it stays tile-shaped on very wide screens, changeable with `--va-weather-day-max-width`.

#### Timers widget

```yaml
widgets:
  - type: timers
    layout: full # full | panel
    title: Timers # panel only; defaults to "Timers" in the HA language
    show_background: false # full only; the panel (and notepaper) always has its background
    transparency: 0 # 0-100, how see-through the background is
    confirm_cancel: false # ask before cancelling
```

Shows the device's timers from View Assist: ringing ones first (highlighted, with a dismiss
button), then the soonest to go off. Each has an icon for its kind and a cancel button, which calls
`view_assist.cancel_timer`. Interval timers ("10 minutes") show their name (or the spoken request,
or the duration) and a live countdown. Time-based alarms and reminders ("at 7am") show their name if
one was given, the time and the day or date.

Layouts:

- `full` (default): tiles two wide (one on narrow cards) with a capped height
  (`--va-timers-tile-max-height`), so a few timers don't stretch across the page. While they fit
  they are centred vertically; when there are more, the list starts at the top and scrolls. A
  single timer is one larger tile in the centre (`--va-timers-single-width`,
  `--va-timers-single-max-height`), with the usual button size. No background unless
  `show_background` is set. Without a given height it is 16:9.
- `panel`: always on a background, with a title at the top and the timers stacked below it, one per
  row; the list scrolls under the title. The title size can be changed with
  `--va-timers-title-font-size`. Without a given height it is 3:4.

The background is the theme's card background, which `transparency` makes see-through (up to 50%
the theme's text colours are used, as for the weather widget). With no timers, "No timers set" is
shown in the centre. Like the weather widget, it fills its grid box (use a 1×1 grid for a full
timers page); elsewhere its shape (`--va-timers-aspect-ratio`) is capped at the available height.
Colours can be themed with
`--va-timers-<timer|alarm|reminder|command>-color` and `--va-timers-sounding-color`.

#### To-do list widget

```yaml
widgets:
  - type: todo # shows the View Assist device's list
    layout: full # full | panel
    title: Shopping # defaults to the list's name
    show_completed: false # true: completed items too, after the active ones
    show_background: false # full only; the panel always has its background
    transparency: 0 # 0-100, how see-through the background is
    scale: 100 # 50-200, % size of the items (fewer or more fit on each page)
```

Shows the View Assist device's to-do list (its `list` value, the list it last showed, e.g. after
"show my shopping list"), so each device shows its own and it follows the device when another list
is asked for. The list is read from View Assist just before the widget is drawn (also when the
view is opened again), so it shows the list just asked for rather than the previous one. Any
`entity` option is ignored and removed on the next edit.

While the device has no list (e.g. after a restart, before a list has been asked for), or
off-device, the widget lists your to-do lists with their item counts: tap one to show it. The
choice is remembered in that browser, and the button next to the title goes back to the lists to
choose another. With only one list (that isn't unavailable) there is nothing to choose, so it is
shown straight away. The device's own list always takes priority once View Assist sets one.

Layouts:

- `full` (default): for the whole screen (a 1×1 grid). The list spreads over up to three columns,
  as many as it needs and the width allows, with wide margins. No background unless
  `show_background` is set. Without a given height it is 16:9.
- `panel`: a narrow titled panel, about a third of the screen wide (e.g. one column of a 3-column
  grid), always on a background. One column, or two when it is wide enough. Without a given
  height it is 3:4.

Styles:

- `default`: follows the Home Assistant theme (the theme's card background and text colours).
- `notepaper`: a handwritten shopping list. The list is written in a handwriting font on cream,
  blue-lined notepaper with a red margin line and a double rule under the title. Ruled lines run
  down the whole page, one per row, and ticked items are struck through. The paper is always shown
  (`show_background` and `transparency` don't apply). The handwriting font is Patrick Hand, a clear, print-style hand,
  embedded in the card so every device looks the same and nothing is downloaded (about 32 KB, only
  added to the page when a notepaper list is shown). Set `--va-todo-handwriting-font` in a theme to
  use another font. Colours can be themed with `--va-todo-paper-color`,
  `--va-todo-paper-ink-color`, `--va-todo-paper-line-color` and `--va-todo-paper-margin-color`.

The items are listed under a title. Each item has a
circle to tick it off (`todo.update_item`); with `show_completed`, completed items are listed after
the rest, struck through, and ticking one again marks it as not done. Lists that don't allow
editing show the circles without buttons. The list updates live as it changes in HA.

The list never runs past its space. Items fill one column, then wrap into the next column when the
widget is wide enough, and when there are still more they are split into pages, with back and
forward buttons and the page number in the last row of the last column. Full columns stretch their
rows slightly to use the whole height. Like the other full-space widgets it fills
its grid box; elsewhere its shape (`--va-todo-aspect-ratio`, 3:4 by default) is capped at the
available height. Sizes can be changed with `scale`, or `--va-todo-font-size` for the base size (the rows and the
title, about a third larger than the items, scale with both); `--va-todo-title-font-size` sets the
title on its own, colours with `--va-todo-check-color` and `--va-todo-done-color`.

#### Alert widget

```yaml
widgets:
  - type: alert
    layout: full # full | panel
    icon: mdi:alert-circle-outline # the default
    icon_color: red # optional: any CSS colour (red, '#ff0000', rgb(255, 0, 0)); default the text colour
    show_divider: true # a line between the icon and the text
    header: Smoke detected # optional: larger and bold
    header_color: '#ff0000' # optional, as icon_color; default the theme's text colour
    lines: # optional: the text under the header
      - Kitchen
      - '{var:alarm_time}'
    lines_color: orange # optional, as icon_color; default the theme's secondary text colour
    align: left # left | center | right; default left in full, center in panel
    transparency: 0 # 0-100, how see-through the background is
    header_font_size: 48px # optional; empty fits the box
    header_font_weight: bold # the default
    text_font_size: 24px # optional; empty is 60% of the header
    text_font_weight: regular
```

An alert box: an icon, an optional divider, a larger, bold `header` and the `lines` of text under
it (either can be left out), on the theme's card background with the theme's text colours, like the other widgets' panels
(so dark and night mode apply too). `transparency` makes the background see-through, e.g. over
the View Assist background image.

`icon_color`, `header_color` and `lines_color` take any CSS colour, used as written: a colour
name (`crimson`), hex (`'#ff0000'`, quoted in YAML), `rgb(...)`, `hsl(...)`, or a theme colour such
as `var(--primary-color)`. The icon, the colours, the header and each line can be a card variable (`{var:name}`) or a View Assist value
(`{va:path}`), whole or inside text (`'In the {va:alert.room}'`). Unlike other widgets, this one
fills `{va:...}` in its own options, and updates as the device's values change. `lines` can also be
one variable holding a list (`lines: '{var:alert_lines}'`, YAML only). An icon with no value uses
the default icon, and a missing value inside text is left empty.

Layouts:

- `full` (default): a row. The icon fills the left 30% of the box, with the same space to the
  box's edge as round the text, then the divider, then the lines stacked vertically. Without a
  given height it is 16:9.
- `panel`: stacked for a narrow column. The icon across the top 30%, a horizontal divider, then
  the lines, centred. Without a given height it is 3:4.

Unless sizes are set, the header is sized so that every line fits the box, and the other lines
are 60% of it. Lines too long for the width end with "…". It can be themed with
`--va-alert-background-color`, `--va-alert-text-color`, `--va-alert-secondary-text-color`,
`--va-alert-icon-color`, `--va-alert-divider-color`, `--va-alert-divider-width`,
`--va-alert-padding` and `--va-alert-aspect-ratio`.

#### HTML widget

```yaml
widgets:
  - type: html
    layout: full # full | panel
    html: |
      <style>
        h2 { margin: 0; color: var(--primary-color); }
        .room { color: var(--secondary-text-color); }
      </style>
      <h2>Good morning</h2>
      <p>Mode: {va:mode}</p>
      <p class="room">{var:room}</p>
    align: left # left | center | right
    show_background: false # full only; the panel always has one
    transparency: 0 # 0-100, how see-through the background is
    title: Notes # panel only; empty for no title
```

Shows your own HTML. A widget added in the visual editor starts with an example in `html`
(`<div><span><ha-icon icon="mdi:star"/></span> Make something marvelous here!</div>`), ready to
replace. `{va:path}` (a View Assist value) and `{var:name}` (a card variable) can go
anywhere in it, in text or attributes. Their values are inserted as text, so a value containing
`<b>` shows the characters instead of bold text, and a value can't add markup. A missing value is
left empty. The content updates as the values change, and is only redrawn when the result
changes.

The HTML is cleaned before it is shown. Scripts, iframes, `object` / `embed`, `on...` event
handler attributes and `javascript:` links are removed. Everything else works, including Home
Assistant elements such as `<ha-icon icon="mdi:fire"></ha-icon>`, images from `/local/`, and a
`<style>` block. The content sits in its own isolated area, so its styles affect only the content
and not the rest of the card. Theme variables (`var(--primary-color)` etc.) work in it.

Layouts:

- `full` (default): the content over the whole box, with no background unless `show_background`
  is on. Without a given height it is 16:9.
- `panel`: a column for a narrow box, on the theme's card background, with an optional `title`
  above the content. Without a given height it is 3:4.

Content longer than the box scrolls inside it the way a phone does, for touchscreens: no
scrollbars, swipe (or drag) to scroll, with momentum after letting go. While there is more to
see below (or above), a small arrow shows at the right of that edge, nudging a few times
when it appears, and the edge fades out. The arrows only show that there is more: they can't be
tapped, so a swipe over them still scrolls. A swipe never
presses a link or button under it. Themable with `--va-scroll-hint-size`,
`--va-scroll-hint-color` and `--va-scroll-fade-size` (by default
48px or 15% of the box, whichever is smaller). Text sizes follow the box unless the HTML sets
its own (in its `<style>` or inline). It can be themed with `--va-html-font-size`, `--va-html-title-font-size`,
`--va-html-padding` and `--va-html-aspect-ratio`.

#### Card Grid widget

Several Home Assistant (or custom) cards, arranged automatically by how many there are, as
symmetrically as possible: close to square, wider than tall (taller than wide in a portrait area),
preferring full rows (3 cards: one row of 3; 8: two rows of 4), with rows that differ by at most
one card and shorter rows centred between the cards above (7 cards: 2, 3, 2). It never puts more
cards side by side than fit at about 180px each (at most 6), and so a button doesn't grow to fill
the width, cards are at most 40% of it in a 2 column layout and 50% with a single column (where
3 cards would fit; in a narrower area they share the width). With `max_size: true` (**Max size**)
there is no such limit: the cards fill the width, keeping their own height or aspect ratio, in the
same arrangement. If cards whose height follows
their width (such as button cards) would run off the bottom of the widget's area, the cards are
made narrower until every row fits; cards of a fixed height (such as tiles) scroll instead. Each card is as tall as it draws itself; a grid with more cards
than fit scrolls inside its area.

```yaml
widgets:
  - type: card_grid
    align: center # left | center | right: where a shorter row sits (default center)
    card_vertical_align: middle # top | middle | bottom: the cards in the widget's box, when it fills the box (default middle)
    transparency: 100 # 0-100: the widget's background; 100 (default) is none
    card_transparency: 0 # 0-100: each card's own background (default 0, solid)
    max_size: false # true: cards fill the width, keeping their aspect ratio (no 40% / 50% limit)
    cards:
      - type: tile
        entity: light.kitchen
      - type: tile
        entity: light.lounge
```

In the editor the horizontal alignment is under **Layout and Positioning** (with the grid
layout's own vertical alignment: with **Stretch**, the widget fills its box and **Card vertical
alignment** puts the cards at its top, middle or bottom), the card
vertical alignment, **Max size** and both transparencies under **Style**, and the cards in a **Cards** panel: **Add card** opens Home
Assistant's card picker, and selecting a card opens its editor there (visual or code, with
**Change card type**). Cards can be moved and removed (after a confirmation). `{va:...}` values
work in its cards' options as for a single card.

`cards` can also be a View Assist value, `cards: "{va:<path>}"`, naming a list of card configs (or
one card) in the device's status, so each device shows its own cards. Entries that aren't cards
are left out. On a device nothing is drawn until View Assist has sent the device's status. The
editor then shows where the cards come from instead of the list, with **Use a list of cards** to
replace the value with cards added in the editor. Without cards, the widget says "No cards to show".

Weather and timers used to be layouts. A card still configured with `layout: weather` or
`layout: timers` shows as that widget in a 1×1 grid, and the editor saves it in the new form on
the next change.

## Development

```bash
npm install
npm start          # watch build served at http://<host>:5000/view_assist_card.js
npm test
npm run build      # minified bundle -> dist/view_assist_card.js
VA_JS_MODULES=/config/custom_components/view_assist/js_modules npm run deploy
```

For live development, add `http://<dev-host>:5000/view_assist_card.js` as a JavaScript module
resource in Home Assistant (Settings → Dashboards → Resources) and hard-refresh after each rebuild.

See [CLAUDE.md](CLAUDE.md) for development guidelines.

## Third-party font

The notepaper style embeds the [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand) font
(Latin subset, from `@fontsource/patrick-hand` 5.3.0), Copyright (c) 2010-2012 Patrick
Wagesreiter, under the SIL Open Font License 1.1 (`src/fonts/OFL-patrick-hand.txt`).
