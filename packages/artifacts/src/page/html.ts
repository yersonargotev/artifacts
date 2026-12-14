const escape = (value: string) => value.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!);
export const escapeText = (value: string) => value.replace(/[&<>]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!);
export const tag = (name: string, attributes: Iterable<readonly [string, string]>, inner?: string) => `<${name}${[...attributes].map(([key, value]) => ` ${key}="${escape(value)}"`).join('')}>${inner === undefined ? '' : `${inner}</${name}>`}`;
