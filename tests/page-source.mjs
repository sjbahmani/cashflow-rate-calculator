import { readFileSync } from 'node:fs';

export const template = readFileSync(new URL('../hesabkesh/index.html', import.meta.url), 'utf8');
// Logic tests execute the actual external classic script in the same place it
// runs in the document; server-rendering tests continue to use the raw template.
export function readPageSource() {
  return template.replace(/<script src="\.\/app\.js(?:\?[^"<>]*)?"><\/script>/,
    () => '<script>\n' + readFileSync(new URL('../hesabkesh/app.js', import.meta.url), 'utf8') + '</script>');
}
