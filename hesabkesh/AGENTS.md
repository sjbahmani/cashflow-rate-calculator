# AGENTS.md

## Project
This repository contains a Persian static website for calculating the real cost of loans, installment purchases, and credit offers.

## Main Files
- `index.html` is the primary user-facing page.
- `app.js`, `experience.js`, `warm.js` and the tool modules are editable browser sources. `browser.js` is their generated, committed deployment asset, loaded as one deferred script. `base.css` and `warm.css` supply shared styles; keep their load order.
- `about.html` is the standalone About/contact document, served at `/about` by `og.js` (and directly at `/about.html` on a plain static server).
- `calc.js` holds the rate math, shared by the page and `og.js`; keep it njs-compatible (no `Array.from`, no `Intl`).
- `og.js` is an nginx njs handler that renders `/` and the landing pages from `index.html` and fills link-preview tags for shared URLs.
- `pages.js` lists the SEO landing pages (path, title, intro, example preset); add a page there and to `sitemap.xml`.
- `fonts/` holds the self-hosted Vazirmatn files.
- `favicon.svg` is the site favicon.
- `robots.txt` and `sitemap.xml` support search indexing.
- Python files in the repo are earlier calculation/reference utilities.

## Editing Guidelines
- Keep visible UI copy in Persian.
- Prefer small, focused changes over broad rewrites.
- Keep the calculator usable as a static page with no build step.
- Preserve the existing visual tone: dark, restrained, clear, and practical.
- Keep accessibility in mind, especially text contrast and control boundaries.

## Form fields
- A validation message must never move other fields. Check this for every new or changed field, on desktop and on a phone-width screen.
- Put side-by-side fields in a `.row-2` grid. Each `.field` inside it holds exactly its `<label>`, then its control (input, select or textarea). Insert an inline error (`.inline-field-error`) directly after the control. `warm.css` gives every `.row-2` shared label, control and error rows with CSS subgrid, so a long label or an error under one field leaves the neighbouring input level.
- Do not put help text, counters or extra wrappers inside a `.field` that sits in a `.row-2`; place them after the row. A field that needs them belongs on its own full-width row.
- Do not add other two-column field layouts. If one is unavoidable, give it the same subgrid treatment as `.row-2`.

## Verification
- After JavaScript or CSS edits, run `node scripts/refresh-asset-versions.mjs` to regenerate `browser.js` and refresh content-based asset URLs. Do not edit `browser.js` directly; its fixed module packager is `../scripts/build-browser.mjs`. This is a maintenance utility; the website still runs without a build step.
- Run `node tests/seo-maintenance.mjs` for canonical internal links, actual asset versions, script syntax, and guide example calculations, plus the relevant calculator tests. `tests/page-source.mjs` loads the generated `browser.js` for logic tests; server-rendering tests use the raw template.
- For visual changes, serve locally with `python3 -m http.server 8000` and open `index.html`. Landing pages and previews need nginx with njs (see `../hesabkesh.nginx.conf`).
- Check the three calculator tabs: installment purchase, bank loan, and comparison.

## Adding articles
- Articles live as static HTML cards inside `#panel-articles` in `index.html`; no build step or new route is needed.
- Duplicate an existing `<article class="card article-card">` block. Give the article and heading unique IDs, and match `aria-labelledby` to the heading ID.
- Include a Persian title, source/author attribution, a concise original summary, and a direct link to the full source. Retain `rel="noopener noreferrer"` for links opening a new tab.
- Use root-relative canonical article links (`/articles/SLUG`, where SLUG is the article ID without `article-`), including on calculator landing pages. Existing fragment links and client-side article navigation remain supported.
- Each article card carries a concise `data-description`, truthful `data-author`, and `data-modified`. Match the modification date to the visible `<time>` and update it only for an actual edit. Add a publication date only when confirmed; repository creation dates alone do not prove publication. A text edit is not a fresh review of the linked financial statistics.
- Add new cards first to show newest entries first. Reuse the existing classes for consistent styling.
- The directory is accessible at `/articles`. Direct links at `/articles/SLUG` are rendered by `og.js` as separate, expanded article documents with Article structured data. Legacy `?tab=articles&article=ARTICLE_ID` links redirect with 301 and preserve extra input parameters. The legacy `?tab=articles` directory redirects to `/articles` when it has no other parameters. Keep article cards in `index.html` as the single content source; no `pages.js` entry is needed.
- Add each article's direct URL to `sitemap.xml`. Keep redirects and alternate URL variants out of the sitemap.
- Article documents have ordinary navigation links and no calculator scripts. Verify the selected article is visible without JavaScript, has one H1, and retains formulas, source links, and related-article navigation.
- Verify article navigation, source links, mobile layout, and returning to both calculators without losing inputs. Run `node tests/article-routes.mjs` for old URL compatibility and `node tests/browser-asset.mjs` for shipped-script initialization. Keep internal navigation free of query parameters, headings distinct within each document, and shared calculator inputs intact.

- For long articles, keep a short introduction visible and place the full text inside `<details class="article-details">` with a `<summary>` control. Reuse `.article-full` and `.article-formula` (with `dir="ltr"`) for readable formulas.

- `static-pages.js` provides landing-page previews on a plain static server via `index.html?page=marriage-loan` (and the other `pages.js` keys). Production nginx responses carry `data-rendered="server"` and retain clean URLs.
