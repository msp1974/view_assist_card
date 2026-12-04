import type { HomeAssistant } from '../types/ha';

/** One item of `todo/item/subscribe` (mirrors the HA frontend's src/data/todo.ts). */
export interface TodoItem {
  uid: string;
  summary: string;
  status: TodoItemStatus;
  due?: string | null;
  description?: string | null;
}

export type TodoItemStatus = 'needs_action' | 'completed';

/** TodoListEntityFeature.UPDATE_TODO_ITEM: items can be marked done / not done. */
export const TODO_UPDATE_ITEM = 4;

export const canUpdateItems = (supportedFeatures: unknown): boolean =>
  (Number(supportedFeatures ?? 0) & TODO_UPDATE_ITEM) !== 0;

/**
 * Last items received per to-do entity, for the life of the page. A card created or re-attached
 * (e.g. switching view) renders its list straight away instead of waiting a round trip for the
 * subscription's first message.
 */
const itemsCache = new Map<string, TodoItem[]>();

export const cachedTodoItems = (entityId: string): TodoItem[] | undefined =>
  itemsCache.get(entityId);

/** For tests. */
export function clearTodoCache(): void {
  itemsCache.clear();
}

/** Subscribe to a to-do list's items (pushed again on every change). Returns the unsubscribe. */
export function subscribeTodoItems(
  hass: HomeAssistant,
  entityId: string,
  callback: (items: TodoItem[]) => void,
): Promise<() => void> {
  return hass.connection.subscribeMessage<{ items: TodoItem[] | null }>(
    (message) => {
      const items = message.items ?? [];
      itemsCache.set(entityId, items);
      callback(items);
    },
    { type: 'todo/item/subscribe', entity_id: entityId },
  );
}

/** How a list is laid out on the space available. */
export interface TodoPages {
  /** 1, then as many as the items need, up to the columns available. */
  columns: number;
  /** Rows per column. */
  rows: number;
  perPage: number;
  pages: number;
  /**
   * A column is full: the rows then share the whole height (rather than leaving what's left of
   * the last row empty at the bottom).
   */
  fill: boolean;
}

/** The most columns a list is split into. */
export const MAX_TODO_COLUMNS = 3;

/**
 * Lay out `count` items when `fit` rows fit the height: one column while they fit, then only as
 * many more columns (each filled before the next, as wrapping text would) as the items need, up to
 * `maxColumns`, then pages. A paged list gives up only the last cell of its last column, where the
 * page controls go, so every other column keeps all its rows.
 */
export function todoPages(count: number, fit: number, maxColumns: number): TodoPages {
  const rows = Math.max(1, Math.floor(fit));
  const columns = Math.max(1, Math.min(MAX_TODO_COLUMNS, Math.floor(maxColumns)));
  if (count <= rows) return { columns: 1, rows, perPage: rows, pages: 1, fill: count === rows };
  if (count <= rows * columns) {
    const needed = Math.ceil(count / rows);
    return { columns: needed, rows, perPage: rows * needed, pages: 1, fill: true };
  }
  const perPage = Math.max(1, rows * columns - 1);
  return { columns, rows, perPage, pages: Math.ceil(count / perPage), fill: true };
}
