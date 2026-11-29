import { readFileSync } from 'node:fs';

export const template = readFileSync(new URL('../hesabkesh/index.html', import.meta.url), 'utf8');
// Logic tests read the actual generated browser asset in the same place it
// runs in the document; server-rendering tests continue to use the raw template.
export function readPageSource() {
  return template.replace(/<script defer src="\.\/browser\.js(?:\?[^"<>]*)?"><\/script>/,
    () => '<script>\n' + readFileSync(new URL('../hesabkesh/browser.js', import.meta.url), 'utf8') + '</script>');
}
