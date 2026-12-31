import { readPageSource, template } from './page-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import calc from '../hesabkesh/calc.js';
import pages from '../hesabkesh/pages.js';

const html = readPageSource();
const source = fs.readFileSync('hesabkesh/og.js', 'utf8')
  .replace(/^import .*;$/gm, '').replace('export default { page };', '');
const context = vm.createContext({ fs: { readFileSync: () => template }, calc, pages });
vm.runInContext(source, context);
const articleBodies = new Set();
const ids = [...template.matchAll(/<article class="card article-card" id="([^"]+)"/g)].map(m => m[1]);
assert.ok(ids.includes('article-investment-return'));
for (const id of ids) {
  let response;
  context.page({
    uri: '/articles/' + id.slice(8), args: {},
    variables: { document_root: '.', request_uri: '/' }, headersOut: {},
    return(status, body) { assert.equal(status, 200); response = body; },
    error(message) { throw new Error(message); },
  });
  const title = html.match(new RegExp('<h2 id="' + id + '-title"[^>]*><a[^>]*>([^<]+)'))[1];
  assert.ok(response.includes('<meta name="twitter:title" content="' + title + '">'));
  assert.ok(response.includes('<meta property="og:type" content="article">'));
  assert.ok(response.includes('href="https://hesabkesh.ir/articles/' + id.slice(8) + '"'));
  assert.equal([...response.matchAll(/<article\b/g)].length, 1, 'serve only the selected article');
  assert.equal([...response.matchAll(/<h1\b/g)].length, 1);
  assert.ok(response.includes('<h1 id="' + id + '-title">' + title + '</h1>'));
  assert.ok(response.includes('<details class="article-details" open>'), 'full article is open before scripts run');
  assert.match(response, /<div class="article-full\b/);
  assert.ok(response.includes('<a class="wordmark" href="/">'), 'wordmark links to site root');
  if (id === 'article-investment-return') {
    assert.ok(response.includes('href="/articles/rate-guide"'), 'article links survive handler removal');
    assert.ok(response.includes('overview-of-the-global-investment-performance-standards'), 'retain article sources');
  }
  assert.ok(!response.includes('id="panel-installment"'), 'article pages do not duplicate calculator content');
  assert.ok(!response.includes('onclick='), 'article navigation works without calculator handlers');
  assert.ok(!response.includes('src="./experience.js"'));
  assert.ok(!response.includes('src="./more-tools.js'));
  const schemas = [...response.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.equal(schemas.length, 1);
  assert.equal(schemas[0]['@type'], 'Article');
  assert.equal(schemas[0].headline, title);
  assert.equal(schemas[0].mainEntityOfPage, 'https://hesabkesh.ir/articles/' + id.slice(8));
  assert.equal(schemas[0].author.name, 'حساب کش');
  assert.equal(schemas[0].author.url, 'https://hesabkesh.ir/about#about-team');
  assert.match(schemas[0].dateModified, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(response.includes('<time datetime="' + schemas[0].dateModified + '">'));
  assert.ok(response.includes('دربارهٔ تهیه‌کننده'));
  assert.ok(schemas[0].description.length < 170, 'use a dedicated, concise article summary');
  assert.ok(!/<script[^>]+src=/.test(response), 'article pages do not load calculator scripts');
  assert.ok(response.includes('<a href="/">محاسبه‌گر</a>'));
  assert.ok(response.includes('href="/articles"'));
  assert.ok(!response.includes('noindex'));
  articleBodies.add(response.split('<body')[1]);
}
assert.equal(articleBodies.size, ids.length, 'each article serves a distinct body');
console.log('Passed: distinct article documents without calculator scripts, expanded content, single main heading, article schema, and working navigation.');
assert.equal(context.articlePreview(html, 'article-missing'), null);
assert.equal(context.articlePreview(html, '.*'), null);

assert.equal([...template.matchAll(/<div class="article-full\b/g)].length, ids.length);
assert.ok(!template.includes('data-article-preview'), 'static pages work offline');
for (const uri of ['/', ...Object.keys(pages)]) {
  let page;
  context.page({ uri, args: {}, variables: { document_root: '.', request_uri: uri }, headersOut: {},
    return(status, body) { assert.equal(status, 200); page = body; }, error: assert.fail });
  assert.ok(!page.includes('class="article-full'), 'omit hidden article bodies on ' + uri);
  assert.equal([...page.matchAll(/<p data-article-preview>/g)].length, ids.length);
  for (const id of ids) {
    const card = context.articlePreview(page, id).content;
    const original = context.articlePreview(template, id).content;
    assert.ok(card.startsWith(original.split('<div class="article-full')[0]), 'retain heading, intro and summary');
    assert.ok(card.includes('href="/articles/' + id.slice(8) + '" target="_blank" rel="noopener noreferrer"'));
    assert.ok(card.includes('</details>'), 'retain disclosure on ' + uri);
  }
}
console.log('Passed: full static articles and compact server-rendered calculators with independent fallback links.');

// Exercise the shipped toggle handler. An unavailable or mismatched document
// must leave the ordinary link usable and allow a retry on the next opening.
{
  const id = 'article-investment-return', href = 'https://hesabkesh.ir/articles/investment-return';
  const status = {}, link = { href }, listeners = {}, calls = [];
  const disclosure = {
    open: false,
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type, fn) { assert.equal(listeners[type], fn); delete listeners[type]; }
  };
  let inserted, follow;
  const preview = {
    closest(tag) { return tag === 'details' ? disclosure : { id }; },
    querySelector(selector) { return selector === 'a' ? link : status; },
    replaceWith(node) { inserted = node; }
  };
  const nested = { addEventListener(type, fn) { assert.equal(type, 'click'); follow = fn; } };
  const full = { querySelectorAll: () => [nested] };
  const fixture = {
    document: { querySelectorAll: () => [preview] },
    fetch: async (url, opts) => {
      calls.push([url, opts.mode, opts.referrerPolicy, opts.redirect]);
      return { ok: calls.length > 1, text: async () => calls.length === 2 ? 'wrong' : id };
    },
    DOMParser: class {
      parseFromString(text, type) {
        assert.equal(type, 'text/html');
        return { getElementById: key => key === text ? { querySelector: sel => sel === '.article-full' && full } : null };
      }
    },
    openArticlePermalink(event, target) { assert.equal(target, nested); }
  };
  const initializer = html.match(/function initArticlePreviews\(\) \{[\s\S]*?\n\}/)[0];
  vm.runInNewContext(initializer + '\ninitArticlePreviews();', fixture);
  await listeners.toggle();
  assert.equal(calls.length, 0, 'no article downloads until disclosure opens');
  for (const reason of ['HTTP error', 'wrong article']) {
    disclosure.open = true;
    await listeners.toggle();
    assert.ok(status.textContent.includes('بارگذاری نشد'), reason);
    assert.equal(inserted, undefined, 'keep fallback link on failure');
    disclosure.open = false;
    await listeners.toggle();
  }
  disclosure.open = true;
  await Promise.all([listeners.toggle(), listeners.toggle()]);
  assert.deepEqual(calls, Array(3).fill([href, 'same-origin', 'no-referrer', 'error']));
  assert.equal(inserted, full);
  assert.equal(listeners.toggle, undefined, 'do not download a loaded article again');
  follow({});
}
console.log('Passed: on-demand article loads, safe retries, duplicate request suppression and in-page navigation.');

const navigation = html.slice(html.indexOf('function articleFromHash()'), html.indexOf("window.addEventListener('hashchange'"));
let opened = false, focused = false;
const details = { open: false };
const article = {
  matches: () => true,
  querySelector: selector => selector === 'details' ? details : { focus() { focused = true; } },
  scrollIntoView() { opened = true; },
};
const browser = vm.createContext({
  URLSearchParams, location: { hash: '', search: '?tab=articles&article=article-installment-impact' },
  document: { getElementById: id => id === 'article-installment-impact' ? article : null },
  switchTab() {},
});
vm.runInContext(navigation, browser);
browser.restoreArticleFromHash();
assert.ok(details.open && focused && opened);
browser.location.search = '';
browser.location.hash = '#article-installment-impact';
assert.equal(browser.articleFromHash(), article);

for (const [, attrs, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (attrs.includes('application/ld+json') || !code.trim()) continue;
  const check = spawnSync('node', ['--input-type=' + (attrs.includes('type="module"') ? 'module' : 'commonjs'), '--check'], { input: code, encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
}
console.log('Passed: article previews, calculator-preview precedence, invalid IDs, query-only navigation, legacy fragments, and inline syntax.');

// Exercise the real restoration and tab-switch code together: initialization
// calls setInstallmentKind(), which switches to the installment calculator.
const restoreSource = html.match(/function restoreFromUrl\(\) \{[\s\S]*?\n\}/)[0];
const switchSource = html.match(/function switchTab\(name\) \{[\s\S]*?\n\}/)[0];
const kindSource = html.match(/function setInstallmentKind\(kind\) \{[\s\S]*?\n\}/)[0];
for (const suffix of ['#article-installment-impact', '']) {
  const url = new URL('https://hesabkesh.ir/?article=article-installment-impact&tab=articles' + suffix);
  const classes = { toggle() {}, remove() {}, add() {}, contains() { return false; } };
  const fields = {};
  let focused = false, scrolled = false;
  const details = { open: false };
  const article = {
    id: 'article-installment-impact', matches: () => true,
    querySelector: selector => selector === 'details' ? details : { focus() { focused = true; } },
    scrollIntoView() { scrolled = true; },
  };
  const state = {
    profitIsPercent: () => false, URLSearchParams, location: url, restoringState: false, instKind: 'purchase',
    window: {}, lastCalculatorTab: 'installment',
    document: {
      body: { classList: classes, dataset: {} },
      getElementById(id) {
        if (id === article.id) return article;
        return fields[id] ||= { classList: classes, dataset: {}, style: {}, value: '', setAttribute() {}, options: [] };
      },
      querySelectorAll() { return []; },
      querySelector() { return {}; },
    },
    history: { replaceState(a, b, path) { url.href = new URL(path, url).href; } },
  };
  for (const name of ['setChoice', 'trackEvent', 'refreshAccessibility',
    'setProfitUnit', 'setInstallmentEntryMode', 'setFirstPaymentTiming', 'setInstallmentDownVisibility',
    'updateEntryChoice', 'updateDownToggleText', 'updateStoreDerived', 'resetInstallmentResult', 'setFmtValue']) state[name] = () => {};
  const startup = vm.createContext(state);
  vm.runInContext(navigation + '\n' + switchSource + '\n' + kindSource + '\n' + restoreSource, startup);
  const requested = startup.articleFromHash();
  startup.restoreFromUrl();
  assert.equal(url.searchParams.get('article'), article.id, 'initialization must preserve article ID');
  assert.equal(url.hash, suffix, 'initialization must preserve fragment');
  startup.openArticle(requested);
  assert.ok(details.open && focused && scrolled, 'startup expands and focuses the article');
  startup.switchTab('installment');
  assert.equal(url.searchParams.has('article'), false, 'explicit calculator navigation clears article');
  assert.equal(url.hash, '');
}
console.log('Passed: full URL restoration preserves article targets, expands and focuses, then clears targets on calculator navigation.');
const previewPercent = context.resultFromQuery({inst:'loan',cash:'100000000',down:'5000000',mode:'store',kind:'extra',su:'percent',sv:'23',sn:'24'});
assert.equal(previewPercent.totalPaid,128000000);
assert.equal(previewPercent.financedAmount,95000000);
console.log('Passed: shared-link preview includes percentage profit and upfront fee.');

const backwardCompatible = context.resultFromQuery({cash:'100000000',down:'15000000',inst:'loan',kind:'extra',mode:'store',sn:'12',su:'percent',sv:'23000000',pv:'23'});
const olderPreviewHandler = context.resultFromQuery({cash:'100000000',down:'15000000',inst:'loan',kind:'extra',mode:'store',sn:'12',shared:'1',sv:'23000000'});
assert.equal(backwardCompatible.totalPaid,olderPreviewHandler.totalPaid);
assert.equal(backwardCompatible.ear,olderPreviewHandler.ear);
assert.equal(backwardCompatible.extra,38000000);
console.log('Passed: previously shared pv URLs remain readable by the current preview handler.');
