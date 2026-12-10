// nginx njs handler: renders / and the landing pages from index.html, and fills link-preview tags for shared links.
import fs from 'fs';
import calc from 'calc.js';
import pages from 'pages.js';

const SITE = 'https://hesabkesh.ir';

const TONE_MARK = { good: '🟢', ok: '🟡', warn: '🟠', high: '🔴', bad: '⛔' };

function num(args, key, fallback) {
  const value = args[key];
  if (value == null || String(value).trim() === '') {
    return fallback === undefined ? NaN : fallback;
  }
  return calc.parseNumberInput(value);
}

// Mirrors restoreFromUrl() in index.html.
function resultFromQuery(args) {
  const showLoan = args.amount && (args.tab === 'loan' || !args.cash);
  if (showLoan) {
    return calc.loan({
      amount: num(args, 'amount'),
      rateAnn: num(args, 'rate'),
      n: num(args, 'term'),
      loanType: args.type === 'on-balance' ? 'on-balance' : 'on-principal',
      grace: num(args, 'grace', 0),
      graceType: args.gtype === 'interest-only' ? 'interest-only' : 'accumulate'
    });
  }
  if (args.cash) {
    return calc.installment({
      cash: num(args, 'cash'),
      down: num(args, 'down', 0),
      mode: args.mode === 'store' || args.mode === 'variable' ? args.mode : 'payment',
      payment: num(args, 'pmt'),
      n: num(args, 'n'),
      storeKind: args.kind === 'total' ? 'total' : 'extra',
      storeValue: num(args, args.pv !== undefined ? 'pv' : 'sv'),
      storeUnit: args.su === 'percent' ? 'percent' : 'amount',
      storeN: num(args, 'sn'),
      varPayments: (args['var'] || '').split(',').filter(value => value.trim() !== '')
        .map(value => calc.parseNumberInput(value.replace(/،/g, ''))),
      firstPaymentNow: args.first === 'now',
      kind: args.inst === 'loan' ? 'loan' : 'purchase'
    });
  }
  return null;
}

function escapeAttr(s) {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fill(html, re, value) {
  return html.replace(re, (m, open, close) => open + value + close);
}

function setMeta(html, attr, name, value) {
  return fill(html, new RegExp('(<meta ' + attr + '="' + name + '" content=")[^"]*(")'), escapeAttr(value));
}

function setPreview(html, title, description, url) {
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:url', url);
  html = setMeta(html, 'name', 'twitter:title', title);
  html = setMeta(html, 'name', 'twitter:description', description);
  // Telegram follows canonical and previews that page instead.
  return fill(html, /(<link rel="canonical" href=")[^"]*(")/, escapeAttr(url));
}

function applyLanding(html, path, lp) {
  html = html.replace(/<script id="website-schema" type="application\/ld\+json">[\s\S]*?<\/script>\n/, '');
  html = fill(html, /(<title>)[^<]*(<\/title>)/, escapeAttr(lp.title));
  html = setMeta(html, 'name', 'description', lp.description);
  html = setPreview(html, lp.title, lp.description, SITE + path);
  html = fill(html, /(<h1 id="hero-heading">)[\s\S]*?(<\/h1>)/, escapeAttr(lp.question));
  html = fill(html, /(<p class="hero-subtitle">)[\s\S]*?(<\/p>)/, escapeAttr(lp.answer));
  html = fill(html, /(<p class="hero-description">)[\s\S]*?(<\/p>)/, escapeAttr(lp.intro));
  html = html.replace(/(<script id="calculator-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/, (match, start, end) => {
    const schema = JSON.parse(match.slice(start.length, -end.length));
    schema.name = lp.question + ' | حساب کش';
    schema.url = SITE + path;
    schema.description = lp.description;
    return start + '\n' + JSON.stringify(schema).replace(/</g, '\\u003c') + '\n' + end;
  });
  html = fill(html, /(<section id="calculator-guide"[^>]*>)[\s\S]*?(<\/section><!-- \/calculator-guide -->)/,
    '\n' + lp.body.trim() + '\n    ');
  return html.replace('<body>', () => '<body data-preset="' + escapeAttr(lp.preset) + '">');
}

// Read titles and introductions from the same static cards visitors see.
function articlePreview(html, id) {
  if (typeof id !== 'string' || !/^article-[a-z-]+$/.test(id)) return null;
  const card = html.match(new RegExp('<article class="card article-card" id="' + id + '"[^>]*>([\\s\\S]*?)</article>'));
  if (!card) return null;
  const title = card[1].match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
  const intro = card[1].match(/<p>([\s\S]*?)<\/p>/);
  if (!title || !intro) return null;
  const plain = value => {
    let text = '', inTag = false, pendingSpace = false;
    for (let i = 0; i < value.length; i++) {
      const char = value[i];
      if (char === '<') { inTag = true; continue; }
      if (char === '>') { inTag = false; continue; }
      if (inTag) continue;
      if (/\s/.test(char)) { pendingSpace = true; continue; }
      if (pendingSpace && text) text += ' ';
      pendingSpace = false;
      text += char;
    }
    return text;
  };
  const data = name => {
    const match = card[0].match(new RegExp(' data-' + name + '="([^"]+)"'));
    return match ? match[1] : null;
  };
  return {
    id, title: plain(title[1]), description: data('description') || plain(intro[1]),
    author: data('author'), modified: data('modified'), content: card[0]
  };
}

// Article URLs must serve an article document, rather than another copy of the
// calculator that only changes its title and opens a tab after JavaScript loads.
function renderArticle(html, article) {
  const url = SITE + '/articles/' + article.id.slice(8);
  let head = html.slice(0, html.indexOf('</head>'));
  head = head.replace(/href="([^"]+)"/g, (match, target) =>
    /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target) ? match : 'href="/' + target.replace(/^\.\//, '') + '"');
  head = fill(head, /(<title>)[^<]*(<\/title>)/, escapeAttr(article.title + ' | حساب کش'));
  head = setMeta(head, 'name', 'description', article.description);
  head = setPreview(head, article.title, article.description, url);
  head = setMeta(head, 'property', 'og:type', 'article');
  head = head.replace(/<script[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, '');
  const schema = {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: article.title, description: article.description,
    url, mainEntityOfPage: url, inLanguage: 'fa-IR',
    image: SITE + '/og-image.png',
    publisher: { '@type': 'Organization', name: 'حساب کش', url: SITE + '/' }
  };
  if (article.author) schema.author = {
    '@type': 'Organization', name: article.author, url: SITE + '/about#about-team'
  };
  if (article.modified && /^\d{4}-\d{2}-\d{2}$/.test(article.modified)) schema.dateModified = article.modified;
  head += '\n<script type="application/ld+json">' + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>\n</head>';
  const header = html.match(/<header class="site-header">[\s\S]*?<\/header>/)[0]
    .replace(/<nav[\s\S]*?<\/nav>/, '<nav class="tabs" aria-label="بخش‌های حساب کش">' +
      '<a href="/">محاسبه‌گر</a><a href="/articles">همهٔ مقالات</a></nav>');
  const content = article.content
    .replace(/<h2([^>]*)>[\s\S]*?<\/h2>/, () => '<h1 id="' + article.id + '-title">' + escapeAttr(article.title) + '</h1>')
    .replace(/<details class="article-details">/g, '<details class="article-details" open>');
  const related = [];
  const cards = html.match(/<article class="card article-card" id="[^"]+"[\s\S]*?<\/article>/g) || [];
  cards.forEach(card => {
    const id = card.match(/ id="([^"]+)"/)[1];
    if (id === article.id) return;
    const other = articlePreview(html, id);
    if (other) related.push('<li><a href="/articles/' + id.slice(8) + '">' + escapeAttr(other.title) + '</a></li>');
  });
  const footer = html.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)[0];
  return head + '\n<body data-rendered="server" class="article-page">' +
    '<a class="skip-link" href="#main-content">پرش به محتوای اصلی</a><div class="container">' + header +
    '<main id="main-content" tabindex="-1"><div class="article-reader">' + content +
    '<nav class="article-related" aria-label="مطالعه بیشتر"><h2>مطالعه بیشتر</h2><ul>' + related.join('') +
    '<li><a href="/">محاسبه سود وام و خرید اقساطی</a></li></ul></nav></div></main>' +
    footer + '</div></body></html>';
}

function renderArticleIndex(html) {
  // Reuse the article shell so the directory also works without JavaScript.
  const cards = html.match(/<article class="card article-card" id="[^"]+"[\s\S]*?<\/article>/g) || [];
  const items = cards.map(card => {
    const article = articlePreview(html, card.match(/ id="([^"]+)"/)[1]);
    return '<section><h2><a href="/articles/' + article.id.slice(8) + '">' + escapeAttr(article.title) +
      '</a></h2><p>' + escapeAttr(article.description) + '</p></section>';
  });
  let output = renderArticle(html, {
    id: 'article-index', title: 'مقالات و راهنماهای حساب کش',
    description: 'راهنماهای محاسبه سود وام، نرخ مؤثر سالانه و هزینه خرید اقساطی.',
    content: '<article class="article-card"><h2>مقالات و راهنماهای حساب کش</h2>' + items.join('') + '</article>'
  });
  output = output.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(/<nav class="article-related"[\s\S]*?<\/nav>/, '')
    .replace(/https:\/\/hesabkesh\.ir\/articles\/index/g, SITE + '/articles');
  return setMeta(output, 'property', 'og:type', 'website');
}

function page(r) {
  if (r.uri === '/about') {
    r.headersOut['Content-Type'] = 'text/html';
    r.return(200, fs.readFileSync(r.variables.document_root + '/about.html', 'utf8'));
    return;
  }
  const landing = Object.prototype.hasOwnProperty.call(pages, r.uri) ? pages[r.uri] : null;
  const articleRoute = r.uri.match(/^\/articles\/([a-z-]+)$/);
  if (r.uri !== '/' && r.uri !== '/articles' && !articleRoute && !landing) {
    r.return(404);
    return;
  }

  let html = fs.readFileSync(r.variables.document_root + '/index.html', 'utf8');
  if (landing) html = applyLanding(html, r.uri, landing);
  html = html.replace(/<body(?=[ >])/, '<body data-rendered="server"');

  const article = articlePreview(html, articleRoute ? 'article-' + articleRoute[1] : r.args.article);
  if (article && !articleRoute) {
    const extras = Object.keys(r.args).filter(key => key !== 'article' && !(key === 'tab' && r.args.tab === 'articles'))
      .map(key => encodeURIComponent(key) + '=' + encodeURIComponent(r.args[key]));
    r.return(301, '/articles/' + article.id.slice(8) + (extras.length ? '?' + extras.join('&') : ''));
    return;
  }
  if (articleRoute && !article) { r.return(404); return; }
  if (r.uri === '/articles' || (r.args.tab === 'articles' && Object.keys(r.args).length === 1)) {
    if (r.uri !== '/articles') {
      r.return(301, '/articles');
    } else {
      r.headersOut['Content-Type'] = 'text/html';
      r.return(200, renderArticleIndex(html));
    }
    return;
  }
  if (article) {
    r.headersOut['Content-Type'] = 'text/html';
    r.return(200, renderArticle(html, article));
    return;
  }

  let res = null;
  try {
    res = resultFromQuery(r.args);
  } catch (e) {
    r.error('og preview: ' + e);
  }

  if (res && !res.error) {
    // Personalized calculations are for sharing, not separate search entries.
    // Keep their canonical URL for Telegram's result-specific previews.
    html = setMeta(html, 'name', 'robots', 'noindex, follow');
    const p = calc.verdictProfile(res.ear);
    // Large-image cards may show only a shortened title, without the description.
    // Put the calculated rate first so the key result survives truncation.
    const rate = isFinite(res.ear) ? calc.fmtPct(res.ear) + ' نرخ مؤثر سالانه' : 'نرخ نیاز به بررسی';
    const title = rate + ' | ' + p.title + ' ' + TONE_MARK[p.tone] + ' | حساب کش';
    const description = rate + '؛ ' + res.summaryLead.replace(/<[^>]+>/g, '');
    html = setPreview(html, title, description, SITE + r.variables.request_uri);
  }

  r.headersOut['Content-Type'] = 'text/html';
  r.return(200, html);
}

export default { page };
