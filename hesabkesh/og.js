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
    const monthly = args.kind === 'monthly';
    return calc.installment({
      cash: num(args, 'cash'),
      down: num(args, 'down', 0),
      mode: args.mode === 'store' || args.mode === 'variable' ? args.mode : 'payment',
      payment: num(args, 'pmt'),
      n: num(args, 'n'),
      storeKind: monthly ? 'monthly' : args.kind === 'total' ? 'total' : 'extra',
      storeValue: num(args, monthly ? 'mr' : args.pv !== undefined ? 'pv' : 'sv'),
      monthlyBase: args.basis === 'cash' ? 'cash' : 'financed',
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

// Match the clean URL's first paint to the form restored by app.js.
// Keep explicit shared-link inputs in the browser's restoration path.
function initialForm(html, preset) {
  const bank = preset.indexOf('tab=loan') === 0;
  const loan = preset.indexOf('inst=loan') === 0;
  const tools = preset.indexOf('tab=tools') === 0;
  if (!bank && !loan && !tools) return html;
  const selected = tools ? 'calculator-tools' : 'inst-kind-loan';
  const isReturn = tools && preset.indexOf('tool=return') !== -1;
  const grace = bank && preset.match(/(?:^|&)grace=([0-9]+)(?:&|$)/);
  const balance = bank && preset.indexOf('type=on-balance') !== -1;
  html = html.replace(/<button [^>]* id="([^"]+)"[^>]*>/g, (tag, id) => {
    let active;
    if (id === 'inst-kind-purchase' || id === selected) active = id === selected;
    else if (balance && (id === 'loan-type-principal' || id === 'loan-type-balance')) active = id === 'loan-type-balance';
    else if (isReturn && (id === 'tool-tab-compound' || id === 'tool-tab-return')) {
      active = id === 'tool-tab-return';
      tag = active ? tag.replace(' tabindex="-1"', '') : tag.replace(' role="tab"', ' role="tab" tabindex="-1"');
    } else if (loan && id === 'inst-entry-rate') return tag.replace(' hidden', '');
    else if (loan && id === 'inst-entry-monthly') return tag.replace('<button ', '<button hidden ');
    else if (grace && id === 'loan-grace-toggle') return tag.replace('aria-expanded="false"', 'aria-expanded="true"');
    else return tag;
    return tag.replace(/class="([^"]+)"/, (all, classes) =>
      'class="' + classes.replace(' active', '') + (active ? ' active' : '') + '"')
      .replace(/(aria-(?:pressed|selected)=")(?:true|false)"/, (all, start) => start + String(active) + '"');
  });
  if (loan) {
    return html.replace(/( data-loan="([^"]*)">)[^<]*/g, (all, start, label) => start + label)
      .replace('id="inst-presets-purchase"', 'id="inst-presets-purchase" style="display:none"')
      .replace(/(id="inst-presets-loan"[^>]*) style="display:none"/, '$1')
      .replace('id="inst-down-help" style="display:none"', 'id="inst-down-help"')
      .replace('>پیش‌پرداخت دارم</button>', '>کارمزد یا هزینه اول کار دارم</button>')
      .replace('id="inst-cash" data-fmt="money" placeholder="مثلاً ۵۰٬۰۰۰٬۰۰۰"', 'id="inst-cash" data-fmt="money" placeholder="مثلاً ۱۰۰٬۰۰۰٬۰۰۰"')
      .replace('id="inst-down" data-fmt="money" placeholder="مثلاً ۱۰٬۰۰۰٬۰۰۰"', 'id="inst-down" data-fmt="money" placeholder="مثلاً ۲٬۰۰۰٬۰۰۰"');
  }
  html = html.replace('id="panel-installment" class="panel calculator-panel active"', 'id="panel-installment" class="panel calculator-panel"');
  if (tools) {
    html = html.replace('id="panel-tools" class="panel"', 'id="panel-tools" class="panel active"');
    if (isReturn) html = html.replace('aria-labelledby="tool-tab-compound">', 'aria-labelledby="tool-tab-compound" hidden>')
      .replace('aria-labelledby="tool-tab-return" hidden>', 'aria-labelledby="tool-tab-return">');
    return html;
  }
  html = html.replace('id="panel-loan" class="panel calculator-panel"', 'id="panel-loan" class="panel calculator-panel active"');
  if (balance) html = html.replace('id="loan-type" value="on-principal"', 'id="loan-type" value="on-balance"');
  if (grace) html = html.replace('class="grace-panel" id="grace-panel"', 'class="grace-panel open" id="grace-panel"')
    .replace('حالت پیشرفته: افزودن دوره تنفس', 'حذف دوره تنفس')
    .replace(/(id="loan-grace"[^>]*)value=""/, (match, start) => start + 'value="' + calc.toPersian(grace[1]) + '"');
  return html;
}

function applyLanding(html, path, lp) {
  html = html.replace(/<script id="website-schema" type="application\/ld\+json">[\s\S]*?<\/script>\n/, '');
  html = html.replace(/<script id="home-faq"[^>]*>[\s\S]*?<\/script>\n/, '')
    .replace(/<!-- home-help -->[\s\S]*?<!-- \/home-help -->/, '');
  if (lp.examples) {
    const kind = lp.preset.indexOf('inst=loan') === 0 ? 'loan' : 'purchase';
    html = html.replace('<div id="landing-examples" hidden></div>', () =>
      '<div id="landing-examples" data-kind="' + kind + '">' + lp.examples + '</div>');
  }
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
    delete schema.featureList;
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
    .replace('href="./"', 'href="/"')
    .replace(/<nav[\s\S]*?<\/nav>/, '<nav class="tabs" aria-label="بخش‌های حساب کش">' +
      '<a href="/">محاسبه‌گر</a><a href="/articles">همهٔ مقالات</a></nav>');
  const content = article.content
    .replace(/<h2([^>]*)>[\s\S]*?<\/h2>/, () => '<h1 id="' + article.id + '-title">' + escapeAttr(article.title) + '</h1>')
    .replace(/ onclick="[^"]*"/g, '')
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

// Keep the full articles in the static template and their standalone pages.
// Calculator routes need only the introduction and a working link until opened.
function articleSummaries(html) {
  return html.replace(/<article class="card article-card" id="article-([a-z-]+)"[\s\S]*?<\/article>/g, (card, slug) => {
    const start = card.indexOf('<div class="article-full');
    const end = card.lastIndexOf('</details>');
    if (start < 0 || end <= start) return card;
    return card.slice(0, start) + '<p data-article-preview><span role="status"></span> ' +
      '<a href="/articles/' + slug + '" target="_blank" rel="noopener noreferrer">باز کردن صفحهٔ مقاله</a></p>' +
      card.slice(end);
  });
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
  // Include unfinished forms and legacy article links with saved inputs.
  // Leave ordinary tracking parameters on the clean indexable page.
  const inputKeys = ['cash', 'down', 'pmt', 'var', 'n', 'mr', 'sv', 'pv', 'sn', 'amount',
    'rate', 'term', 'grace', 'principal', 'monthly', 'yield', 'months', 'dep', 'end', 'value', 'shared'];
  if (inputKeys.some(key => r.args[key] !== undefined)) {
    html = setMeta(html, 'name', 'robots', 'noindex, follow');
  }
  if (landing) {
    html = applyLanding(html, r.uri, landing);
    if (!['tab', 'cash', 'amount', 'inst', 'tool', 'calc', 'article', 'type', 'grace'].some(key => r.args[key] !== undefined)) {
      html = initialForm(html, landing.preset);
    }
  }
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

  html = articleSummaries(html);
  let res = null;
  try {
    res = resultFromQuery(r.args);
  } catch (e) {
    r.error('og preview: ' + e);
  }

  if (res && !res.error) {
    // Keep the result-specific canonical URL for Telegram previews.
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
