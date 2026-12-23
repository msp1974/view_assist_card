import {
  mdiNumeric1BoxOutline,
  mdiNumeric2BoxOutline,
  mdiNumeric3BoxOutline,
  mdiNumeric4BoxOutline,
  mdiNumeric5BoxOutline,
  mdiNumeric6BoxOutline,
} from '@mdi/js';
import type {
  HaFormExpandableSchema,
  HaFormSchema,
  HaFormSelectorSchema,
  HomeAssistant,
  IconChoiceOption,
} from '../types/ha';

/**
 * A titled group of fields in an item's options (widgets): the editor shows each section as its
 * own panel, titled from `<scope>.sections.<name>.title` (and `.help`). It is HA's `expandable`
 * schema with `flatten`, so the data stays flat and, should it ever reach ha-form directly, it
 * still works there as a collapsible block.
 */
export function formSection(name: string, schema: readonly HaFormSchema[]): HaFormExpandableSchema {
  return { type: 'expandable', name, flatten: true, schema };
}

export interface FormGroup {
  /** The section name; undefined for fields outside any section. */
  name?: string;
  schema: HaFormSchema[];
}

/** Whether a schema shows anything (a grid whose fields are all conditional may be empty). */
function isEmpty(schema: readonly HaFormSchema[]): boolean {
  return schema.every(
    (field) => 'schema' in field && Array.isArray(field.schema) && isEmpty(field.schema),
  );
}

/**
 * Split a schema into its sections, in order. Fields outside a section are gathered into
 * unnamed groups where they appear; groups that show nothing are dropped.
 */
export function splitFormSections(schema: readonly HaFormSchema[]): FormGroup[] {
  const groups: FormGroup[] = [];
  let loose: HaFormSchema[] = [];
  const flush = () => {
    if (loose.length) groups.push({ schema: loose });
    loose = [];
  };
  for (const field of schema) {
    if ('type' in field && field.type === 'expandable' && field.flatten && field.name) {
      flush();
      groups.push({ name: field.name, schema: [...field.schema] });
    } else {
      loose.push(field);
    }
  }
  flush();
  return groups.filter((group) => !isEmpty(group.schema));
}

/** The schema with its sections opened up, as ha-form would see the fields (flat data). */
export function flattenFormSections(schema: readonly HaFormSchema[]): HaFormSchema[] {
  return schema.flatMap((field) =>
    'type' in field && field.type === 'expandable' && field.flatten
      ? flattenFormSections(field.schema)
      : [field],
  );
}

/**
 * A field shown as icon tiles in the widget editor (`va-card-icon-radio`), e.g. a date format or
 * an on/off choice with an icon for each. It is still a plain select for ha-form, with the values
 * as strings; the editor writes back each option's own `value` (so booleans stay booleans).
 */
export function iconChoice(
  name: string,
  options: readonly IconChoiceOption[],
): HaFormSelectorSchema {
  return {
    name,
    selector: {
      select: {
        mode: 'list',
        options: options.map((option) => ({ value: String(option.value), label: option.label })),
      },
    },
    icon_choice: options,
  };
}

/** The field's icon tiles, if it is an `iconChoice()`. */
export function iconChoiceOf(field: HaFormSchema): readonly IconChoiceOption[] | undefined {
  return 'selector' in field ? field.icon_choice : undefined;
}

/** The first HA release with the `choose` selector (`ha-selector-choose`). */
const CHOOSE_SELECTOR_SINCE = [2026, 1] as const;

/** Whether this HA has the `choose` selector (its version is `YYYY.M.patch`, maybe `.devN`). */
export function hasChooseSelector(hass: HomeAssistant | undefined): boolean {
  const [year, month] = String(hass?.config?.version ?? '')
    .split('.')
    .map((part) => parseInt(part, 10));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return false;
  return (
    year! > CHOOSE_SELECTOR_SINCE[0] ||
    (year === CHOOSE_SELECTOR_SINCE[0] && month! >= CHOOSE_SELECTOR_SINCE[1])
  );
}

/**
 * One option edited one of several ways, with HA's `choose` selector (label, toggle buttons for
 * the ways, the chosen way's selector below; e.g. an icon picker or a placeholder text box). The
 * option stays a plain value: the widget editor gives the element `{ active_choice, [choice]:
 * value }` and saves only the chosen way's value. `active` is the choice matching the saved
 * value, so reopening shows the right one. Button labels come from
 * `widgets.<type>.<translationKey>.choices.<choice>`. Check `hasChooseSelector()` first.
 */
export function chooseField(
  name: string,
  choices: Readonly<Record<string, Record<string, unknown>>>,
  { active, translationKey }: { active: string; translationKey: string },
): HaFormSelectorSchema {
  return {
    name,
    selector: {
      choose: {
        choices: Object.fromEntries(
          Object.entries(choices).map(([choice, selector]) => [choice, { selector }]),
        ),
        translation_key: translationKey,
      },
    },
    choose_active: active,
  };
}

/** The choice matching the saved value, if the field is a `chooseField()`. */
export function chooseActiveOf(field: HaFormSchema): string | undefined {
  return 'selector' in field ? field.choose_active : undefined;
}

const NUMBER_ICONS = [
  mdiNumeric1BoxOutline,
  mdiNumeric2BoxOutline,
  mdiNumeric3BoxOutline,
  mdiNumeric4BoxOutline,
  mdiNumeric5BoxOutline,
  mdiNumeric6BoxOutline,
];

/**
 * An `iconChoice()` whose tiles are numbered 1, 2, 3... in order, for choices without a natural
 * icon (e.g. a widget's modes).
 */
export function numberedChoice(
  name: string,
  options: readonly { value: string; label: string }[],
): HaFormSelectorSchema {
  return iconChoice(
    name,
    options.map((option, index) => ({
      ...option,
      icon: NUMBER_ICONS[Math.min(index, NUMBER_ICONS.length - 1)],
    })),
  );
}
