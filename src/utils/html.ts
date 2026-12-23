/**
 * User HTML for the HTML widget, made safe to show. Dashboards are written by admins, but the
 * same page runs on every wall tablet with the user's HA session, so nothing in the HTML may run
 * script: it is parsed in an inert `<template>` (no script runs, nothing loads) and cleaned there.
 */

/** Elements that run or embed active content, or change how the page resolves URLs. */
const BLOCKED_ELEMENTS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'noscript',
  // Its content is a separate fragment the walk below wouldn't reach.
  'template',
]);

/** Attributes holding a URL a click or load could follow. */
const URL_ATTRIBUTES = new Set([
  'href',
  'xlink:href',
  'src',
  'srcset',
  'action',
  'formaction',
  'poster',
  'background',
  'ping',
]);

/** SVG animation elements can set an `href` to a script URL. */
const ANIMATION_ELEMENTS = new Set(['animate', 'set', 'animatemotion', 'animatetransform']);

/**
 * Whether a URL is a script (`javascript:` / `vbscript:`) or a `data:` URL other than an
 * image. Browsers ignore whitespace and control characters inside the scheme, so they're dropped
 * before checking; `srcset` lists several URLs, so it is checked anywhere in the value.
 */
export function isUnsafeUrl(value: string, anywhere = false): boolean {
  // eslint-disable-next-line no-control-regex
  const url = value.replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
  const scripted = /(?:java|vb)script:/;
  if (anywhere ? scripted.test(url) : /^(?:java|vb)script:/.test(url)) return true;
  if (anywhere) return /data:(?!image\/)/.test(url);
  return url.startsWith('data:') && !url.startsWith('data:image/');
}

/** The cleaned HTML as a fragment, ready to insert (its nodes move out when inserted). */
export function sanitizeHtml(source: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = source;
  for (const element of [...template.content.querySelectorAll('*')]) {
    const name = element.localName.toLowerCase();
    if (BLOCKED_ELEMENTS.has(name)) {
      element.remove();
      continue;
    }
    if (ANIMATION_ELEMENTS.has(name)) {
      const target = (element.getAttribute('attributeName') ?? '').toLowerCase();
      if (target.endsWith('href')) {
        element.remove();
        continue;
      }
    }
    for (const { name: attribute, value } of [...element.attributes]) {
      const key = attribute.toLowerCase();
      if (
        key.startsWith('on') ||
        key === 'srcdoc' ||
        (URL_ATTRIBUTES.has(key) && isUnsafeUrl(value, key === 'srcset'))
      ) {
        element.removeAttribute(attribute);
      }
    }
  }
  return template.content;
}

/** Text made safe to put in HTML, in element content or a quoted attribute. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
