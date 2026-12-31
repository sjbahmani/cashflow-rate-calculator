// Shared by the page and the nginx njs link-preview handler (og.js); keep the syntax njs-compatible.

// The site's comparison assumption, not a claim about every available loan.
const REFERENCE_NOMINAL_ANNUAL = 23;
const COMPARISON_BENCHMARK = {
  nominalAnnual: REFERENCE_NOMINAL_ANNUAL,
  effectiveAnnual: (Math.pow(1 + REFERENCE_NOMINAL_ANNUAL / 100 / 12, 12) - 1) * 100
};

function toPersian(s) {
  return String(s).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
}
function normalizeNumberInput(value) {
  return String(value)
    .replace(/[۰-۹]/g, d => d.charCodeAt(0) - 1776)
    .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632)
    .replace(/[\s\u200e\u200f\u061c٬,]/g, '')
    .replace(/٫/g, '.')
    .replace(/−/g, '-');
}
function parseNumberInput(value) {
  const raw = normalizeNumberInput(value);
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) ? Number(raw) : NaN;
}
function fmt(n) {
  if (n === null || isNaN(n)) return '—';
  const r = Math.round(n);
  const digits = toPersian(String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));
  return (r < 0 ? '‎−' : '') + digits + ' تومان';
}
function fmtPct(n) {
  if (isNaN(n) || !isFinite(n)) return '—';
  return toPersian(n.toFixed(1)).replace('.', '٫') + '٪';
}

function aprFromMonthly(r) {
  return (Math.pow(1 + r, 12) - 1) * 100;
}
function monthlyFromAnnualEffective(ear) {
  // ear is a percentage, returns monthly rate as percentage
  return (Math.pow(1 + ear / 100, 1 / 12) - 1) * 100;
}

function rateMultiple(apr) {
  if (!isFinite(apr)) return '';
  return toPersian((apr / COMPARISON_BENCHMARK.effectiveAnnual).toFixed(1)).replace('.', '٫') + ' برابر';
}

// Cost bands use the effective equivalent of the nominal 23% comparison assumption.
function verdictProfile(apr) {
  if (isNaN(apr) || !isFinite(apr)) {
    return { tone: 'warn', title: 'نیاز به بررسی', msg: 'عددها برای محاسبه نرخ کافی نیستند.' };
  }
  if (apr < 26) {
    return { tone: 'good', title: 'قابل قبول', msg: 'پایین‌تر یا نزدیک نرخ مرجع است؛ از نظر نرخ، پیشنهاد آرام‌تری به نظر می‌رسد.' };
  }
  if (apr < 40) {
    return { tone: 'ok', title: 'کمی گران', msg: 'بالاتر از نرخ مرجع است؛ اگر وام بانکی در دسترس داری، مقایسه‌اش ارزش دارد.' };
  }
  if (apr < 60) {
    return { tone: 'warn', title: 'گران', msg: 'این دیگر فقط قسط‌بندی ساده نیست؛ بخشی جدی از پولت دارد هزینه زمان می‌شود.' };
  }
  if (apr < 90) {
    return { tone: 'high', title: 'خیلی گران', msg: 'نرخ فشارآور است؛ قبل از امضا یک گزینه دیگر هم پیدا کن و مقایسه بگیر.' };
  }
  return { tone: 'bad', title: 'فرار کن', msg: 'ظاهرش قسطی است، باطنش وام با سود سنگین. این پیشنهاد را جدی دوباره بررسی کن.' };
}

// Rates and the gap are in percentage points. Round the displayed gap to
// one decimal so equal-looking rates do not receive contradictory labels.
function benchmarkProfile(annualEffective, purpose) {
  if (!isFinite(annualEffective)) return { title: 'نیاز به بررسی', tone: 'warn', gapText: 'نرخ معتبر نیست.' };
  const gap = (Math.round(annualEffective * 10) - Math.round(COMPARISON_BENCHMARK.effectiveAnnual * 10)) / 10;
  const relation = gap > 0 ? 'بیشتر' : 'کمتر';
  const magnitude = toPersian(Math.abs(gap).toFixed(1)).replace('.', '٫');
  const gapText = gap === 0 ? 'هم‌سطح مرجع در دقت نمایش'
    : magnitude + ' واحد درصد ' + relation + ' از مرجع';
  if (purpose === 'cost') {
    const profile = verdictProfile(annualEffective);
    return { title: profile.title, tone: profile.tone, gapText: gapText };
  }
  return {
    title: gap === 0 ? 'هم‌سطح مرجع' : (gap > 0 ? 'بالاتر از مرجع' : 'پایین‌تر از مرجع'),
    tone: gap === 0 ? 'receipt-neutral' : gap > 0 ? 'good' : 'warn',
    gapText: gapText
  };
}

// Solver for variable installment schedules.
function solveAnnualEffectiveVariable(pv, payments, firstPaymentNow) {
  if (Math.abs(payments.reduce((sum, value) => sum + value, 0) - pv) < 0.000001) return 0;
  const offset = firstPaymentNow ? 0 : 1;
  const npv = rate => payments.reduce((sum, pmt, idx) => {
    return sum + pmt / Math.pow(1 + rate, idx + offset);
  }, 0) - pv;

  let low = 0;
  let high = 1;
  while (npv(high) > 0 && high < 1000000) {
    high *= 2;
  }
  for (let i = 0; i < 160; i++) {
    const mid = (low + high) / 2;
    if (npv(mid) > 0) low = mid;
    else high = mid;
  }
  return aprFromMonthly((low + high) / 2);
}

// Solve the effective annual rate from the full cash flow.
function solveAnnualEffectiveWithGrace(pv, gracePmt, graceN, payment, repayN) {
  if (graceN === 0) {
    return solveAnnualEffectiveVariable(pv, new Array(repayN).fill(payment), false);
  }
  // Newton-Raphson on NPV of all cash flows = PV
  // NPV(r) = sum(gracePmt/(1+r)^t, t=1..graceN) + sum(payment/(1+r)^t, t=graceN+1..graceN+repayN) - pv = 0
  let r = 0.01;
  for (let i = 0; i < 300; i++) {
    let npv = 0, dnpv = 0;
    for (let t = 1; t <= graceN; t++) {
      const disc = Math.pow(1+r, t);
      npv  += gracePmt / disc;
      dnpv -= t * gracePmt / (disc * (1+r));
    }
    for (let t = graceN+1; t <= graceN+repayN; t++) {
      const disc = Math.pow(1+r, t);
      npv  += payment / disc;
      dnpv -= t * payment / (disc * (1+r));
    }
    npv -= pv;
    const r2 = r - npv / dnpv;
    if (Math.abs(r2 - r) < 1e-10) { r = r2; break; }
    r = Math.max(r2, 0);
  }
  return aprFromMonthly(r);
}

// A flat seller charge is based on the same initial amount for every
// installment. First-payment timing changes the effective rate, not this quote.
function storeTotal(inp) {
  if (inp.storeKind === 'total') return inp.storeValue;
  if (inp.storeKind === 'monthly') {
    const base = inp.monthlyBase === 'cash' ? inp.cash : inp.cash - inp.down;
    return inp.cash + base * inp.storeValue / 100 * inp.storeN;
  }
  const profit = inp.storeUnit === 'percent' ? inp.cash * inp.storeValue / 100 : inp.storeValue;
  return inp.cash + profit;
}

// inp: cash, down, mode ('payment' | 'store' | 'variable'), payment, n,
// storeUnit ('amount' | 'percent', whole-term percent of cash, extra only),
// storeKind ('extra' | 'total' | 'monthly'), storeValue, storeN, varPayments, firstPaymentNow,
// monthlyBase ('financed' | 'cash', purchases only, storeValue is the monthly percentage),
// kind ('purchase' | 'loan'). For a loan, cash is the loan amount and down is the upfront fee,
// which the lender's stated interest or total repayment does not include.
const INST_WORDS = {
  purchase: { cash: 'قیمت نقدی', down: 'پیش‌پرداخت', extra: 'مجموع اضافه‌پرداخت', total: 'مجموع کل پرداخت', offer: 'پیشنهاد', note: 'برای خرید بدون سود، مجموع پرداخت‌ها باید برابر قیمت نقدی باشد.' },
  loan:     { cash: 'مبلغ وام', down: 'کارمزد', extra: 'سود کل', total: 'مجموع بازپرداخت', offer: 'وام', note: 'وامی که هزینه‌ای ندارد نرخ سودی هم ندارد.' }
};

function installment(inp) {
  const cash = inp.cash;
  const down = inp.down;
  const isLoan = inp.kind === 'loan';
  const w = INST_WORDS[isLoan ? 'loan' : 'purchase'];

  if (!isFinite(cash) || cash <= 0) {
    return { error: `${w.cash} باید عددی بزرگ‌تر از صفر باشد.` };
  }
  if (!isFinite(down) || down < 0) {
    return { error: `${w.down} باید عددی صفر یا بیشتر باشد.` };
  }
  if (down >= cash) {
    return { error: `${w.down} نمی‌تواند بیشتر یا مساوی ${w.cash} باشد.` };
  }

  const principal = cash - down;
  let payments, n, totalInstallments, payment;

  if (inp.mode === 'store') {
    n = inp.storeN;
    if (!isFinite(n) || n < 1 || n > 360 || Math.floor(n) !== n) {
      return { error: 'تعداد اقساط باید بین ۱ تا ۳۶۰ ماه باشد.' };
    }
    if (inp.storeKind === 'monthly') {
      if (isLoan || (inp.monthlyBase !== 'financed' && inp.monthlyBase !== 'cash')) {
        return { error: 'مبنای سود ماهانه فروشنده را برای خرید قسطی انتخاب کنید.' };
      }
      if (typeof inp.storeValue !== 'number' || !isFinite(inp.storeValue) || inp.storeValue < 0) {
        return { error: 'درصد سود ماهانه فروشنده باید صفر یا بیشتر باشد.' };
      }
    } else if (!isFinite(inp.storeValue) || inp.storeValue < 0) {
      return { error: `لطفاً ${w.extra} یا ${w.total} و تعداد اقساط را وارد کنید.` };
    }
    const totalPaidFromStore = storeTotal(inp);
    if (!isFinite(totalPaidFromStore) || totalPaidFromStore > 9007199254740991) {
      return { error: 'مبلغ کل پرداخت از محدودهٔ محاسبه بیشتر است.' };
    }
    if (totalPaidFromStore < cash) {
      return { error: inp.storeKind === 'extra'
        ? `${w.extra} نمی‌تواند منفی باشد.`
        : `${w.total} نباید کمتر از ${w.cash} باشد.` };
    }
    totalInstallments = isLoan ? totalPaidFromStore : totalPaidFromStore - down;
    payment = totalInstallments / n;
    payments = new Array(Math.round(n)).fill(payment);
    n = payments.length;
  } else if (inp.mode === 'variable') {
    payments = inp.varPayments.slice();
    if (payments.some(p => !isFinite(p) || p < 0)) {
      return { error: 'برای هر ماه یک مبلغ معتبر بنویسید؛ ماه بدون پرداخت را صفر وارد کنید.' };
    }
    n = payments.length;
    if (n < 1) {
      return { error: 'لطفاً حداقل یک مبلغ قسط وارد کنید.' };
    }
    if (n > 360) {
      return { error: 'تعداد اقساط نمی‌تواند بیشتر از ۳۶۰ باشد.' };
    }
    totalInstallments = payments.reduce((s, p) => s + p, 0);
    if (down + totalInstallments < cash) {
      return { error: `مجموع اقساط از ${w.cash} کمتر است — ${w.note}` };
    }
  } else {
    payment = inp.payment;
    n = inp.n;
    if (!isFinite(payment) || payment <= 0 || !n) {
      return { error: 'لطفاً مبلغ قسط و تعداد اقساط را وارد کنید.' };
    }
    if (n < 1 || n > 360 || Math.floor(n) !== n) {
      return { error: 'تعداد اقساط باید بین ۱ تا ۳۶۰ ماه باشد.' };
    }
    totalInstallments = payment * n;
    if (down + totalInstallments < cash) {
      return { error: `مجموع اقساط (${w.down} + قسط × تعداد) از ${w.cash} کمتر است — ${w.note}` };
    }
    payments = new Array(Math.round(n)).fill(payment);
    n = payments.length;
  }

  if (inp.firstPaymentNow && payments[0] >= principal) {
    return { error: isLoan
      ? 'قسط امروز تمام پولی را که دستت می‌رسد پوشش می‌دهد؛ برای این حالت نرخ مؤثر قابل محاسبه نیست.'
      : 'پرداخت امروز تمام قیمتِ باقی‌مانده را پوشش می‌دهد؛ برای این حالت نرخ مؤثر قابل محاسبه نیست.' };
  }

  const ear = solveAnnualEffectiveVariable(principal, payments, inp.firstPaymentNow);
  const totalPaid = down + totalInstallments;
  const extra = totalPaid - cash;
  return {
    n: n,
    payment: payment,
    ear: ear,
    totalPaid: totalPaid,
    extra: extra,
    pct: (extra / cash) * 100,
    financedAmount: principal - (inp.firstPaymentNow ? payments[0] : 0),
    summaryLead: `نرخ مؤثر سالانه این ${w.offer} <strong>${fmtPct(ear)}</strong> است؛ یعنی حدود <strong>${rateMultiple(ear)}</strong> نرخ مرجع ۲۳٪. شما در مجموع <strong>${fmt(extra)}</strong> بیشتر از ${w.cash} پرداخت می‌کنید.`
  };
}

// inp: amount, rateAnn, n, loanType ('on-principal' | 'on-balance'), grace, graceType ('accumulate' | 'interest-only')
function loan(inp) {
  const amount = inp.amount;
  const rateAnn = inp.rateAnn;
  const n = inp.n;
  const grace = inp.grace;
  const graceType = inp.graceType;

  if (!amount || !isFinite(rateAnn) || !n) {
    return { error: 'لطفاً مبلغ وام، نرخ سود، و مدت وام را وارد کنید.' };
  }
  if (!isFinite(amount) || amount < 0) {
    return { error: 'مبلغ وام باید عددی بزرگ‌تر از صفر باشد.' };
  }
  if (rateAnn < 0 || rateAnn > 300) {
    return { error: inp.ratePeriod === 'monthly'
      ? 'نرخ سود ماهانه باید از صفر تا ۲۵ درصد باشد.'
      : 'نرخ سود سالانه باید از صفر تا ۳۰۰ درصد باشد.' };
  }
  if (n < 1 || n > 360 || Math.floor(n) !== n) {
    return { error: 'مدت وام باید به ماه کامل و بین ۱ تا ۳۶۰ ماه باشد.' };
  }
  if (grace < 0 || grace >= n || Math.floor(grace) !== grace) {
    return { error: 'دوره تنفس باید به ماه کامل وارد شود و کمتر از مدت کل وام باشد.' };
  }

  if (rateAnn === 0) {
    return { payment: amount / (n - grace), gracePmt: 0, ear: 0, totalPaid: amount, extra: 0,
      summaryLead: 'این وام با ورودی‌های فعلی سود و اضافه‌پرداخت ندارد.' };
  }
  const rMonthly = (rateAnn / 100) / 12;
  let payment, totalPaid, extra, ear;
  let gracePmt = 0;       // what's paid each month during grace
  let graceTotalPaid = 0; // total outflow during grace period
  let effectivePrincipal = amount; // principal used for repayment phase

  // ── Flat rate ────────────────────────────────────────────────────────────
  if (inp.loanType === 'on-principal') {
    if (grace > 0) {
      if (graceType === 'accumulate') {
        // Interest accumulates, added to principal
        const graceInterest   = amount * rMonthly * grace;
        effectivePrincipal    = amount + graceInterest;
      } else {
        // Interest-only payments during grace
        gracePmt              = amount * rMonthly;
        graceTotalPaid        = gracePmt * grace;
      }
    }
    const repayMonths  = n - grace;
    const repayYears   = repayMonths / 12;
    const repayInterest= effectivePrincipal * (rateAnn / 100) * repayYears;
    const repayTotal   = effectivePrincipal + repayInterest;
    payment    = repayTotal / repayMonths;
    totalPaid  = graceTotalPaid + payment * repayMonths;
    extra      = totalPaid - amount;
    // Solve for the rate on the full cash flow stream.
    ear = solveAnnualEffectiveWithGrace(amount, gracePmt, grace, payment, n - grace);

  // ── Reducing balance ─────────────────────────────────────────────────────
  } else {
    if (grace > 0) {
      if (graceType === 'accumulate') {
        effectivePrincipal = amount * Math.pow(1 + rMonthly, grace);
      } else {
        gracePmt           = amount * rMonthly;
        graceTotalPaid     = gracePmt * grace;
      }
    }
    const repayMonths = n - grace;
    if (rMonthly < 0.00001) {
      // Avoid subtracting nearly equal powers at tiny rates. Discount
      // successive unit payments back to the start of repayment instead.
      let factor = 0;
      const discount = rMonthly / (1 + rMonthly);
      for (let i = 0; i < repayMonths; i++) {
        factor += 1 - (factor + 1) * discount;
      }
      payment = effectivePrincipal / factor;
    } else {
      payment = effectivePrincipal * rMonthly * Math.pow(1+rMonthly, repayMonths)
                / (Math.pow(1+rMonthly, repayMonths) - 1);
    }
    totalPaid  = graceTotalPaid + payment * repayMonths;
    extra      = totalPaid - amount;
    ear        = solveAnnualEffectiveWithGrace(amount, gracePmt, grace, payment, repayMonths);
  }

  if (!isFinite(payment) || !isFinite(totalPaid) || !isFinite(ear)) {
    return { error: 'نتیجه از محدودهٔ محاسبه بزرگ‌تر است. مبلغ یا مدت وام را کمتر کنید.' };
  }
  const methodLabel = inp.loanType === 'on-principal' ? 'روش سود روی اصل وام' : 'روش سود روی مانده بدهی';
  return {
    payment: payment,
    gracePmt: gracePmt,
    ear: ear,
    totalPaid: totalPaid,
    extra: extra,
    summaryLead: `با ${methodLabel}، نرخ اسمی سالانهٔ <strong>${fmtPct(rateAnn)}</strong> به هزینه واقعی <strong>${fmtPct(ear)}</strong> می‌رسد. اضافه‌پرداخت کل شما <strong>${fmt(extra)}</strong> است.`
  };
}

// Rows are unrounded. Interest accrues even in months with no payment,
// so negative principal during grace is the increase in the debt.
function loanSchedule(input, result) {
  if (!input || !result || result.error || !isFinite(result.payment) ||
      !isFinite(result.gracePmt) || !isFinite(result.totalPaid)) return [];
  const n = input.n, grace = input.grace;
  const rate = input.rateAnn / 100 / 12;
  if (n < 1 || n > 360 || Math.floor(n) !== n || grace < 0 || grace >= n ||
      Math.floor(grace) !== grace || !isFinite(input.amount) || input.amount <= 0 ||
      !isFinite(rate) || rate < 0 || rate > 0.25) return [];
  const flat = input.loanType === 'on-principal';
  const rows = new Array(n);
  let debt = input.amount;
  for (let month = 1; month <= grace; month++) {
    const payment = result.gracePmt;
    const interest = (flat ? input.amount : debt) * rate;
    const principal = payment - interest;
    debt -= principal;
    if (!isFinite(debt)) return [];
    rows[month - 1] = { month, payment, interest, principal, balance: debt };
  }

  // Work backwards from payoff. Rounding a tiny first principal payment
  // forwards would compound the error over a long, high-rate loan.
  const payment = result.payment;
  let balance = 0;
  for (let month = n; month > grace; month--) {
    // On a reducing balance, opening debt is (closing debt + payment)/(1+r).
    // At very long terms the interest can round up to the entire payment.
    const interest = flat ? debt * rate : Math.min(payment, (balance + payment) / (1 + rate) * rate);
    const principal = payment - interest;
    rows[month - 1] = { month, payment, interest, principal, balance };
    balance += principal;
    if (!isFinite(balance)) return [];
  }
  return rows;
}

// Ten-year example, not a universal bank schedule. Each year's first
// payment is a fee of 4% of opening principal. Round cumulatively so
// the 110 principal payments add up to the exact whole-toman loan.
function marriageSchedule(amount) {
  const payments = [];
  let repaid = 0;
  for (let year = 0; year < 10; year++) {
    payments.push(Math.round((amount - repaid) * 0.04));
    for (let month = 1; month <= 11; month++) {
      const cumulative = Math.round(amount * (11 * year + month) / 110);
      payments.push(cumulative - repaid);
      repaid = cumulative;
    }
  }
  return payments;
}

export default {
  loanSchedule,
  marriageSchedule,
  COMPARISON_BENCHMARK,
  benchmarkProfile,
  toPersian,
  normalizeNumberInput,
  parseNumberInput,
  fmt,
  fmtPct,
  monthlyFromAnnualEffective,
  verdictProfile,
  storeTotal,
  installment,
  loan
};
