function trackEvent(eventName, params = {}) {
  if (typeof window.gtag !== 'function') return;
  window.gtag('event', eventName, params);
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function v(id) {
  const value = document.getElementById(id).value;
  return value.trim() === '' ? 0 : parseNumberInput(value);
}
function setFmtValue(id, value, fmtType) {
  document.getElementById(id).value = formatNumberInput(value, fmtType);
}

document.addEventListener('DOMContentLoaded', () => {
  const paymentsField = document.getElementById('inst-payments-var');
  paymentsField.addEventListener('input', event => {
    if (event.isComposing) return;
    const old = paymentsField.value;
    const start = paymentsField.selectionStart, end = paymentsField.selectionEnd;
    paymentsField.value = formatPaymentLines(old);
    // Keep the caret beside the same digit even when grouping adds separators.
    const restorePosition = position => {
      const count = old.slice(0, position).replace(/[٬,]/g, '').length;
      if (count === 0) return 0;
      let seen = 0;
      for (let i = 0; i < paymentsField.value.length; i++) {
        if (!/[٬,]/.test(paymentsField.value[i])) seen++;
        if (seen === count) return i + 1;
      }
      return paymentsField.value.length;
    };
    paymentsField.setSelectionRange(restorePosition(start), restorePosition(end));
    updateVarCounter();
  });

  document.querySelectorAll('input[data-fmt]').forEach(el => {
    if (el.closest('#panel-tools')) return;
    const fmt = el.dataset.fmt;
    el.addEventListener('input', event => {
      if (event.isComposing) return;
      const pos = el.selectionStart;
      const oldLen = el.value.length;
      el.value = formatNumberInput(el.value, fmt);
      // Restore cursor position adjusted for added separators
      const diff = el.value.length - oldLen;
      el.setSelectionRange(pos + diff, pos + diff);
    });
    // Also format initial values
    if (el.value) el.value = formatNumberInput(el.value, fmt);
  });

  ['inst-cash', 'inst-down', 'inst-store-value', 'inst-store-n', 'inst-profit-rate', 'inst-monthly-rate'].forEach(id => {
    document.getElementById(id).addEventListener('input', updateStoreDerived);
  });
  document.getElementById('inst-monthly-base').addEventListener('change', updateStoreDerived);
  document.getElementById('loan-rate').addEventListener('input', () => {
    loanAnnualRateOverride = null;
  });
});

function verdictText(apr) {
  const p = verdictProfile(apr);
  return `<strong>نرخ مؤثر سالانه: ${fmtPct(apr)}</strong><br>${p.msg}`;
}

function renderSummary(prefix, apr, lead) {
  const p = calc.benchmarkProfile(apr, 'cost');
  const title = document.getElementById(prefix + '-verdict-title');
  title.textContent = p.title;
  title.className = 'verdict-title ' + p.tone;
  document.getElementById(prefix + '-verdict-lead').innerHTML = lead;
  const placeholder = document.getElementById(prefix + '-placeholder');
  if (placeholder) placeholder.style.display = 'none';
}

// ── Installment input modes ───────────────────────────────────────────────
const receiptStates = { inst: null, loan: null };
let lastCalculatorTab = 'installment';
let lastLoanPanel = 'installment';
let restoringState = false;
let instKind = 'purchase';
let instEntryMode = 'payment';
let instFirstPaymentNow = false;
let instVariableMode = false;

function setChoice(ids, activeId) {
  ids.forEach(id => {
    const btn = document.getElementById(id);
    btn.classList.toggle('active', id === activeId);
    btn.setAttribute('aria-pressed', String(id === activeId));
  });
}

function setInstallmentKind(kind) {
  switchTab('installment');
  const nextKind = kind === 'loan' ? 'loan' : 'purchase';
  if (nextKind !== instKind) {
    installmentDrafts[instKind] = captureInstallmentDraft();
    instKind = nextKind;
    restoreInstallmentDraft(installmentDrafts[nextKind]);
  }
  if (instKind === 'loan') lastLoanPanel = 'installment';
  const i = instKind === 'loan' ? 1 : 0;
  document.querySelectorAll('#panel-installment [data-loan]').forEach(label => {
    label.textContent = label.dataset[instKind];
  });
  const examples = document.getElementById('landing-examples');
  examples.hidden = examples.dataset.kind !== instKind;
  setChoice(['inst-kind-purchase', 'inst-kind-loan', 'calculator-tools'], `inst-kind-${instKind}`);
  document.getElementById('inst-entry-rate').hidden = instKind !== 'loan';
  document.getElementById('inst-entry-monthly').hidden = instKind === 'loan';
  document.getElementById('inst-presets-purchase').style.display = i ? 'none' : '';
  document.getElementById('inst-presets-loan').style.display = i ? '' : 'none';
  document.getElementById('inst-down-help').style.display = i ? '' : 'none';
  document.getElementById('inst-cash').placeholder = i ? 'مثلاً ۱۰۰٬۰۰۰٬۰۰۰' : 'مثلاً ۵۰٬۰۰۰٬۰۰۰';
  document.getElementById('inst-down').placeholder = i ? 'مثلاً ۲٬۰۰۰٬۰۰۰' : 'مثلاً ۱۰٬۰۰۰٬۰۰۰';
  updateEntryChoice();
  updateDownToggleText();
  updateStoreDerived();
  resetInstallmentResult();
  refreshAccessibility();
}

// Known payment, or a seller quote (monthly charge, total extra or total repayment).
const ENTRY_HELP = {
  purchase: { monthly: 'برای هر قسط، فروشنده درصد ثابتی از مبلغ مبنا را اضافه می‌کند. مبنا با پرداخت قسط‌ها کم نمی‌شود. نرخ مؤثر ماهانه را در نتیجه ببین.',
              extra: 'فرق جمع پرداخت‌ها با قیمت نقدی؛ مبلغ هر قسط خودکار حساب می‌شود.',
              total: 'همه پرداخت‌ها با پیش‌پرداخت؛ مبلغ هر قسط خودکار حساب می‌شود.' },
  loan:     { extra: 'سودی که روی مبلغ وام پس می‌دهی، بدون کارمزد؛ مبلغ هر قسط خودکار حساب می‌شود.',
              total: 'جمع همه قسط‌ها، بدون کارمزد؛ مبلغ هر قسط خودکار حساب می‌شود.' }
};

function openUnifiedLoan() {
  if (lastLoanPanel === 'loan') switchTab('loan');
  else setInstallmentKind('loan');
}

// Share the principal between loan entry methods, while keeping each method's
// rate, fees and schedule intact. A term including grace is not an installment count.
function selectLoanEntry(choice) {
  const fromRate = document.getElementById('panel-loan').classList.contains('active');
  const amount = document.getElementById(fromRate ? 'loan-amount' : 'inst-cash').value;
  if (choice === 'rate') {
    if (!fromRate) {
      document.getElementById('loan-amount').value = amount;
      resetLoanResult();
    }
    switchTab('loan');
  } else {
    setInstallmentKind('loan');
    if (fromRate) document.getElementById('inst-cash').value = amount;
    selectInstallmentEntry(choice);
    updateStoreDerived();
  }
}

function selectInstallmentEntry(choice) {
  if (choice === 'payment') {
    setInstallmentEntryMode('payment');
  } else {
    setStoreKind(choice);
    setInstallmentEntryMode('store');
  }
}

function profitIsPercent() {
  return document.getElementById('inst-store-kind').value === 'extra' &&
    document.getElementById('inst-profit-unit').value === 'percent';
}

function storeValueField() {
  if (document.getElementById('inst-store-kind').value === 'monthly') return 'inst-monthly-rate';
  return profitIsPercent() ? 'inst-profit-rate' : 'inst-store-value';
}

function storeQuote() {
  return {
    storeKind: document.getElementById('inst-store-kind').value,
    storeUnit: profitIsPercent() ? 'percent' : 'amount',
    storeValue: v(storeValueField()),
    storeN: v('inst-store-n'),
    monthlyBase: document.getElementById('inst-monthly-base').value
  };
}

function setProfitUnit(unit) {
  document.getElementById('inst-profit-unit').value = unit === 'percent' ? 'percent' : 'amount';
  updateEntryChoice();
  updateStoreDerived();
  resetInstallmentResult();
}

function updateEntryChoice() {
  const storeKind = document.getElementById('inst-store-kind').value;
  const choice = instEntryMode === 'store' ? storeKind : 'payment';
  setChoice(['inst-entry-payment', 'inst-entry-monthly', 'inst-entry-extra', 'inst-entry-total'], `inst-entry-${choice}`);
  const help = document.getElementById('inst-entry-help');
  help.textContent = choice === 'payment' ? '' : ENTRY_HELP[instKind][choice];
  help.style.display = choice === 'payment' ? 'none' : '';
  const monthly = storeKind === 'monthly';
  document.getElementById('inst-monthly-base-field').hidden = !monthly;
  document.getElementById('inst-monthly-rate-field').hidden = !monthly;
  if (!monthly) {
    document.getElementById('inst-store-value-text').textContent =
      document.getElementById(`inst-entry-${storeKind}-title`).textContent;
  }
  const percent = profitIsPercent();
  setChoice(['inst-profit-amount', 'inst-profit-percent'],
    document.getElementById('inst-profit-unit').value === 'percent' ? 'inst-profit-percent' : 'inst-profit-amount');
  document.getElementById('inst-profit-unit-field').style.display = storeKind === 'extra' ? '' : 'none';
  document.getElementById('inst-profit-rate-field').style.display = percent ? '' : 'none';
  document.getElementById('inst-store-amount-field').style.display = percent || monthly ? 'none' : '';
  document.getElementById('inst-profit-rate-help').textContent = instKind === 'loan'
    ? 'درصد روی اصل مبلغ وام برای کل دوره است، نه نرخ سالانه؛ کارمزد اولیه جدا حساب می‌شود.'
    : 'درصد روی قیمت نقدی برای کل دوره است، نه نرخ سالانه؛ پیش‌پرداخت از مجموع پرداخت‌ها کم می‌شود تا اقساط به دست بیاید.';
  refreshAccessibility();
}

function updateDownToggleText() {
  const open = document.getElementById('inst-down-panel').classList.contains('open');
  const loan = instKind === 'loan';
  document.getElementById('inst-down-toggle').textContent = open
    ? (loan ? 'حذف کارمزد' : 'حذف پیش‌پرداخت جداگانه')
    : (loan ? 'کارمزد یا هزینه اول کار دارم' : 'پیش‌پرداخت دارم');
}

function resetInstallmentResult() {
  clearFormError('inst-error');
  receiptStates.inst = null;
  document.getElementById('inst-result').classList.remove('show');
  document.getElementById('inst-placeholder').style.display = '';
}

function resetInstallmentForm() {
  if (instVariableMode) toggleVariable();

  ['inst-cash', 'inst-payment', 'inst-n', 'inst-store-value', 'inst-store-n', 'inst-profit-rate', 'inst-monthly-rate']
    .forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('inst-monthly-base').value = 'financed';
  document.getElementById('inst-payments-var').value = '';
  setStoreKind('extra');
  setProfitUnit('amount');
  updateVarCounter();
  setInstallmentEntryMode('payment');
  setFirstPaymentTiming(false);
  setInstallmentDownVisibility(false);
  resetInstallmentResult();
  trackEvent('calculator_reset', { calculator_type: 'installment' });
}

function setStoreKind(value) {
  const kind = value === 'monthly' && instKind === 'purchase' ? 'monthly' : value === 'total' ? 'total' : 'extra';
  document.getElementById('inst-store-kind').value = kind;
  updateEntryChoice();
  updateStoreDerived();
  resetInstallmentResult();
}

function setInstallmentEntryMode(mode) {
  instEntryMode = mode;
  if (mode === 'store' && instVariableMode) toggleVariable();

  document.getElementById('inst-payment-source-fields').style.display = mode === 'payment' ? '' : 'none';
  document.getElementById('inst-store-source-fields').style.display = mode === 'store' ? '' : 'none';
  updateEntryChoice();

  updateStoreDerived();
  resetInstallmentResult();
  refreshAccessibility();
}

function setFirstPaymentTiming(firstPaymentNow) {
  instFirstPaymentNow = firstPaymentNow;
  setChoice(['inst-first-now', 'inst-first-next'], firstPaymentNow ? 'inst-first-now' : 'inst-first-next');
  resetInstallmentResult();
}

function setInstallmentDownVisibility(open) {
  const panel = document.getElementById('inst-down-panel');
  const toggle = document.getElementById('inst-down-toggle');
  panel.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', open);
  updateDownToggleText();

  if (!open) document.getElementById('inst-down').value = '';
  updateStoreDerived();
  resetInstallmentResult();
}

function toggleInstallmentDown() {
  const panel = document.getElementById('inst-down-panel');
  setInstallmentDownVisibility(!panel.classList.contains('open'));
}

function updateStoreDerived() {
  const note = document.getElementById('inst-store-derived');
  const quote = storeQuote();
  const {storeKind: kind, storeValue, storeN: n} = quote;
  const valueInput = document.getElementById('inst-store-value');
  const examples = instKind === 'loan'
    ? { extra: 'مثلاً ۴۰٬۰۰۰٬۰۰۰', total: 'مثلاً ۱۴۰٬۰۰۰٬۰۰۰' }
    : { extra: 'مثلاً ۳٬۶۰۰٬۰۰۰', total: 'مثلاً ۳۸٬۰۰۰٬۰۰۰' };
  if (kind !== 'monthly') valueInput.placeholder = examples[kind];

  const cash = v('inst-cash');
  const down = v('inst-down');
  const loan = instKind === 'loan';
  const statedTotal = calc.storeTotal({cash, down, ...quote});
  // A lender's stated interest or total covers the installments only; the fee comes on top.
  const installmentTotal = loan ? statedTotal : statedTotal - down;

  const sourceInput = document.getElementById(storeValueField());
  if (instEntryMode !== 'store' || !sourceInput.value.trim() || !Number.isFinite(cash) || cash <= 0
      || !Number.isFinite(down) || down < 0 || down >= cash || !Number.isFinite(storeValue) || storeValue < 0
      || !Number.isInteger(n) || n < 1 || n > 360 || installmentTotal <= 0
      || !Number.isFinite(statedTotal) || statedTotal > Number.MAX_SAFE_INTEGER) {
    note.classList.remove('show');
    note.textContent = '';
    return;
  }

  const payment = installmentTotal / n;
  if (kind === 'monthly') {
    const base = quote.monthlyBase === 'cash' ? cash : cash - down;
    note.innerHTML = `سود روی ${fmt(base)} برای ${toPersian(n)} قسط، در مجموع ${fmt(statedTotal - cash)} می‌شود. مبلغ هر قسط حدود <strong>${fmt(payment)}</strong> است.`;
    note.classList.add('show');
    return;
  }
  const sourceText = loan
    ? (kind === 'extra'
      ? `با افزودن سود کل، مجموع بازپرداخت اقساط ${fmt(statedTotal)} می‌شود.`
      : `مجموع بازپرداخت اقساط ${fmt(statedTotal)} است.`)
    : (kind === 'extra'
      ? `با افزودن اضافه‌پرداخت، مجموع کل پرداخت ${fmt(statedTotal)} می‌شود.`
      : `مجموع کل پرداخت اعلام‌شده ${fmt(statedTotal)} است.`);
  note.innerHTML = `${sourceText} حساب کش مبلغ هر قسط را حدود <strong>${fmt(payment)}</strong> در نظر می‌گیرد.`;
  note.classList.add('show');
}

// ── Variable installment toggle ───────────────────────────────────────────
function toggleVariable() {
  instVariableMode = !instVariableMode;
  document.getElementById('inst-equal-fields').style.display  = instVariableMode ? 'none' : '';
  document.getElementById('inst-variable-fields').style.display = instVariableMode ? '' : 'none';
  document.getElementById('inst-var-toggle').textContent =
    instVariableMode ? 'برگشت به اقساط مساوی' : 'اقساط نامساوی دارم';
  document.getElementById('inst-var-toggle').setAttribute('aria-expanded', String(instVariableMode));
  resetInstallmentResult();
  refreshAccessibility();
}

function parseVarPayments() {
  const raw = document.getElementById('inst-payments-var').value;
  return raw.split('\n').filter(line => line.trim() !== '')
    .map(line => parseNumberInput(line.replace(/،/g, '')));
}

function updateVarCounter() {
  const pmts = parseVarPayments();
  const valid = pmts.filter(p => isFinite(p) && p > 0).length;
  const el = document.getElementById('inst-var-counter');
  el.textContent = toPersian(pmts.length) + ' ماه، ' + toPersian(valid) + ' پرداخت';
  el.classList.toggle('has-entries', valid > 0);
}

// ── Grace period toggle ───────────────────────────────────────────────────
function toggleGrace() {
  const panel = document.getElementById('grace-panel');
  const label = document.getElementById('grace-toggle-label');
  const open  = panel.classList.toggle('open');
  label.textContent = open ? 'حذف دوره تنفس' : 'حالت پیشرفته: افزودن دوره تنفس';
  document.getElementById('loan-grace-toggle').setAttribute('aria-expanded', String(open));
  if (!open) document.getElementById('loan-grace').value = '';
  resetLoanResult();
}

let loanRatePeriod = 'annual';
let loanAnnualRateOverride = null;
const loanRateDecimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 16 });
const loanRateDisplay = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 12 });

// Keep the annual rate in shared URLs and retain its precision through unit changes.
function loanAnnualRateParam() {
  if (loanAnnualRateOverride !== null) return loanAnnualRateOverride;
  const raw = rawNum('loan-rate');
  const annual = parseNumberInput(raw) * 12;
  return loanRatePeriod === 'monthly' && Number.isFinite(annual) ? loanRateDecimal.format(annual) : raw;
}

function setLoanRateFromAnnual(raw, period) {
  const monthly = period === 'monthly';
  loanRatePeriod = monthly ? 'monthly' : 'annual';
  const annual = parseNumberInput(raw);
  const convert = monthly && Number.isFinite(annual);
  loanAnnualRateOverride = convert ? raw : null;
  setFmtValue('loan-rate', convert ? loanRateDisplay.format(annual / 12) : raw, 'rate');
  setChoice(['loan-rate-annual', 'loan-rate-monthly'], `loan-rate-${loanRatePeriod}`);
  document.getElementById('loan-rate-label').textContent = monthly ? 'نرخ سود ماهانه' : 'نرخ سود سالانه';
  document.getElementById('loan-rate').placeholder = monthly ? 'مثلاً ۲' : 'مثلاً ۲۴';
}

function setLoanRatePeriod(period) {
  if (period === loanRatePeriod) return;
  setLoanRateFromAnnual(loanAnnualRateParam(), period);
  clearFormError('loan-error');
  if (receiptStates.loan) receiptStates.loan = buildStateParams('loan').toString();
}

function setLoanType(value) {
  const type = value === 'on-balance' ? 'on-balance' : 'on-principal';
  document.getElementById('loan-type').value = type;
  setChoice(['loan-type-principal', 'loan-type-balance'],
            type === 'on-balance' ? 'loan-type-balance' : 'loan-type-principal');
  resetLoanResult();
}

function resetLoanResult() {
  clearFormError('loan-error');
  receiptStates.loan = null;
  document.getElementById('loan-result').classList.remove('show');
  document.getElementById('loan-placeholder').style.display = '';
}

function resetLoanForm() {
  ['loan-amount', 'loan-n', 'loan-grace']
    .forEach(id => { document.getElementById(id).value = ''; });
  setLoanRateFromAnnual('', 'annual');
  const preset = new URLSearchParams(document.body.dataset.preset || '');
  setLoanType(preset.get('type'));
  document.getElementById('loan-grace-type').value = 'accumulate';
  const panel = document.getElementById('grace-panel');
  if (panel.classList.contains('open')) toggleGrace();
  resetLoanResult();
  trackEvent('calculator_reset', { calculator_type: 'loan' });
}

// Only server-rendered calculators contain previews. The static page already
// has every article body, and opening it must keep working offline.
function initArticlePreviews() {
  document.querySelectorAll('#panel-articles [data-article-preview]').forEach(preview => {
    const details = preview.closest('details');
    const id = preview.closest('article').id;
    const status = preview.querySelector('[role="status"]');
    let loading = false;
    async function loadBody() {
      if (!details.open || loading) return;
      loading = true;
      status.textContent = 'در حال دریافت متن مقاله…';
      try {
        const response = await fetch(preview.querySelector('a').href, {
          mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer'
        });
        if (!response.ok) throw new Error('Article unavailable');
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const body = page.getElementById(id)?.querySelector('.article-full');
        if (!body) throw new Error('Article body missing');
        // Standalone documents use ordinary links. Here, keep calculator inputs
        // in place when following a link from one article to another.
        body.querySelectorAll('a[href^="/articles/"]').forEach(link => {
          link.addEventListener('click', event => openArticlePermalink(event, link));
        });
        preview.replaceWith(body);
        details.removeEventListener('toggle', loadBody);
      } catch {
        status.textContent = 'متن مقاله بارگذاری نشد. برای تلاش دوباره، این بخش را ببند و باز کن.';
        loading = false;
      }
    }
    details.addEventListener('toggle', loadBody);
    if (details.open) loadBody();
  });
}

// Article links also work on landing pages and when opened directly by hash.
function articleFromHash() {
  const id = location.hash.slice(1) || new URLSearchParams(location.search).get('article');
  const articleId = id === 'article-reference-benchmark' ? 'article-rate-guide' : id;
  const article = articleId ? document.getElementById(articleId) : null;
  return article && article.matches('#panel-articles .article-card') ? article : null;
}

function openArticle(article) {
  if (!article) return;
  switchTab('articles');
  const details = article.querySelector('details');
  if (details) details.open = true;
  const heading = article.querySelector('h2');
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  article.scrollIntoView({ block: 'start' });
}

function openArticlePermalink(event, link) {
  // Preserve native open-in-new-tab behavior for modified clicks.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  // Keep the current calculator and inputs available when opening a guide.
  const path = new URL(link.href, location.href).pathname;
  if (path.startsWith('/articles/')) {
    history.pushState(null, '', '#' + 'article-' + path.slice('/articles/'.length));
    restoreArticleFromHash();
    return;
  }
  history.pushState(null, '', link.href);
  restoreArticleFromHash();
}

function openEffectiveRateArticle() {
  openArticle(document.getElementById('article-effective-rate'));
}

function openRateGuideArticle() {
  openArticle(document.getElementById('article-rate-guide'));
}

function restoreArticleFromHash() {
  openArticle(articleFromHash());
}
window.addEventListener('hashchange', restoreArticleFromHash);

// ── Tab switcher ──────────────────────────────────────────────────────────
function switchTab(name) {
  if (!document.getElementById('panel-' + name)) return;
  if (!restoringState && name !== 'articles' && articleFromHash()) {
    const params = new URLSearchParams(location.search);
    params.delete('article');
    history.replaceState(null, '', location.pathname + (params.size ? '?' + params : ''));
  }
  if (name !== 'articles') {
    lastCalculatorTab = name;
    if (name === 'loan') lastLoanPanel = name;
  }
  document.body.classList.toggle('articles-view', name === 'articles');
  document.querySelectorAll('.tab-btn').forEach(button => {
    const active = button.dataset.tab === (name === 'articles' ? 'articles' : 'installment');
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  document.getElementById('panel-' + name).classList.add('active');
  setChoice(['inst-kind-purchase', 'inst-kind-loan', 'calculator-tools'], name === 'tools' ? 'calculator-tools' : name === 'loan' ? 'inst-kind-loan' : 'inst-kind-' + instKind);
  if (window.refreshMobileAction) refreshMobileAction();
  trackEvent('calculator_tab_change', { tab_name: name });
  refreshAccessibility();
}

function announcePresetResult(prefix) {
  const result = document.getElementById(prefix + '-result');
  if (!result) return;

  result.classList.remove('result-nudge');
  void result.offsetWidth;
  result.classList.add('result-nudge');
  window.setTimeout(() => result.classList.remove('result-nudge'), 1400);

  const rect = result.getBoundingClientRect();
  const isBelowFold = rect.top > window.innerHeight * 0.72;
  const isMobile = window.innerWidth <= 768;
  if (rect.top >= 0 && !isBelowFold && !isMobile) return;

  const targetY = window.scrollY + rect.top - 24;
  window.scrollTo({ top: Math.max(0, targetY), behavior: preferredScrollBehavior() });
}

function loadInstallmentPreset(cash, down, payment, n, kind = 'purchase', firstPaymentNow = false) {
  setInstallmentKind(kind);
  setInstallmentEntryMode('payment');
  setFirstPaymentTiming(firstPaymentNow);
  if (instVariableMode) toggleVariable();
  setInstallmentDownVisibility(down > 0);
  setFmtValue('inst-cash', cash, 'money');
  setFmtValue('inst-down', down, 'money');
  setFmtValue('inst-payment', payment, 'money');
  setFmtValue('inst-n', n, 'count');
  calcInstallment();
  announcePresetResult('inst');
}

function loadMarriageExample(amount) {
  setInstallmentKind('loan');
  setInstallmentEntryMode('payment');
  setFirstPaymentTiming(false);
  if (!instVariableMode) toggleVariable();
  setInstallmentDownVisibility(false);
  setFmtValue('inst-cash', amount, 'money');
  document.getElementById('inst-payments-var').value = formatPaymentLines(calc.marriageSchedule(amount).join('\n'));
  updateVarCounter();
  calcInstallment();
  announcePresetResult('inst');
}

function loadMonthlyPreset(cash, down, rate, n, basis = 'financed') {
  loadStorePreset(cash, down, rate, n, 'monthly', false, 'purchase', basis);
}

function loadStorePreset(cash, down, storeValue, n, storeKind, firstPaymentNow, kind = 'purchase', basis = 'financed') {
  setInstallmentKind(kind);
  setInstallmentEntryMode('store');
  setFirstPaymentTiming(firstPaymentNow);
  setInstallmentDownVisibility(down > 0);
  setStoreKind(storeKind);
  setFmtValue('inst-cash', cash, 'money');
  setFmtValue('inst-down', down, 'money');
  setProfitUnit('amount');
  if (storeKind === 'monthly') {
    document.getElementById('inst-monthly-base').value = basis;
    setFmtValue('inst-monthly-rate', storeValue, 'rate');
  } else {
    setFmtValue('inst-store-value', storeValue, 'money');
  }
  setFmtValue('inst-store-n', n, 'count');
  updateStoreDerived();
  calcInstallment();
  announcePresetResult('inst');
}

// For loans whose installment is known but whose rate is not.
function openLoanByPayment() {
  selectLoanEntry('payment');
}

function loadLoanPreset(amount, rate, n, type, grace = 0, graceType = 'accumulate') {
  setFmtValue('loan-amount', amount, 'money');
  setLoanRateFromAnnual(String(rate), loanRatePeriod);
  setFmtValue('loan-n', n, 'count');
  setLoanType(type);
  const panel = document.getElementById('grace-panel');
  const hasGrace = grace > 0;
  if (panel.classList.contains('open') !== hasGrace) toggleGrace();
  if (hasGrace) {
    setFmtValue('loan-grace', grace, 'count');
    setSelectIfValid('loan-grace-type', graceType);
  }
  calcLoan();
  announcePresetResult('loan');
}

// ── Validation helpers ───────────────────────────────────────────────────
function showFormError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg; el.classList.add('show');
  const fieldId = errorField(id === 'inst-error' ? 'inst' : 'loan');
  const input = document.getElementById(fieldId);
  if (!input) return;
  input.classList.add('invalid'); input.setAttribute('aria-invalid', 'true');
  const error = document.createElement('p'); error.className = 'inline-field-error';
  error.id = fieldId + '-field-error';
  // The full alert is below the fields. Keep these inline hints to one line
  // so an invalid quote does not move the rest of the form.
  const hints = {
    'inst-cash': 'عدد بزرگ‌تر از صفر وارد کن.',
    'inst-store-n': '۱ تا ۳۶۰ ماه کامل',
    'inst-monthly-rate': v('inst-monthly-rate') >= 0 ? 'مقدار را بررسی کن.' : 'صفر یا بیشتر وارد کن.'
  };
  error.textContent = hints[fieldId] || msg;
  input.after(error);
  input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
  if (!restoringState) { input.focus({ preventScroll: true }); input.scrollIntoView({ block: 'center', behavior: preferredScrollBehavior() }); }
}
function clearFormError(id) {
  const el = document.getElementById(id);
  el.textContent = ''; el.classList.remove('show');
  const panel = document.getElementById(id === 'inst-error' ? 'panel-installment' : 'panel-loan');
  panel.querySelectorAll('.inline-field-error').forEach(error => error.remove());
  panel.querySelectorAll('[aria-invalid="true"]').forEach(input => {
    input.classList.remove('invalid'); input.removeAttribute('aria-invalid');
    const descriptions = (input.getAttribute('aria-describedby') || '').split(' ').filter(value => value && !value.endsWith('-field-error'));
    if (descriptions.length) input.setAttribute('aria-describedby', descriptions.join(' '));
    else input.removeAttribute('aria-describedby');
  });
}

// ── Panel 1: Installment ─────────────────────────────────────────────────
function calcInstallment() {
  resetInstallmentResult();
  clearFormError('inst-error');
  if (!validateRequired('inst')) return;
  const cash = v('inst-cash');
  const down = v('inst-down');
  const res = calc.installment({
    cash,
    down,
    mode: instEntryMode === 'store' ? 'store' : (instVariableMode ? 'variable' : 'payment'),
    payment: v('inst-payment'),
    n: v('inst-n'),
    ...storeQuote(),
    varPayments: parseVarPayments(),
    firstPaymentNow: instFirstPaymentNow,
    kind: instKind
  });
  if (res.error) {
    showFormError('inst-error', res.error);
    return;
  }
  const { n, payment, ear, totalPaid, extra, pct, financedAmount, summaryLead } = res;

  document.getElementById('inst-r-cash').textContent      = fmt(cash);
  document.getElementById('inst-r-down').textContent      = fmt(down);
  document.getElementById('inst-r-principal').textContent = fmt(financedAmount);
  document.getElementById('inst-r-payment-row').style.display = instVariableMode ? 'none' : '';
  document.getElementById('inst-r-payment').textContent   = instVariableMode ? 'نامساوی' : fmt(payment);
  document.getElementById('inst-r-n').textContent         = toPersian(n) + ' ماه';
  document.getElementById('inst-r-first-payment').textContent =
    instFirstPaymentNow ? 'همین امروز' : 'یک ماه بعد';
  document.getElementById('inst-r-total').textContent     = fmt(totalPaid);
  document.getElementById('inst-r-extra').textContent     = fmt(extra);
  document.getElementById('inst-r-pct').textContent       = fmtPct(pct);
  document.getElementById('inst-r-monthly').textContent   = fmtPct(monthlyFromAnnualEffective(ear));
  document.getElementById('inst-r-apr').textContent       = fmtPct(ear);

  renderSummary('inst', ear, summaryLead);
  let verdict = verdictText(ear);
  if (financedAmount < cash * 0.3) {
    verdict += `<br><br><em style="font-size:0.82rem;color:var(--muted)">توجه: بعد از پرداخت‌های امروز، فقط ${fmt(financedAmount)} عملاً تأمین مالی می‌شود. نرخ مؤثر سالانه روی همین مبلغ محاسبه می‌شود — به همین دلیل ممکن است عدد بالا به نظر برسد، حتی اگر کل اضافه‌پرداخت کم باشد.</em>`;
  }
  document.getElementById('inst-verdict').innerHTML = verdict;
  document.getElementById('inst-result').classList.add('show');
  receiptStates.inst = buildStateParams('inst').toString();
  if (window.updateReceipt) updateReceipt('inst');
  if (window.revealCalculatedResult) revealCalculatedResult('inst');
  trackEvent('calculator_result', {
    calculator_type: instEntryMode === 'store'
      ? 'installment_store_summary'
      : (instVariableMode ? 'installment_variable' : 'installment_equal'),
    installment_count: Math.round(n),
    installment_kind: instKind,
    has_down_payment: down > 0,
    first_payment_timing: instFirstPaymentNow ? 'now' : 'next_month'
  });
}

// ── Panel 2: Bank Loan ───────────────────────────────────────────────────
// Render only when the user expands the table. A shared receipt can span 360 months.
function prepareLoanSchedule(input, result) {
  const panel = document.getElementById('loan-schedule');
  const body = document.getElementById('loan-schedule-body');
  body.replaceChildren();
  panel.open = false;
  panel.hidden = false;
  const method = input.loanType === 'on-balance' ? 'ماندهٔ بدهی' : 'اصل وام';
  const deferred = input.grace > 0 && input.graceType === 'accumulate' && input.rateAnn > 0;
  document.getElementById('loan-schedule-note').textContent =
    'مبنای سود، ' + method + ' است. ' +
    (deferred ? 'در دورهٔ تنفس سود به بدهی اضافه می‌شود. عدد منفی در ستون کاهش بدهی، افزایش بدهی را نشان می‌دهد.' :
      'کاهش بدهی برابر با مبلغ پرداختی منهای سود همان ماه است.');
  panel.ontoggle = () => {
    if (!panel.open || body.childElementCount) return;
    const schedule = calc.loanSchedule(input, result);
    if (!schedule.length) {
      document.getElementById('loan-schedule-note').textContent = 'نمایش جدول با این اعداد امکان‌پذیر نیست.';
      return;
    }
    const money = new Intl.NumberFormat('fa-IR', {maximumFractionDigits:0});
    const rows = document.createDocumentFragment();
    for (const month of schedule) {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = toPersian(month.month);
      row.append(heading);
      for (const key of ['payment', 'interest', 'principal', 'balance']) {
        const cell = document.createElement('td');
        cell.textContent = money.format(Math.round(month[key]) || 0);
        row.append(cell);
      }
      rows.append(row);
    }
    body.append(rows);
    panel.querySelector('.loan-schedule-scroll').scrollTop = 0;
  };
}

function calcLoan() {
  resetLoanResult();
  clearFormError('loan-error');
  if (!validateRequired('loan')) return;
  const amount     = v('loan-amount');
  const rateAnn    = parseNumberInput(loanAnnualRateParam());
  const graceOpen  = document.getElementById('grace-panel').classList.contains('open');
  const grace      = graceOpen ? v('loan-grace') : 0;
  const loanType   = document.getElementById('loan-type').value;
  const graceType  = document.getElementById('loan-grace-type').value;
  const n          = v('loan-n');
  const input = { amount, rateAnn, n, loanType, grace, graceType, ratePeriod: loanRatePeriod };
  const res = calc.loan(input);
  if (res.error) {
    showFormError('loan-error', res.error);
    return;
  }
  const { payment, gracePmt, ear, totalPaid, extra, summaryLead } = res;

  // ── Render ───────────────────────────────────────────────────────────────
  const graceRow        = document.getElementById('loan-r-grace-row');
  const gracePmtRow     = document.getElementById('loan-r-grace-payment-row');

  if (grace > 0) {
    graceRow.style.display     = '';
    document.getElementById('loan-r-grace-label').textContent =
      graceType === 'accumulate' ? 'دوره تنفس (سود انباشته)' : 'دوره تنفس (فقط سود)';
    document.getElementById('loan-r-grace').textContent =
      toPersian(grace) + ' ماه';
    gracePmtRow.style.display  = graceType === 'interest-only' ? '' : 'none';
    document.getElementById('loan-r-grace-payment').textContent =
      graceType === 'interest-only' ? fmt(gracePmt) + ' / ماه' : '—';
  } else {
    graceRow.style.display     = 'none';
    gracePmtRow.style.display  = 'none';
  }

  const pmtLabel = document.querySelector('#loan-r-payment').previousElementSibling;
  pmtLabel.textContent = grace > 0 ? 'مبلغ هر قسط (پس از تنفس)' : 'مبلغ هر قسط';

  document.getElementById('loan-r-amount').textContent  = fmt(amount);
  document.getElementById('loan-r-payment').textContent = fmt(payment);
  document.getElementById('loan-r-total').textContent   = fmt(totalPaid);
  document.getElementById('loan-r-extra').textContent   = fmt(extra);
  document.getElementById('loan-r-monthly').textContent = fmtPct(monthlyFromAnnualEffective(ear));
  document.getElementById('loan-r-apr').textContent     = fmtPct(ear);
  prepareLoanSchedule(input, res);
  renderSummary('loan', ear, summaryLead);
  document.getElementById('loan-verdict').innerHTML     = verdictText(ear);
  document.getElementById('loan-result').classList.add('show');
  receiptStates.loan = buildStateParams('loan').toString();
  if (window.updateReceipt) updateReceipt('loan');
  if (window.revealCalculatedResult) revealCalculatedResult('loan');
  trackEvent('calculator_result', {
    calculator_type: 'loan',
    loan_type: loanType,
    term_months: Math.round(n),
    has_grace_period: grace > 0
  });
}

// ── Shareable URL state ──────────────────────────────────────────────────
function rawNum(id) {
  return normalizeNumberInput(document.getElementById(id).value);
}

function setSelectIfValid(id, value) {
  const el = document.getElementById(id);
  if ([...el.options].some(o => o.value === value)) el.value = value;
}

function buildStateParams(prefix) {
  const p = new URLSearchParams();
  const landingPage = new URLSearchParams(location.search).get('page');
  if (landingPage) p.set('page', landingPage);
  const active = document.querySelector('.panel.active');
  if (!prefix && (active?.id === 'panel-tools' || (active?.id === 'panel-articles' && lastCalculatorTab === 'tools'))) {
    p.set('tab', active.id === 'panel-articles' ? 'articles' : 'tools');
    if (active.id === 'panel-articles') p.set('calc', 'tools');
    p.set('tool', document.getElementById('tool-return').hidden ? 'compound' : 'return');
    if (typeof moreToolsState === 'function') moreToolsState(p);
    return p;
  }
  const isArticles = !prefix && active && active.id === 'panel-articles';
  prefix = prefix || (lastCalculatorTab === 'loan' ? 'loan' : 'inst');
  const put = (key, value) => { if (value !== '') p.set(key, value); };
  if (prefix === 'loan') {
    p.set('tab', 'loan');
    put('amount', rawNum('loan-amount')); put('rate', loanAnnualRateParam()); put('term', rawNum('loan-n'));
    if (loanRatePeriod === 'monthly') p.set('rateUnit', 'monthly');
    p.set('type', document.getElementById('loan-type').value);
    if (document.getElementById('grace-panel').classList.contains('open')) {
      put('grace', rawNum('loan-grace')); p.set('gtype', document.getElementById('loan-grace-type').value);
    }
  } else {
    if (instKind === 'loan') p.set('inst', 'loan');
    put('cash', rawNum('inst-cash'));
    if (instEntryMode === 'store') {
      const kind = document.getElementById('inst-store-kind').value;
      p.set('mode', 'store'); p.set('kind', kind);
      if (kind === 'monthly') {
        p.set('basis', document.getElementById('inst-monthly-base').value);
        put('mr', rawNum('inst-monthly-rate'));
      } else {
        if (profitIsPercent()) p.set('su', 'percent');
        put('sv', rawNum(profitIsPercent() ? 'inst-profit-rate' : 'inst-store-value'));
      }
      put('sn', rawNum('inst-store-n'));
    } else if (instVariableMode) {
      p.set('mode', 'variable');
      const payments = parseVarPayments();
      if (payments.length && payments.every(value => isFinite(value))) p.set('var', payments.join(','));
    } else {
      put('pmt', rawNum('inst-payment')); put('n', rawNum('inst-n'));
    }
    if (instFirstPaymentNow) p.set('first', 'now');
    if (document.getElementById('inst-down-panel').classList.contains('open')) put('down', rawNum('inst-down') || '0');
  }
  if (isArticles && articleFromHash()) p.set('article', articleFromHash().id);
  if (isArticles) { if (prefix === 'loan') p.set('calc', 'loan'); p.set('tab', 'articles'); }
  return p;
}

function syncUrl() {
  const query = buildStateParams().toString();
  const url = location.pathname + (query ? '?' + query : '') + location.hash;
  if (url !== location.pathname + location.search + location.hash) {
    history.replaceState(null, '', url);
  }
}

function restoreFromUrl() {
  const p = new URLSearchParams(location.search);
  const example = new URLSearchParams(document.body.dataset.preset || '');
  if (!['tab', 'cash', 'amount', 'inst', 'tool', 'calc', 'article'].some(key => p.has(key))) {
    for (const key of ['tab', 'inst', 'tool', 'type', 'grace', 'gtype']) {
      if (!p.has(key) && example.has(key)) p.set(key, example.get(key));
    }
  }
  if (!p.toString()) return;
  restoringState = true;
  const fill = (key, id, fmtType) => { if (p.get(key)) setFmtValue(id, p.get(key), fmtType); };

  setInstallmentKind(p.get('inst'));
  const mode = p.get('mode');
  setInstallmentEntryMode(mode === 'store' ? 'store' : 'payment');
  if (mode === 'variable') toggleVariable();
  setFirstPaymentTiming(p.get('first') === 'now');
  setInstallmentDownVisibility(p.has('down'));
  if (p.get('kind')) setStoreKind(p.get('kind'));
  fill('cash', 'inst-cash', 'money');
  fill('down', 'inst-down', 'money');
  fill('pmt', 'inst-payment', 'money');
  fill('n', 'inst-n', 'count');
  setProfitUnit(p.get('su'));
  if (p.get('kind') === 'monthly') {
    document.getElementById('inst-monthly-base').value = p.get('basis') === 'cash' ? 'cash' : 'financed';
    fill('mr', 'inst-monthly-rate', 'rate');
  } else {
    fill(profitIsPercent() && p.has('pv') ? 'pv' : 'sv', profitIsPercent() ? 'inst-profit-rate' : 'inst-store-value', profitIsPercent() ? 'rate' : 'money');
  }
  fill('sn', 'inst-store-n', 'count');
  if (p.get('var')) {
    document.getElementById('inst-payments-var').value = formatPaymentLines(p.get('var').split(',').join('\n'));
    updateVarCounter();
  }
  updateStoreDerived();

  fill('amount', 'loan-amount', 'money');
  if (p.has('rate') || p.get('rateUnit') === 'monthly') {
    setLoanRateFromAnnual(p.get('rate') || '', p.get('rateUnit'));
  }
  fill('term', 'loan-n', 'count');
  if (p.get('type')) setLoanType(p.get('type'));
  if (p.has('grace')) {
    if (!document.getElementById('grace-panel').classList.contains('open')) toggleGrace();
    fill('grace', 'loan-grace', 'count');
    setSelectIfValid('loan-grace-type', p.get('gtype'));
  }

  if (p.get('calc') === 'loan') lastCalculatorTab = 'loan';
  if (p.get('calc') === 'tools') lastCalculatorTab = 'tools';
  if (p.get('tool') === 'return') selectMoreTool('return');
  if (['loan', 'articles', 'tools'].includes(p.get('tab'))) switchTab(p.get('tab'));
  if (p.get('tab') === 'tools' && typeof restoreMoreTools === 'function') restoreMoreTools(p);

  // Calculate shared results without moving focus during restoration.
  if (p.get('shared') === '1' && p.get('cash') && p.get('tab') !== 'loan') calcInstallment();
  if (p.get('shared') === '1' && p.get('amount') && p.get('tab') === 'loan') calcLoan();
  restoringState = false;
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-reference-effective]').forEach(el => { el.textContent = fmtPct(calc.COMPARISON_BENCHMARK.effectiveAnnual); });
  document.querySelectorAll('[data-reference-nominal]').forEach(el => { el.textContent = fmtPct(calc.COMPARISON_BENCHMARK.nominalAnnual); });
  initArticlePreviews();
  const articleRequested = articleFromHash();
  restoreFromUrl();
  if (articleRequested) openArticle(articleRequested);
  // Inline onclick handlers run before these bubble up, so the URL sees the updated state.
  ['input', 'change', 'click'].forEach(type => document.addEventListener(type, syncUrl));
});
