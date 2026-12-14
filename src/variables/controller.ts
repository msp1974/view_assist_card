import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { HomeAssistant } from '../types/ha';
import { resolvePlaceholdersDetailed } from '../viewassist/placeholders';
import type { VAStatus } from '../viewassist/types';
import { isTemplate, type CardVariablesConfig } from './config';
import { fillVaInTemplate } from './template';

/** The card's variables as embedded cards see them (`{var:name}`). */
export interface CardVariables {
  values: Readonly<Record<string, unknown>>;
  /** A template has no result yet: cards using variables wait (as for View Assist values). */
  pending: boolean;
}

/**
 * The plain (non-template) variables' values: `{va:...}` filled (a whole one keeps its type, a
 * missing one is left out). Templates get them as Jinja variables.
 */
export function plainValues(
  config: CardVariablesConfig | undefined,
  va: VAStatus | undefined,
): Record<string, unknown> {
  const plain: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(config ?? {})) {
    if (isTemplate(value)) continue;
    if (typeof value === 'string') {
      const { config: resolved } = resolvePlaceholdersDetailed({ value }, { va });
      if (resolved.value !== undefined) plain[name] = resolved.value;
    } else {
      plain[name] = value;
    }
  }
  return plain;
}

/** One `render_template` subscription message (HA websocket_api/commands.py). */
type RenderTemplateMessage = { result: unknown } | { error: string; level?: string };

interface Subscription {
  /** What it renders: the template (with `{va:...}` filled) and the Jinja variables. */
  key: string;
  unsubscribe: Promise<() => void>;
}

interface Result {
  value: unknown;
  error?: string;
}

export interface VariablesControllerOptions {
  /** No console warnings for template errors (the editor shows them instead). */
  quiet?: boolean;
}

/**
 * Keeps a display configuration's variables up to date for the card. Plain values are filled
 * from the View Assist status on every update; templates are `render_template` subscriptions
 * (HA re-renders them as the states they use change), given the plain values as Jinja variables,
 * with `{va:...}` filled in as text first (a changed VA value re-subscribes). `current` only
 * becomes a new object when a value changes, so cards don't rebuild for nothing.
 */
export class VariablesController implements ReactiveController {
  public current?: CardVariables;

  /** Each template's error, if its last render failed (for the editor's preview). */
  public errors: Readonly<Record<string, string>> = {};

  /** Templates without a first result yet. */
  public pendingNames: ReadonlySet<string> = new Set();

  private _subscriptions = new Map<string, Subscription>();

  /** Last result per template, kept while re-subscribing and across re-attaching (first paint). */
  private _results = new Map<string, Result>();

  private _plain: Record<string, unknown> = {};

  private _templates: string[] = [];

  private _connected = false;

  constructor(
    private readonly _host: ReactiveControllerHost,
    private readonly _options: VariablesControllerOptions = {},
  ) {
    _host.addController(this);
  }

  public hostConnected(): void {
    this._connected = true;
    // Subscriptions were dropped on disconnect: the next update makes them again.
    if (this._templates.length) this._host.requestUpdate();
  }

  public hostDisconnected(): void {
    this._connected = false;
    for (const name of [...this._subscriptions.keys()]) this._unsubscribe(name);
  }

  /** Called from the host's `willUpdate` with the configuration being drawn. */
  public update(
    config: CardVariablesConfig | undefined,
    hass: HomeAssistant | undefined,
    va: VAStatus | undefined,
  ): void {
    const plain = plainValues(config, va);
    const templates: [string, ReturnType<typeof fillVaInTemplate>][] = [];
    for (const [name, value] of Object.entries(config ?? {})) {
      if (isTemplate(value)) templates.push([name, fillVaInTemplate(value, va)]);
    }
    this._plain = plain;
    this._templates = templates.map(([name]) => name);

    for (const name of [...this._subscriptions.keys()]) {
      if (!this._templates.includes(name)) this._unsubscribe(name);
    }
    for (const name of [...this._results.keys()]) {
      if (!this._templates.includes(name)) this._results.delete(name);
    }
    if (hass?.connection && this._connected) {
      for (const [name, filled] of templates) {
        // The plain values are Jinja variables too, with the template's own View Assist values.
        const variables = { ...plain, ...filled.variables };
        const key = JSON.stringify([filled.template, variables]);
        if (this._subscriptions.get(name)?.key === key) continue;
        this._unsubscribe(name);
        this._subscribe(hass, name, filled.template, variables, key);
      }
    }
    this._recompute();
  }

  private _subscribe(
    hass: HomeAssistant,
    name: string,
    template: string,
    variables: Record<string, unknown>,
    key: string,
  ): void {
    const settle = (value: unknown, error?: string) => {
      if (this._subscriptions.get(name)?.key !== key) return;
      if (error && !this._options.quiet)
        console.warn(`view-assist-card: variable ${name}: ${error}`);
      const errorChanged = this._results.get(name)?.error !== error;
      this._results.set(name, { value, error });
      if (this._recompute() || errorChanged) this._host.requestUpdate();
    };
    const unsubscribe = hass.connection.subscribeMessage<RenderTemplateMessage>(
      (message) => {
        if ('error' in message) {
          // Warnings (e.g. an undefined name) come with a result too; errors don't.
          if (message.level === 'WARNING') return;
          settle(undefined, message.error);
          return;
        }
        settle(message.result);
      },
      { type: 'render_template', template, variables, report_errors: true },
    );
    unsubscribe.catch((err: unknown) => {
      settle(undefined, String((err as Error)?.message ?? err));
    });
    this._subscriptions.set(name, { key, unsubscribe });
  }

  private _unsubscribe(name: string): void {
    const subscription = this._subscriptions.get(name);
    if (!subscription) return;
    this._subscriptions.delete(name);
    subscription.unsubscribe.then((unsubscribe) => unsubscribe()).catch(() => undefined);
  }

  /** Builds `current`; true when it changed. */
  private _recompute(): boolean {
    const errors: Record<string, string> = {};
    for (const name of this._templates) {
      const error = this._results.get(name)?.error;
      if (error) errors[name] = error;
    }
    this.errors = errors;
    this.pendingNames = new Set(this._templates.filter((name) => !this._results.has(name)));
    if (!this._templates.length && !Object.keys(this._plain).length) {
      const changed = this.current !== undefined;
      this.current = undefined;
      return changed;
    }
    const values: Record<string, unknown> = { ...this._plain };
    let pending = false;
    for (const name of this._templates) {
      const result = this._results.get(name);
      if (!result) pending = true;
      else if (result.value !== undefined && result.value !== null) values[name] = result.value;
    }
    const next: CardVariables = { values, pending };
    if (this.current && JSON.stringify(this.current) === JSON.stringify(next)) return false;
    this.current = next;
    return true;
  }
}
