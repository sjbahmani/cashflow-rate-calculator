// Optional maintenance utility; serving the site never requires a build step.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../hesabkesh/', import.meta.url));
const digest = name => createHash('sha256').update(readFileSync(root + name)).digest('hex').slice(0, 10);
const done = new Set(), visiting = new Set();
function refreshModule(name) {
  if (done.has(name)) return;
  if (visiting.has(name)) throw new Error('Cyclic module versions: ' + name);
  visiting.add(name);
  let source = readFileSync(root + name, 'utf8');
  source = source.replace(/(from\s+['"]\.\/)([a-z0-9-]+\.js)(?:\?v=[^'"]*)?(['"])/g,
    (match, prefix, dependency, quote) => {
      refreshModule(dependency);
      return prefix + dependency + '?v=' + digest(dependency) + quote;
    });
  writeFileSync(root + name, source);
  visiting.delete(name); done.add(name);
}
for (const name of readdirSync(root).filter(name => name.endsWith('.js') && !['og.js', 'browser.js'].includes(name))) refreshModule(name);
execFileSync(process.execPath, [fileURLToPath(new URL('./build-browser.mjs', import.meta.url))], {stdio:'inherit'});
for (const name of ['index.html', 'about.html']) {
  let source = readFileSync(root + name, 'utf8');
  source = source.replace(/((?:href|src)=["']\.\/)([a-z0-9-]+\.(?:css|js))(?:\?v=[^"']*)?(["'])/g,
    (match, prefix, dependency, quote) => prefix + dependency + '?v=' + digest(dependency) + quote);
  source = source.replace(/(from\s+['"]\.\/)([a-z0-9-]+\.js)(?:\?v=[^'"]*)?(['"])/g,
    (match, prefix, dependency, quote) => prefix + dependency + '?v=' + digest(dependency) + quote);
  writeFileSync(root + name, source);
}
console.log('Refreshed content-based CSS and JavaScript URL versions.');
