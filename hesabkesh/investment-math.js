// Investment calculations; all returns are before inflation, fees and taxes.
const DAY = 86400000;
export function compound({principal, monthlyRate, months, monthlyContribution = 0}) {
  if (!Number.isFinite(monthlyContribution) || monthlyContribution < 0) throw new Error('واریز ماهانه باید صفر یا بیشتر باشد.');
  if (!Number.isFinite(principal) || principal < 0 || (principal === 0 && monthlyContribution === 0)) throw new Error('سرمایهٔ اولیه یا واریز ماهانه باید بیشتر از صفر باشد.');
  if (!Number.isFinite(monthlyRate) || monthlyRate < 0) throw new Error('سود ماهانه باید صفر یا بیشتر باشد.');
  if (!Number.isInteger(months) || months < 1 || months > 1200) throw new Error('مدت را بین ۱ تا ۱۲۰۰ ماه وارد کن.');
  if (principal > Number.MAX_SAFE_INTEGER) throw new Error('مبلغ اولیه برای محاسبهٔ دقیق بیش از حد بزرگ است.');
  const totalContributed = principal + monthlyContribution * months;
  if (totalContributed > Number.MAX_SAFE_INTEGER) throw new Error('مجموع واریزها برای محاسبهٔ دقیق بیش از حد بزرگ است.');
  // Deposits arrive after each month's interest, including the final month.
  // Their growth factors are (1+r)^(n-1), ..., 1. Avoid cancellation near r=0.
  const factor = monthlyRate === 0 || months === 1 ? months : Math.expm1(months * Math.log1p(monthlyRate)) / monthlyRate;
  const finalValue = principal * Math.pow(1 + monthlyRate, months) + monthlyContribution * factor;
  // For simple interest the same deposits earn for n-1, n-2, ..., 0 months.
  const simpleValue = principal * (1 + monthlyRate * months) + monthlyContribution * months * (1 + monthlyRate * (months - 1) / 2);
  const annualRate = Math.expm1(12 * Math.log1p(monthlyRate));
  if (![finalValue, simpleValue, annualRate].every(Number.isFinite)) throw new Error('نتیجه از محدودهٔ محاسبه بزرگ‌تر است؛ نرخ یا مدت را کمتر کن.');
  if (finalValue > Number.MAX_SAFE_INTEGER) throw new Error('موجودی نهایی برای نمایش دقیق بیش از حد بزرگ می‌شود؛ نرخ یا مدت را کمتر کن.');
  return {finalValue, profit: finalValue - totalContributed, simpleValue, compoundExtra: finalValue - simpleValue, annualRate};
}

// Every real root of f(q) = Σ cᵢ·e^(q·tᵢ), found rigorously rather than by a
// grid scan, which can miss two roots that lie close together. By Descartes'
// rule for exponential sums, f has at most as many roots as its coefficients
// (ordered by t) have sign changes. For more than one change, g = e^(−q·s)·f,
// with s between the exponents of one sign change, has the same roots, and g′
// has one sign change fewer; the roots of g′ split the line into stretches
// where g is monotonic, each holding at most one root. A critical point where
// g is zero within rounding is a touching (double) root and is listed twice.
function exponentialRoots(terms) {
  const sign = value => value > 0 ? 1 : value < 0 ? -1 : 0;
  const first = terms[0].t, last = terms[terms.length - 1].t;
  // Scaled so the largest exponent is zero: same sign as f, never overflows.
  const evaluate = q => {
    const shift = q > 0 ? last : first;
    let sum = 0, size = 0;
    for (const term of terms) { const part = term.c * Math.exp(q * (term.t - shift)); sum += part; size += Math.abs(part); }
    return {sum, size};
  };
  const valueSign = q => { const {sum, size} = evaluate(q); return Math.abs(sum) <= 1e-12 * size ? 0 : sign(sum); };
  let changes = 0, split;
  for (let i = 1; i < terms.length; i++) if (sign(terms[i].c) !== sign(terms[i - 1].c)) { changes++; split = (terms[i].t + terms[i - 1].t) / 2; }
  if (!changes) return [];
  let critical = [];
  if (changes > 1) {
    critical = exponentialRoots(terms.map(term => ({c:term.c * (term.t - split), t:term.t})));
    critical = critical.filter((q, i) => i === 0 || q !== critical[i - 1]);
  }
  const roots = [];
  const bisect = (low, high) => {
    const rising = sign(evaluate(low).sum) < 0;
    for (let j = 0; j < 200; j++) {
      const middle = (low + high) / 2;
      if (middle === low || middle === high) break;
      if ((evaluate(middle).sum < 0) === rising) low = middle; else high = middle;
    }
    return (low + high) / 2;
  };
  // Walk outward from a point until the sign matches the limit at ±∞.
  const outer = (from, direction, limit) => {
    let step = 1, q = from + direction;
    while (sign(evaluate(q).sum) !== limit && step < 1e9) { step *= 2; q = from + direction * step; }
    return q;
  };
  // With a single sign change there are no critical points: walk out from zero
  // in both directions, so a root exactly at zero still lies strictly inside.
  const edges = [outer(critical.length ? critical[0] : 0, -1, sign(terms[0].c)), ...critical, outer(critical.length ? critical[critical.length - 1] : 0, 1, sign(terms[terms.length - 1].c))];
  for (let i = 0; i < edges.length; i++) {
    if (i > 0 && i < edges.length - 1 && valueSign(edges[i]) === 0) roots.push(edges[i], edges[i]);
    if (i && valueSign(edges[i - 1]) * valueSign(edges[i]) < 0) roots.push(bisect(edges[i - 1], edges[i]));
  }
  return roots.sort((a, b) => a - b);
}

export function investmentReturn({deposits, finalDate, finalValue}) {
  if (!Array.isArray(deposits) || !deposits.length) throw new Error('حداقل یک واریز اضافه کن.');
  if (!Number.isFinite(finalDate)) throw new Error('تاریخ ارزش‌گذاری معتبر نیست.');
  if (!Number.isFinite(finalValue) || finalValue < 0) throw new Error('ارزش نهایی باید صفر یا بیشتر باشد.');
  if (finalValue > Number.MAX_SAFE_INTEGER) throw new Error('ارزش نهایی برای محاسبهٔ دقیق بیش از حد بزرگ است.');
  let total = 0, withdrawn = 0, earliest = finalDate, sameDay = 0, depositYears = 0;
  const flows = deposits.map(deposit => {
    const out = deposit.withdrawal === true;
    if (!Number.isFinite(deposit.amount) || deposit.amount <= 0) throw new Error(out ? 'مبلغ همهٔ برداشت‌ها باید بیشتر از صفر باشد.' : 'مبلغ همهٔ واریزها باید بیشتر از صفر باشد.');
    if (!Number.isFinite(deposit.date)) throw new Error(out ? 'تاریخ یکی از برداشت‌ها معتبر نیست.' : 'تاریخ یکی از واریزها معتبر نیست.');
    if (deposit.date > finalDate) throw new Error(out ? 'تاریخ برداشت نمی‌تواند بعد از تاریخ ارزش‌گذاری باشد.' : 'تاریخ واریز نمی‌تواند بعد از تاریخ ارزش‌گذاری باشد.');
    const years = (finalDate - deposit.date) / DAY / 365;
    if (out) withdrawn += deposit.amount;
    else { total += deposit.amount; depositYears += deposit.amount * years; earliest = Math.min(earliest, deposit.date); }
    if (deposit.date === finalDate) sameDay += out ? -deposit.amount : deposit.amount;
    return {amount:out ? -deposit.amount : deposit.amount, date:deposit.date, years};
  });
  if (!total) throw new Error('حداقل یک واریز اضافه کن.');
  if (!Number.isFinite(total + withdrawn) || total > Number.MAX_SAFE_INTEGER || withdrawn > Number.MAX_SAFE_INTEGER) throw new Error('مجموع مبلغ‌ها بیش از محدودهٔ محاسبه است.');
  if (flows.some(flow => flow.amount < 0 && flow.date < earliest)) throw new Error('قبل از اولین واریز نمی‌شود برداشت کرد؛ تاریخ برداشت‌ها را بررسی کن.');
  if (earliest === finalDate) throw new Error('برای بازده سالانه، حداقل یک واریز باید قبل از تاریخ ارزش‌گذاری باشد.');
  if (sameDay > 0 && finalValue <= sameDay) throw new Error('با این ارزش نهایی و واریزِ روز آخر، بازده سالانهٔ قابل محاسبه‌ای وجود ندارد؛ تاریخ‌ها و مبلغ‌ها را بررسی کن.');
  // Normalised so the search works the same for small and large amounts.
  const balance = q => flows.reduce((sum, flow) => sum + flow.amount / total * Math.exp(q * flow.years), 0);
  const target = finalValue / total;
  let annualRate, rateIssue;
  if (!withdrawn && finalValue === 0) annualRate = -1;
  else if (!withdrawn) {
    let low = -1, high = 1;
    while (balance(low) > target && low > -1024) low *= 2;
    while (balance(high) < target && high < 1024) high *= 2;
    if (balance(low) > target || balance(high) < target) throw new Error('بازده در این بازهٔ زمانی خارج از محدودهٔ محاسبه است.');
    for (let i = 0; i < 240; i++) {
      const middle = (low + high) / 2;
      if (balance(middle) > target) high = middle; else low = middle;
    }
    annualRate = Math.expm1((low + high) / 2);
  } else {
    // Flows on the same day share one term; the final value enters at t = 0.
    const byYears = new Map([[0, -target]]);
    for (const flow of flows) byYears.set(flow.years, (byYears.get(flow.years) || 0) + flow.amount / total);
    const terms = [...byYears].map(([t, c]) => ({t, c})).filter(term => term.c !== 0).sort((a, b) => a.t - b.t);
    const roots = exponentialRoots(terms);
    // No fitting rate, or more than one: the total profit still holds, but no
    // single annual return describes this investment, so none is reported.
    if (roots.length === 1) annualRate = Math.expm1(roots[0]);
    else { annualRate = null; rateIssue = roots.length ? 'multiple' : 'none'; }
  }
  if (annualRate !== null && !Number.isFinite(annualRate * 100)) throw new Error('بازده سالانه بسیار بزرگ است؛ تاریخ‌ها را بررسی کن.');
  // Grown at the solved rate, the balance after some withdrawal may be below
  // zero: more came out than the rate says was there. For that stretch the
  // investor was in effect borrowing from it, so a higher rate is no longer
  // simply better, and comparing it with a reference rate can mislead.
  let negativeBalance = false;
  if (annualRate !== null && withdrawn) {
    const growth = Math.log1p(annualRate), dates = [...new Set(flows.map(flow => flow.years))];
    negativeBalance = dates.some(years => flows.reduce((sum, flow) => flow.years >= years ? sum + flow.amount * Math.exp(growth * (flow.years - years)) : sum, 0) < -1e-9 * total);
  }
  // Amount-weighted average time the deposited money was invested, in days.
  const weightedDays = depositYears / total * 365;
  const profit = finalValue + withdrawn - total;
  return {annualRate, rateIssue, negativeBalance, total, withdrawn, profit, totalReturn:profit / total, days:Math.round((finalDate - earliest) / DAY), weightedDays};
}

// Worked breakdown for the result card: each deposit grown at the solved rate,
// plus a few trial rates showing how the search narrows onto it.
export function investmentSteps({deposits, finalDate, finalValue, annualRate, referenceRate}) {
  const grow = (rate, years) => rate === -1 ? (years === 0 ? 1 : 0) : Math.exp(years * Math.log1p(rate));
  // Withdrawals carry a negative amount: money taken out stops growing.
  const rows = deposits.map(deposit => {
    const days = Math.round((finalDate - deposit.date) / DAY);
    const factor = grow(annualRate, days / 365);
    const amount = deposit.withdrawal === true ? -deposit.amount : deposit.amount;
    return {date:deposit.date, amount, withdrawal:amount < 0, days, factor, value:amount * factor};
  }).sort((a, b) => a.date - b.date);
  const valueAt = rate => rows.reduce((sum, row) => sum + row.amount * grow(rate, row.days / 365), 0);
  const size = Math.abs(annualRate);
  const step = size < .2 ? .05 : size < 1 ? .1 : size < 5 ? .5 : Math.pow(10, Math.floor(Math.log10(size)));
  const near = rate => Math.abs(rate - annualRate) < 1e-9;
  let below = Math.floor(annualRate / step) * step, above = Math.ceil(annualRate / step) * step;
  if (near(below)) below -= step;
  if (near(above)) above += step;
  const candidates = annualRate > -1 ? [0, below, above] : [0];
  const trials = [...new Set(candidates.map(rate => Math.round(rate * 1e6) / 1e6))]
    .filter(rate => rate > -1 && !near(rate))
    .map(rate => ({rate, value:valueAt(rate)}));
  trials.push({rate:annualRate, value:valueAt(annualRate), solution:true});
  trials.sort((a, b) => a.rate - b.rate);
  // With deposits only, value rises with the rate, so a low value means the rate
  // must go up. Withdrawals break that, so only say whether it is below or above.
  const monotonic = rows.every(row => !row.withdrawal);
  for (const trial of trials) if (!trial.solution) trial.direction = monotonic ? (trial.value < finalValue ? 'higher' : 'lower') : (trial.value < finalValue ? 'below' : 'above');
  const depositRows = rows.filter(row => !row.withdrawal);
  const total = depositRows.reduce((sum, row) => sum + row.amount, 0);
  const days = depositRows.length ? depositRows[0].days : 0;
  const weightedDays = depositRows.reduce((sum, row) => sum + row.amount * row.days, 0) / total;
  const referenceValue = Number.isFinite(referenceRate) ? valueAt(referenceRate) : undefined;
  return {rows, trials, weightedDays, days, referenceValue};
}
