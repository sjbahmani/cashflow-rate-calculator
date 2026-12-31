import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import pages from '../hesabkesh/pages.js';
import calc from '../hesabkesh/calc.js';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const template = read('hesabkesh/index.html');
const about = read('hesabkesh/about.html');
const context = vm.createContext({ fs: { readFileSync: path => path.endsWith('/about.html') ? about : template }, calc, pages });
vm.runInContext(read('hesabkesh/og.js').replace(/^import .*;$/gm, '').replace('export default { page };', ''), context);
const sitemap = read('hesabkesh/sitemap.xml');
const nginx = read('hesabkesh.nginx.conf');
const normalized = nginx.match(/location ~ \^\/\(([^)]+)\)/)[1].split('|');
const titles = new Set(), descriptions = new Set(), headings = new Set();
const directory = template.match(/<nav class="calculator-directory"[^>]*>([\s\S]*?)<\/nav>/)[1];
function render(path, args = {}) {
  let html;
  context.page({ uri: path, args, headersOut: {}, variables: { document_root: '.', request_uri: path },
    return(status, body) { assert.equal(status, 200); html = body; }, error: assert.fail });
  return html;
}
const home = render('/');
assert.ok(home.includes('"@type": "FAQPage"') && home.includes('class="footer-disclosure"'));
for (const [path, landing] of Object.entries(pages)) {
  const html = render(path);
  // A non-JS visitor and the hydrated app should start on the same form.
  const preset = new URLSearchParams(landing.preset);
  const panel = preset.get('tab') || 'installment';
  const kind = preset.get('inst') || 'purchase';
  const choice = panel === 'tools' ? 'calculator-tools' : 'inst-kind-' + (panel === 'loan' ? 'loan' : kind);
  const active = [...html.matchAll(/id="panel-([a-z]+)" class="panel[^"]* active"/g)].map(m => m[1]);
  assert.deepEqual(active, [panel], path);
  assert.ok(html.includes('id="' + choice + '" aria-pressed="true"'), path);
  assert.doesNotMatch(html, /FAQPage|class="footer-disclosure"/);
  assert.ok(html.indexOf('id="calculator-guide"') < html.indexOf('class="calculator-directory"'));
  if (landing.examples) {
    assert.ok(html.includes('id="landing-examples" data-kind="' + kind + '">' + landing.examples));
  }
  if (panel === 'tools') {
    const tool = preset.get('tool');
    assert.ok(html.includes('id="tool-tab-' + tool + '" role="tab" aria-selected="true"'));
    assert.ok(html.includes('aria-labelledby="tool-tab-' + tool + '">'));
    assert.equal((html.match(/role="tabpanel" [^>]+ hidden>/g)||[]).length,1);
  }
  if (kind === 'loan') {
    assert.match(html, /id="inst-cash-text"[^>]*>مبلغ وام<\/span>/);
    assert.match(html, /<button hidden [^>]*id="inst-entry-monthly"/);
    assert.doesNotMatch(html, /id="inst-entry-rate"[^>]* hidden/);
    assert.match(html, /id="inst-presets-purchase" style="display:none"/);
    assert.doesNotMatch(html, /id="inst-presets-loan"[^>]*display:none/);
  }
  if (path === '/bank-loan') {
    assert.match(html, /<title>محاسبه سود وام/);
    assert.match(html, /<h1 id="hero-heading">محاسبه سود وام/);
    assert.match(home, /<a href="\/bank-loan">محاسبه سود وام<\/a>/);
    assert.ok(html.includes('id="loan-type-balance" aria-pressed="true"'));
    assert.ok(html.includes('id="loan-type" value="on-balance"'));
    assert.ok(html.includes('id="loan-schedule-body"'));
    assert.ok(render(path, { tab:'loan', amount:'100', type:'on-principal' }).includes('id="loan-type" value="on-principal"'));
  }
  if (preset.has('grace')) {
    assert.ok(html.includes('class="grace-panel open"'));
    assert.match(html, /id="loan-grace"[^>]*value="۳"/);
    assert.ok(html.includes('id="loan-type" value="on-balance"'));
    assert.doesNotMatch(render(path, { tab:'loan', amount:'200' }), /class="grace-panel open"/);
  }
  assert.equal(render(path, { utm_source:'example' }), html);
  assert.ok(html.includes('<meta name="robots" content="index, follow">'));
  assert.equal(html.match(/<title>([^<]+)<\/title>/)[1], landing.title);
  assert.equal(html.match(/<h1 id="hero-heading">([^<]+)<\/h1>/)[1], landing.question);
  assert.equal(html.match(/<p class="hero-subtitle">([^<]+)<\/p>/)[1], landing.answer);
  assert.equal(html.match(/<p class="hero-description">([^<]+)<\/p>/)[1], landing.intro);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  const guide = html.match(/<section id="calculator-guide"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.equal(guide.trim(), landing.body.trim());
  assert.ok(html.includes('data-rendered="server"'));
  assert.ok(html.includes('data-preset="' + landing.preset.replaceAll('&', '&amp;') + '"'));
  assert.ok(html.includes('<link rel="canonical" href="https://hesabkesh.ir' + path + '">'));
  const schemas = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.ok(!schemas.some(s => s['@type'] === 'WebSite'), 'site-name schema belongs on the homepage');
  const app = schemas.find(s => s['@type'] === 'WebApplication');
  assert.equal(app.url, 'https://hesabkesh.ir' + path);
  assert.equal(app.name, landing.question + ' | حساب کش');
  assert.equal(app.description, landing.description);
  assert.ok(sitemap.includes('<loc>https://hesabkesh.ir' + path + '</loc>'));
  assert.ok(directory.includes('href="' + path + '"'), 'each landing is discoverable in the visible directory');
  assert.ok(normalized.includes(path.slice(1)), 'trailing slash redirects cover every landing');
  titles.add(landing.title); descriptions.add(landing.description); headings.add(landing.question);
}
assert.equal(titles.size, Object.keys(pages).length);
assert.equal(descriptions.size, titles.size);
assert.equal(headings.size, titles.size);
const articleIds = [...template.matchAll(/<article class="card article-card" id="([^"]+)"/g)].map(m => m[1]);
for (const id of articleIds) {
  assert.ok(sitemap.includes('<loc>https://hesabkesh.ir/articles/' + id.slice(8) + '</loc>'));
}
assert.equal([...sitemap.matchAll(/<loc>/g)].length, titles.size + 3 + articleIds.length);
let aboutResponse;
context.page({ uri: '/about', args: {}, headersOut: {}, variables: { document_root: '.' },
  return(status, body) { assert.equal(status, 200); aboutResponse = body; } });
assert.equal(aboutResponse, about);
assert.ok(about.includes('<link rel="canonical" href="https://hesabkesh.ir/about">'));
assert.ok(sitemap.includes('<loc>https://hesabkesh.ir/about</loc>'));
assert.ok(template.includes('href="/about"'));
// Repository-authored strings are still escaped when injected into HTML or JSON-LD.
const escaped = context.applyLanding(template, '/example', { ...pages['/bank-loan'], question: 'A < B & "C"', intro: '<script>bad</script>' });
assert.ok(escaped.includes('<h1 id="hero-heading">A &lt; B &amp; &quot;C&quot;</h1>'));
assert.ok(!escaped.includes('<script>bad</script>'));
console.log(`Passed: ${titles.size} distinct server-rendered SEO pages, hero copy, schema, canonical URLs, sitemap, internal links, redirects, and escaping.`);
