// Landing-page navigation for a plain static server. Production uses og.js.
import pages from './pages.js?v=a27e90ad61';

export default function prepareStaticPages() {
  if (document.body.dataset.rendered === 'server') return;
  document.querySelectorAll('a[href="/about"],a[href="/about#about-team"]').forEach(link => {
    const target = new URL('./about.html', location.href);
    target.hash = new URL(link.href, location.href).hash;
    link.href = target.href;
  });
  const entry = new URL('./index.html', location.href);
  function prepareLinks() {
    document.querySelectorAll('a[href^="/articles"]').forEach(link => {
      const original = new URL(link.getAttribute('href'), location.href);
      const target = new URL('./index.html', location.href);
      target.searchParams.set('tab', 'articles');
      if (original.pathname.startsWith('/articles/')) {
        const id = 'article-' + original.pathname.slice('/articles/'.length);
        target.searchParams.set('article', id);
        target.hash = id;
      }
      link.href = target.href;
    });
    document.querySelectorAll('.seo-content a[href^="/"], .calculator-directory a[href^="/"], .article-card a[href^="/"]').forEach(link => {
      const path = new URL(link.getAttribute('href'), location.href).pathname;
      if (path !== '/' && !pages[path]) return;
      const target = new URL(entry.href);
      if (pages[path]) target.searchParams.set('page', path.slice(1));
      link.href = target.href;
    });
  }

  const page = new URLSearchParams(location.search).get('page');
  const path = '/' + page;
  if (!Object.prototype.hasOwnProperty.call(pages, path)) {
    prepareLinks();
    return;
  }
  const landing = pages[path];
  document.title = landing.title;
  document.getElementById('hero-heading').textContent = landing.question;
  document.querySelector('.hero-subtitle').textContent = landing.answer;
  document.querySelector('.hero-description').textContent = landing.intro;
  document.body.dataset.preset = landing.preset;
  // Trusted repository-authored markup, shared with the server renderer.
  document.getElementById('calculator-guide').innerHTML = landing.body.trim();
  const canonical = 'https://hesabkesh.ir' + path;
  document.getElementById('website-schema')?.remove();
  document.getElementById('home-faq')?.remove();
  document.querySelectorAll('.footer-disclosure').forEach(section => section.remove());
  if (landing.examples) {
    const examples = document.getElementById('landing-examples');
    examples.dataset.kind = landing.preset.startsWith('inst=loan') ? 'loan' : 'purchase';
    examples.innerHTML = landing.examples;
  }
  const schemaElement = document.getElementById('calculator-schema');
  const schema = JSON.parse(schemaElement.textContent);
  schema.name = landing.question + ' | حساب کش';
  schema.url = canonical;
  schema.description = landing.description;
  delete schema.featureList;
  schemaElement.textContent = JSON.stringify(schema);
  document.querySelector('link[rel="canonical"]').href = canonical;
  for (const [selector, value] of [
    ['meta[name="description"]', landing.description],
    ['meta[property="og:title"]', landing.title],
    ['meta[property="og:description"]', landing.description],
    ['meta[property="og:url"]', canonical],
    ['meta[name="twitter:title"]', landing.title],
    ['meta[name="twitter:description"]', landing.description]
  ]) document.querySelector(selector).content = value;
  prepareLinks();
}
