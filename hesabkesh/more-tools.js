import {compound, investmentReturn, investmentSteps} from './investment-math.js?v=8df00005bd';
import {solarDate, parseSolarDate, englishDigits} from './tools-dates.js?v=e771544ba7';
import calc from './calc.js?v=567a4cd994';
import {persianDigits, formatNumberInput} from './number-display.js?v=7a03725f37';
const $ = id => document.getElementById(id);
const number = input => calc.parseNumberInput(input.value);
const moneyFormat = new Intl.NumberFormat('fa-IR', {maximumFractionDigits:0});
const money = value => moneyFormat.format(value)+' تومان';
const percent = value => {
  const rate = Math.abs(value * 100) < 0.05 ? 0 : value * 100;
  return new Intl.NumberFormat('fa-IR', {maximumFractionDigits:1, minimumFractionDigits:1, notation:Math.abs(rate) >= 1e7 ? 'scientific' : 'standard'}).format(rate)+'٪';
};
const setText = (id,value) => { $(id).textContent = value; };
let compoundMode = 'percent';
let nextDepositId = 0;
let restoring = false;

window.selectMoreTool = name => {
  for (const tool of ['compound','return']) {
    const active = name === tool;
    $('tool-'+tool).hidden = !active;
    const button = $('tool-tab-'+tool);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    button.classList.toggle('active',active);
  }
};
window.setCompoundMode = mode => {
  if (mode === compoundMode) return;
  const principal = number($('compound-principal'));
  const previous = number($('compound-yield'));
  if (principal > 0 && Number.isFinite(previous)) {
    const converted = mode === 'amount' ? principal * previous / 100 : previous / principal * 100;
    $('compound-yield').value = formatNumberInput(String(Number(converted.toFixed(8))), mode === 'amount' ? 'money' : 'rate');
  } else if (Number.isFinite(previous) && previous !== 0) {
    $('compound-yield').value = '';
  }
  compoundMode = mode;
  $('compound-mode-percent').setAttribute('aria-pressed',String(mode === 'percent'));
  $('compound-mode-amount').setAttribute('aria-pressed',String(mode === 'amount'));
  $('compound-mode-percent').classList.toggle('active',mode === 'percent');
  $('compound-mode-amount').classList.toggle('active',mode === 'amount');
  $('compound-yield-label').textContent = mode === 'amount' ? 'مبلغ سود ماه اول (تومان)' : 'نرخ سود ماهانه (٪)';
  $('compound-yield').placeholder = mode === 'amount' ? 'مثلاً ۲٬۰۰۰٬۰۰۰' : 'مثلاً ۲';
  invalidate('compound');
};
function renderReturnReference(prefix, annualRate) {
  const profile = calc.benchmarkProfile(annualRate * 100, 'return');
  const badge = $(prefix+'-badge');
  badge.textContent = profile.title;
  badge.className = 'verdict-title ' + profile.tone;
}
function renderInvestmentChart(id, principal, finalValue) {
  const chart = $(id+'-chart');
  const loss = finalValue < principal;
  const base = loss ? finalValue : principal;
  const change = Math.abs(finalValue - principal);
  const total = base + change;
  chart.querySelector('.receipt-principal').style.width = (total > 0 ? base / total * 100 : 100)+'%';
  const extra = chart.querySelector('.receipt-extra');
  extra.style.width = (total > 0 ? change / total * 100 : 0)+'%';
  extra.hidden = change === 0;
  const baseLabel = loss ? 'ارزش باقی‌مانده' : 'اصل سرمایه';
  const changeLabel = loss ? 'زیان' : 'سود';
  chart.querySelector('.chart-base-label').textContent = baseLabel;
  chart.querySelector('.chart-profit-label').textContent = changeLabel;
  chart.setAttribute('aria-label',baseLabel+': '+money(base)+'، '+changeLabel+': '+money(change));
}
function renderMoneyHeadline(value) {
  const amount = document.createElement('span');
  amount.textContent = money(value).replace(/\s*تومان$/, '');
  const currency = document.createElement('span');
  currency.className = 'receipt-currency'; currency.textContent = ' تومان';
  $('compound-final').replaceChildren(amount, currency);
}
function invalidate(prefix) {
  $(prefix+'-result').hidden = true;
  $(prefix+'-placeholder').hidden = false;
  $(prefix+'-error').classList.remove('show');
  $(prefix+'-error').textContent = '';
  $(prefix+'-form').querySelectorAll('[aria-invalid]').forEach(field => {
    field.removeAttribute('aria-invalid');
    const descriptions = (field.getAttribute('aria-describedby') || '').split(' ').filter(id => id && id !== prefix+'-error');
    if (descriptions.length) field.setAttribute('aria-describedby', descriptions.join(' '));
    else field.removeAttribute('aria-describedby');
  });
}
function showResult(prefix) {
  $(prefix+'-placeholder').hidden = true;
  const result = $(prefix+'-result');
  result.hidden = false;
  if (restoring) return;
  result.focus({preventScroll:true});
  if (matchMedia('(max-width:680px)').matches || result.getBoundingClientRect().top < 0) result.scrollIntoView({block:'start',behavior:preferredScrollBehavior()});
}
function showError(prefix,error) {
  invalidate(prefix);
  const box = $(prefix+'-error');
  box.textContent = error.message;
  box.classList.add('show');
  if (error.field) {
    error.field.setAttribute('aria-invalid','true');
    const descriptions = new Set((error.field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
    descriptions.add(prefix+'-error');
    error.field.setAttribute('aria-describedby',[...descriptions].join(' '));
    error.field.focus();
  } else {
    box.tabIndex = -1; box.focus();
  }
}
function readRequired(id,label) {
  const field = $(id), value = number(field);
  if (!Number.isFinite(value)) throw Object.assign(new Error(label+' را وارد کن.'),{field});
  return value;
}
function requireCondition(id, condition, message) {
  if (!condition) throw Object.assign(new Error(message), {field:$(id)});
}
function dateValue(field,label) {
  const value = parseSolarDate(field.value);
  if (!Number.isFinite(value)) throw Object.assign(new Error(label+' معتبر نیست؛ تاریخ شمسی را مثل ۱۴۰۴/۰۸/۰۳ وارد کن.'),{field});
  return value;
}
function todaySolar() {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return persianDigits(p.year+'/'+p.month+'/'+p.day);
}
const isWithdrawal = row => row.querySelector('.flow-type').value === 'withdrawal';
const flowName = row => isWithdrawal(row) ? 'برداشت' : 'واریز';
function refreshDepositLabels() {
  const rows = [...$('investment-deposits').children];
  const counts = {واریز:0, برداشت:0};
  rows.forEach(row => {
    const name = flowName(row);
    const label = name+' '+calc.toPersian(++counts[name]);
    row.dataset.label = label;
    row.dataset.kind = name === 'برداشت' ? 'withdrawal' : 'deposit';
    row.querySelector('strong').textContent = label;
    row.querySelector('.flow-date-label').textContent = 'تاریخ '+name+' ';
    row.querySelector('.flow-amount-label').textContent = 'مبلغ '+name+' ';
    row.querySelector('.flow-type').setAttribute('aria-label','نوع '+label);
    const remove = row.querySelector('.deposit-remove');
    remove.hidden = rows.length === 1;
    remove.setAttribute('aria-label','حذف '+label);
  });
}
function addDeposit(date='',amount='',withdrawal=false) {
  const id = ++nextDepositId;
  const row = document.createElement('div');
  row.className = 'investment-deposit';
  row.innerHTML = `<div class="deposit-heading"><strong></strong><select class="flow-type"><option value="deposit">واریز</option><option value="withdrawal">برداشت</option></select><button class="deposit-remove" type="button">حذف</button></div><div class="row-2"><div class="field"><label for="deposit-date-${id}"><span class="flow-date-label">تاریخ واریز </span><span class="hint">(شمسی)</span></label><input id="deposit-date-${id}" class="deposit-date" type="text" dir="ltr" inputmode="numeric" placeholder="۱۴۰۴/۰۸/۰۳" aria-describedby="investment-dates-help" autocomplete="off" required></div><div class="field"><label for="deposit-amount-${id}"><span class="flow-amount-label">مبلغ واریز </span><span class="hint">(تومان)</span></label><input id="deposit-amount-${id}" class="deposit-amount" type="text" inputmode="numeric" placeholder="مثلاً ۵۰٬۰۰۰٬۰۰۰" autocomplete="off" required></div></div>`;
  row.querySelector('.deposit-date').value = formatNumberInput(date, 'date');
  row.querySelector('.deposit-amount').value = formatNumberInput(amount, 'money');
  row.querySelector('.flow-type').value = withdrawal ? 'withdrawal' : 'deposit';
  row.querySelector('.flow-type').addEventListener('change', refreshDepositLabels);
  row.querySelector('.deposit-remove').addEventListener('click',() => {
    if ($('investment-deposits').children.length <= 1) return;
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove(); refreshDepositLabels(); invalidate('return');
    next.querySelector('input').focus();
  });
  $('investment-deposits').append(row);
  refreshDepositLabels();
  return row;
}
$('investment-add').addEventListener('click',() => {
  const row = addDeposit(); invalidate('return'); row.querySelector('input').focus();
});
$('investment-add-withdrawal').addEventListener('click',() => {
  const row = addDeposit('','',true); invalidate('return'); row.querySelector('input').focus();
});
for (const prefix of ['compound','return']) {
  $(prefix+'-form').addEventListener('input',() => invalidate(prefix));
  $(prefix+'-form').addEventListener('change',() => invalidate(prefix));
  $(prefix+'-form').addEventListener('reset',event => {
    event.preventDefault();
    if (prefix === 'compound') {
      ['compound-principal','compound-yield','compound-months','compound-monthly'].forEach(id => { $(id).value=''; });
      setCompoundMode('percent');
      syncUrl();
    } else {
      $('investment-deposits').replaceChildren(); addDeposit();
      $('investment-final-date').value = todaySolar(); $('investment-final-value').value = '';
    }
    invalidate(prefix);
  });
}
$('compound-form').addEventListener('submit',event => {
  event.preventDefault(); invalidate('compound');
  try {
    const principal = readRequired('compound-principal','سرمایهٔ اولیه');
    const yieldLabel = compoundMode === 'amount' ? 'مبلغ سود ماه اول' : 'نرخ سود ماهانه';
    const inputYield = readRequired('compound-yield',yieldLabel);
    const months = readRequired('compound-months','مدت سرمایه‌گذاری');
    const monthlyContribution = $('compound-monthly').value.trim() ? number($('compound-monthly')) : 0;
    requireCondition('compound-monthly', Number.isFinite(monthlyContribution) && monthlyContribution >= 0, 'واریز ماهانه باید عددی برابر با صفر یا بیشتر باشد.');
    requireCondition('compound-principal', principal >= 0, 'سرمایهٔ اولیه باید صفر یا بیشتر باشد.');
    requireCondition('compound-principal', principal > 0 || monthlyContribution > 0, 'سرمایهٔ اولیه یا واریز ماهانه باید بیشتر از صفر باشد.');
    requireCondition('compound-principal', principal > 0 || compoundMode === 'percent', 'وقتی سرمایهٔ اولیه صفر است، «نرخ سود ماهانه» را انتخاب کن.');
    requireCondition('compound-principal', principal <= Number.MAX_SAFE_INTEGER, 'سرمایهٔ اولیه برای محاسبهٔ دقیق بیش از حد بزرگ است.');
    requireCondition('compound-yield', inputYield >= 0, yieldLabel+' باید صفر یا بیشتر باشد.');
    requireCondition('compound-months', Number.isInteger(months) && months >= 1 && months <= 1200, 'مدت را به تعداد ماه کامل، بین ۱ تا ۱۲۰۰ وارد کن.');
    const totalContributed = principal + monthlyContribution * months;
    requireCondition('compound-monthly', totalContributed <= Number.MAX_SAFE_INTEGER, 'مجموع واریزها برای محاسبهٔ دقیق بیش از حد بزرگ است.');
    const monthlyRate = compoundMode === 'amount' ? inputYield / principal : inputYield / 100;
    const result = compound({principal,monthlyRate,months,monthlyContribution});
    renderMoneyHeadline(result.finalValue); setText('compound-base',money(principal));
    $('compound-monthly-row').hidden = $('compound-total-row').hidden = monthlyContribution === 0;
    setText('compound-monthly-total',money(monthlyContribution * months));
    setText('compound-total',money(totalContributed));
    renderInvestmentChart('compound',totalContributed,result.finalValue);
    renderReturnReference('compound', result.annualRate);
    setText('compound-profit',money(result.profit)); setText('compound-simple',money(result.simpleValue));
    setText('compound-extra',money(result.compoundExtra));
    setText('compound-annual',percent(result.annualRate));
    showResult('compound');
  } catch(error) { showError('compound',error); }
});
$('return-form').addEventListener('submit',event => {
  event.preventDefault(); invalidate('return');
  try {
    const finalDate = dateValue($('investment-final-date'),'تاریخ ارزش‌گذاری');
    const finalValue = readRequired('investment-final-value','ارزش نهایی دارایی');
    requireCondition('investment-final-value', finalValue >= 0, 'ارزش نهایی دارایی باید صفر یا بیشتر باشد.');
    requireCondition('investment-final-value', finalValue <= Number.MAX_SAFE_INTEGER, 'ارزش نهایی برای محاسبهٔ دقیق بیش از حد بزرگ است.');
    const deposits = [...$('investment-deposits').children].map(row => {
      const label = row.dataset.label, withdrawal = isWithdrawal(row);
      const date = dateValue(row.querySelector('.deposit-date'),'تاریخ '+label);
      if (date > finalDate) throw Object.assign(new Error('تاریخ '+label+' نمی‌تواند بعد از تاریخ ارزش‌گذاری باشد.'), {field:row.querySelector('.deposit-date')});
      const field = row.querySelector('.deposit-amount');
      const amount = number(field);
      if (!Number.isFinite(amount) || amount <= 0) throw Object.assign(new Error('مبلغ '+label+' باید بیشتر از صفر باشد.'),{field});
      if (amount > Number.MAX_SAFE_INTEGER) throw Object.assign(new Error('مبلغ '+label+' برای محاسبهٔ دقیق بیش از حد بزرگ است.'), {field});
      return withdrawal ? {date,amount,withdrawal} : {date,amount};
    });
    const result = investmentReturn({deposits,finalDate,finalValue});
    // Money already taken out counts toward the outcome, alongside what is left.
    renderInvestmentChart('investment',result.total,finalValue + result.withdrawn);
    $('investment-withdrawn-row').hidden = !result.withdrawn;
    setText('investment-withdrawn',money(result.withdrawn));
    setText('investment-final',money(finalValue)); setText('investment-profit',money(result.profit));
    const period = 'از اولین واریز تا ارزش‌گذاری '+calc.toPersian(result.days)+' روز گذشته است.';
    // Withdrawals can leave no fitting annual rate, or several. The total profit
    // still holds, but no rate, reference comparison or breakdown is shown.
    const noRate = result.annualRate === null;
    for (const id of ['investment-growth-row','investment-steps']) $(id).hidden = noRate;
    // A balance that dips below zero flips what a higher rate means, so the
    // reference tag and comparison are left out there too.
    for (const id of ['investment-rate-summary','investment-reference-row']) $(id).hidden = noRate || result.negativeBalance;
    setText('investment-total',money(result.total));
    if (noRate) {
      setText('investment-headline-label','سود یا زیان کل دوره');
      setText('investment-annual',percent(result.totalReturn));
      setText('investment-summary',period+(result.rateIssue === 'multiple'
        ? ' با این واریزها و برداشت‌ها بیش از یک نرخ بازده سالانه با عددها جور درمی‌آید، پس بازده سالانهٔ یکتایی وجود ندارد و فقط سود یا زیان کل گزارش می‌شود.'
        : ' با این واریزها، برداشت‌ها و ارزش نهایی هیچ نرخ بازده سالانه‌ای با عددها جور درنمی‌آید، پس فقط سود یا زیان کل گزارش می‌شود؛ تاریخ‌ها و مبلغ‌ها را هم بررسی کن.'));
      showResult('return');
      return;
    }
    // When the money was invested for less than a year on average, annualizing
    // extrapolates a short result (GIPS forbids it for sub-year periods), so the
    // period return leads and the annualized rate is shown as a what-if.
    const short = result.weightedDays < 365;
    setText('investment-headline-label', short ? 'سود یا زیان کل دوره' : 'بازده مؤثر سالانه');
    setText('investment-annual', percent(short ? result.totalReturn : result.annualRate));
    setText('investment-growth-label', short ? 'بازده سالانه (اگر همین سرعت یک سال کامل ادامه پیدا کند)' : 'درصد سود یا زیان کل دوره');
    setText('investment-growth', percent(short ? result.annualRate : result.totalReturn));
    renderReturnReference('investment', result.annualRate);
    if (short) $('investment-badge').textContent = 'بازده سالانه '+$('investment-badge').textContent;
    const reason = result.days < 365 ? 'چون دوره کمتر از یک سال است' : 'چون پول تو به‌طور میانگین کمتر از یک سال در سرمایه‌گذاری بوده';
    const annualized = short ? ' '+reason+'، سود واقعی همین دوره نشان داده شده؛ بازده سالانه فقط برای مقایسه با نرخ‌های سالانه است.' : '';
    const borrowed = result.negativeBalance ? ' با این نرخ، بعد از بعضی برداشت‌ها بیشتر از موجودی برداشته شده؛ یعنی در آن مدت عملاً از این سرمایه‌گذاری قرض گرفته‌ای. برای همین نرخ بالاتر لزوماً بهتر نیست و این بازده با نرخ مرجع مقایسه نمی‌شود.' : '';
    setText('investment-summary',period+annualized+borrowed);
    const steps = investmentSteps({deposits,finalDate,finalValue,annualRate:result.annualRate,referenceRate:calc.COMPARISON_BENCHMARK.effectiveAnnual/100});
    setText('investment-reference', money(steps.referenceValue));
    renderInvestmentSteps(steps, result, finalValue);
    showResult('return');
  } catch(error) { showError('return',error); }
});
function renderInvestmentSteps(steps, result, finalValue) {
  const plain = value => moneyFormat.format(value);
  const factor = value => new Intl.NumberFormat('fa-IR',{maximumFractionDigits:3,minimumFractionDigits:3}).format(value);
  const cell = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
  setText('investment-steps-rate', percent(result.annualRate));
  setText('investment-steps-base', factor(1 + result.annualRate));
  $('investment-steps-withdrawal-note').hidden = !steps.rows.some(row => row.withdrawal);
  $('investment-steps-rows').replaceChildren(...steps.rows.map(row => {
    const tr = document.createElement('tr');
    if (row.withdrawal) tr.className = 'steps-withdrawal';
    tr.append(cell('td',persianDigits(solarDate(row.date))+(row.withdrawal ? ' (برداشت)' : '')), cell('td',plain(row.amount)), cell('td',calc.toPersian(row.days)), cell('td',factor(row.factor)), cell('td',plain(row.value)));
    return tr;
  }));
  setText('investment-steps-sum', plain(steps.rows.reduce((sum,row) => sum + row.value, 0)));
  setText('investment-steps-target', money(finalValue));
  const verdict = {higher:'کمتر از ارزش واقعی؛ نرخ باید بیشتر باشد', lower:'بیشتر از ارزش واقعی؛ نرخ باید کمتر باشد', below:'کمتر از ارزش واقعی', above:'بیشتر از ارزش واقعی'};
  $('investment-steps-trials').replaceChildren(...steps.trials.map(trial => {
    const tr = document.createElement('tr');
    if (trial.solution) tr.className = 'steps-solution';
    tr.append(cell('td',percent(trial.rate)), cell('td',plain(trial.value)), cell('td',trial.solution ? 'برابر با ارزش واقعی ✓' : verdict[trial.direction]));
    return tr;
  }));
  const average = Math.round(steps.weightedDays);
  setText('investment-steps-average', average < steps.days
    ? 'از اولین واریز '+calc.toPersian(steps.days)+' روز گذشته، اما با در نظر گرفتن مبلغ هر واریز، پول تو به‌طور میانگین فقط حدود '+calc.toPersian(average)+' روز در سرمایه‌گذاری بوده است. برای همین نمی‌شود سود کل را ساده روی کل دوره پخش کرد.'
    : '');
}
// Shareable links: the active tool's inputs live in the query string, so a copied
// URL reopens the same form; shared=1 also recalculates it.
const rawDate = field => englishDigits(field.value.trim()).replace(/\//g, '-').replace(/[^0-9-]/g, '');
const rawAmount = field => { const value = number(field); return Number.isFinite(value) ? String(value) : ''; };
window.moreToolsState = params => {
  const put = (key, value) => { if (value) params.set(key, value); };
  if ($('tool-return').hidden) {
    put('principal', rawAmount($('compound-principal')));
    put('monthly', rawAmount($('compound-monthly')));
    put('yield', rawAmount($('compound-yield')));
    if (compoundMode === 'amount') params.set('ymode', 'amount');
    put('months', rawAmount($('compound-months')));
    return;
  }
  for (const row of $('investment-deposits').children) {
    const date = rawDate(row.querySelector('.deposit-date')), amount = rawAmount(row.querySelector('.deposit-amount'));
    if (date || amount) params.append('dep', date+'_'+(isWithdrawal(row) ? '-' : '')+amount);
  }
  put('end', rawDate($('investment-final-date')));
  put('value', rawAmount($('investment-final-value')));
};
window.restoreMoreTools = params => {
  const fill = (id, key, kind) => { if (params.get(key)) $(id).value = formatNumberInput(params.get(key), kind); };
  restoring = true;
  try {
    if (params.get('tool') === 'return') {
      const deposits = params.getAll('dep').map(value => value.split('_'));
      if (deposits.length) {
        $('investment-deposits').replaceChildren();
        // A leading minus on the amount marks a withdrawal.
        for (const [date='', amount=''] of deposits) addDeposit(date, amount.replace(/^-/, ''), amount.startsWith('-'));
      }
      fill('investment-final-date', 'end', 'date');
      fill('investment-final-value', 'value', 'money');
      if (params.get('shared') === '1' && deposits.length && params.get('value')) $('return-form').requestSubmit();
    } else {
      if (params.get('ymode') === 'amount') setCompoundMode('amount');
      fill('compound-principal', 'principal', 'money');
      fill('compound-monthly', 'monthly', 'money');
      fill('compound-yield', 'yield', compoundMode === 'amount' ? 'money' : 'rate');
      fill('compound-months', 'months', 'count');
      if (params.get('shared') === '1' && params.get('principal')) $('compound-form').requestSubmit();
    }
  } finally { restoring = false; }
};
document.querySelectorAll('[data-share-tool]').forEach(button => {
  button.addEventListener('click', () => shareParams(button, buildStateParams()));
});
window.loadCompoundExample = (monthlyContribution = 0) => {
  switchTab('tools'); selectMoreTool('compound');
  setCompoundMode('percent'); $('compound-principal').value='۱۰۰٬۰۰۰٬۰۰۰';
  $('compound-monthly').value = monthlyContribution ? formatNumberInput(String(monthlyContribution),'money') : '';
  $('compound-yield').value='۲'; $('compound-months').value='۱۲'; $('compound-form').requestSubmit();
};
$('compound-example').addEventListener('click',() => loadCompoundExample());
$('return-example').addEventListener('click',() => {
  $('investment-deposits').replaceChildren();
  addDeposit('۱۴۰۴/۰۲/۱۵', '۲۰٬۰۰۰٬۰۰۰');
  addDeposit('۱۴۰۴/۰۶/۱۵', '۱۵٬۰۰۰٬۰۰۰');
  addDeposit('۱۴۰۴/۰۸/۱۵', '۱۰٬۰۰۰٬۰۰۰');
  $('investment-final-date').value = '۱۴۰۴/۱۲/۲۹';
  $('investment-final-value').value = '۵۴٬۰۰۰٬۰۰۰';
  $('return-form').requestSubmit();
});
document.querySelector('.tools-tabs').addEventListener('keydown',event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const current = $('tool-return').hidden ? 'compound' : 'return';
  const name = event.key === 'Home' ? 'compound' : event.key === 'End' ? 'return' : current === 'compound' ? 'return' : 'compound';
  selectMoreTool(name); $('tool-tab-'+name).focus(); syncUrl();
});
addDeposit(); $('investment-final-date').value = todaySolar();

$('panel-tools').addEventListener('input', event => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement) || event.isComposing) return;
  const kind = field.matches('.deposit-date,#investment-final-date') ? 'date'
    : field.matches('.deposit-amount') ? 'money'
    : field.id === 'compound-yield' ? (compoundMode === 'amount' ? 'money' : 'rate')
    : field.dataset.fmt;
  if (!kind) return;
  const old = field.value;
  const cursor = field.selectionStart;
  field.value = formatNumberInput(old, kind);
  if (cursor !== null) {
    const position = Math.max(0, cursor + field.value.length - old.length);
    field.setSelectionRange(position, position);
  }
});

$('panel-tools').addEventListener('focusout', event => {
  const field = event.target;
  if (!field.matches('.deposit-date,#investment-final-date')) return;
  const date = parseSolarDate(field.value);
  if (Number.isFinite(date)) field.value = persianDigits(solarDate(date));
});
