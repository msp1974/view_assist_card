import type { Connection } from 'home-assistant-js-websocket';
import type { VAStatus } from '../viewassist/types';
import { fillVaInTemplate } from './template';

type Message = { type?: unknown; template?: unknown; variables?: unknown };

/**
 * A websocket connection for HA's template editor (`ha-selector-template`), whose test function
 * renders the template with `render_template`: rendered as the card renders a variable, with
 * `{va:...}` filled in (`fillVaInTemplate`) and the other variables' values as Jinja variables.
 * Everything else goes to the real connection unchanged (a Proxy, so its own state is untouched).
 */
export function templateTestConnection(
  connection: Connection,
  context: () => { va: VAStatus | undefined; variables: Record<string, unknown> },
): Connection {
  const subscribeMessage: Connection['subscribeMessage'] = (callback, message, options) => {
    const msg = message as Message;
    if (msg.type !== 'render_template' || typeof msg.template !== 'string') {
      return connection.subscribeMessage(callback, message, options);
    }
    const { va, variables } = context();
    const filled = fillVaInTemplate(msg.template, va);
    return connection.subscribeMessage(
      callback,
      {
        ...message,
        template: filled.template,
        variables: {
          ...variables,
          ...filled.variables,
          ...(msg.variables && typeof msg.variables === 'object' ? msg.variables : {}),
        },
      },
      options,
    );
  };
  return new Proxy(connection, {
    get(target, prop) {
      if (prop === 'subscribeMessage') return subscribeMessage;
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}
