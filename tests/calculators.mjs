import assert from 'node:assert/strict';
import calc from '../hesabkesh/calc.js';
const purchase = {cash:30000000,down:0,mode:'payment',payment:3000000,n:10,firstPaymentNow:false,kind:'purchase'};
let result=calc.installment(purchase);
assert.equal(result.error,undefined); assert.equal(result.ear,0); assert.equal(result.extra,0);
result=calc.installment({...purchase,payment:3800000});
assert.ok(Math.abs(result.ear-70.4919532133)<1e-6); assert.equal(result.totalPaid,38000000);
result=calc.installment({...purchase,mode:'store',storeKind:'extra',storeValue:0,storeN:10});
assert.equal(result.ear,0); assert.equal(result.extra,0);
result=calc.installment({...purchase,mode:'store',storeKind:'total',storeValue:30000000,storeN:10});
assert.equal(result.ear,0);
const schedule={...purchase,cash:10000000,mode:'variable',varPayments:[6000000,0,6000000]};
result=calc.installment(schedule);
assert.equal(result.n,3); assert.equal(result.totalPaid,12000000);
const monthly=Math.pow(1+result.ear/100,1/12)-1;
assert.ok(Math.abs(6000000/(1+monthly)+6000000/Math.pow(1+monthly,3)-10000000)<0.01);
assert.ok(result.ear<calc.installment({...schedule,varPayments:[6000000,6000000]}).ear);
assert.ok(calc.installment({...schedule,varPayments:[6000000,NaN,6000000]}).error);
assert.ok(calc.installment({...purchase,n:2.5}).error);
assert.ok(calc.installment({...purchase,payment:2000000}).error);
result=calc.installment({...purchase,firstPaymentNow:true});assert.equal(result.ear,0);
result=calc.loan({amount:120000000,rateAnn:0,n:24,grace:3,graceType:'accumulate',loanType:'on-balance'});
assert.equal(result.ear,0);assert.equal(result.totalPaid,120000000);assert.equal(result.payment,120000000/21);
result=calc.loan({amount:120000000,rateAnn:18,n:24,grace:0,graceType:'accumulate',loanType:'on-balance'});
assert.ok(Math.abs(result.ear-((1.015 ** 12 - 1) * 100))<1e-4);
const sixMonthInput = {amount:100000000,rateAnn:23,n:6,grace:0,graceType:'accumulate',loanType:'on-balance'};
const sixMonthLoan = calc.loan(sixMonthInput);
assert.equal(Math.round(sixMonthLoan.payment), 17_802_407);
assert.ok(Math.abs(sixMonthLoan.ear - ((1 + 0.23 / 12) ** 12 - 1) * 100) < 1e-6);
assert.equal(calc.fmtPct(sixMonthLoan.ear), '۲۵٫۶٪');
assert.ok(calc.loan({...sixMonthInput,amount:-100000000}).error);
assert.ok(calc.loan({...sixMonthInput,amount:Infinity}).error);
console.log('Passed: zero-cost purchases in all modes, payment timing, zero months, invalid schedules, and bank loans.');
for (const kind of ['purchase', 'loan']) {
  for (const rate of [0, 23, 23.5]) {
    const base = {cash:100000000,down:5000000,mode:'store',storeKind:'extra',storeN:24,kind,firstPaymentNow:false};
    const percent = calc.installment({...base,storeUnit:'percent',storeValue:rate});
    const amount = calc.installment({...base,storeValue:100000000*rate/100});
    assert.deepEqual(percent, amount);
    assert.equal(percent.financedAmount,95000000);
    assert.equal(percent.totalPaid,(100000000+100000000*rate/100)+(kind==='loan'?5000000:0));
  }
}
assert.ok(calc.installment({...purchase,mode:'store',storeKind:'extra',storeUnit:'percent',storeValue:-1,storeN:12}).error);
console.log('Passed: whole-term percentages equal profit amounts for purchases and loans, including fees, down payments, zero and decimal rates.');

const seller = {...purchase, cash:60000000, down:12000000, mode:'store', storeKind:'monthly',
  monthlyBase:'financed', storeValue:2.5, storeN:12};
for (const [monthlyBase, extra] of [['financed',14400000], ['cash',18000000]]) {
  for (const firstPaymentNow of [false,true]) {
    const quote = {...seller, monthlyBase, firstPaymentNow};
    const result = calc.installment(quote);
    assert.equal(result.extra, extra);
    assert.equal(result.totalPaid, seller.cash + extra);
    assert.equal(result.payment, (seller.cash - seller.down + extra) / seller.storeN);
    assert.deepEqual(result, calc.installment({...quote, mode:'payment', n:12, payment:result.payment}));
  }
}
const phone = calc.installment({...seller, down:0, storeValue:2});
assert.equal(phone.payment, 6200000);
assert.equal(phone.pct, 24);
assert.equal(calc.fmtPct(phone.ear), '۵۰٫۷٪');
assert.equal(calc.installment({...seller, storeValue:0}).ear, 0);
for (const change of [{kind:'loan'},{storeValue:-1},{storeValue:NaN},{storeValue:Infinity},
  {storeValue:1e300},{monthlyBase:'unknown'},{storeN:0},{storeN:2.5},{storeN:361},
  {down:60000000},{storeN:1,firstPaymentNow:true}]) {
  assert.ok(calc.installment({...seller,...change}).error);
}
console.log('Passed: monthly seller charges use the chosen fixed base and the effective rate follows the payment schedule.');

function near(actual, expected) {
  const tolerance = Math.max(0.0001, Math.abs(expected) * 1e-11);
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected);
}
// Independent present value of the remaining payments, including very
// small rates and long terms. No per-installment rounding in the ledger.
function checkSchedule(input) {
  const {amount, n, grace, rateAnn, loanType, graceType} = input;
  const monthlyRate = rateAnn / 1200;
  const flat = loanType === 'on-principal';
  const result = calc.loan(input);
  assert.equal(result.error, undefined);
  const rows = calc.loanSchedule(input, result);
  assert.equal(rows.length, n);
  const opening = graceType === 'interest-only' ? amount : flat
    ? amount * (1 + monthlyRate * grace)
    : amount * Math.exp(grace * Math.log1p(monthlyRate));
  let previous = amount;
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    assert.equal(row.month, i + 1);
    assert.ok(Object.values(row).every(Number.isFinite));
    assert.equal(row.payment, i < grace ? result.gracePmt : result.payment);
    assert.equal(row.principal, row.payment - row.interest);
    assert.ok(row.balance >= 0);
    near(row.interest, (flat ? (i < grace ? amount : opening) : previous) * monthlyRate);
    near(row.balance + row.principal, previous);
    if (i < grace) {
      if (graceType === 'interest-only') {
        assert.equal(row.principal, 0);
        assert.equal(row.balance, amount);
      } else {
        assert.equal(row.payment, 0);
        assert.equal(row.principal, 0 - row.interest);
      }
    } else {
      assert.ok(row.principal >= 0);
      const left = n - row.month;
      const balance = !monthlyRate || flat ? opening * left / (n - grace)
        : result.payment * -Math.expm1(-left * Math.log1p(monthlyRate)) / monthlyRate;
      near(row.balance, balance);
    }
    previous = row.balance;
  }
  assert.equal(previous, 0);
  near(rows.reduce((sum,row) => sum + row.payment, 0), result.totalPaid);
  near(rows.reduce((sum,row) => sum + row.interest, 0), result.extra);
  // For extreme accumulated debt the net principal can be smaller than
  // one ULP of the gross payments. Check each phase independently.
  near(rows.slice(grace).reduce((sum,row) => sum + row.principal, 0), opening);
  if (opening < amount * 1000) near(rows.reduce((sum,row) => sum + row.principal, 0), amount);
}
for (const loanType of ['on-principal','on-balance']) {
  for (const graceType of ['interest-only','accumulate']) {
    for (const [n,grace,rateAnn] of [
      [1,0,0], [1,0,23], [24,3,18], [24,3,0], [60,0,23], [360,0,300],
      [360,12,300], [360,359,300], [360,12,0.0000001], [360,0,1e-14]
    ]) checkSchedule({amount:500000000, n, grace, rateAnn, loanType, graceType});
  }
}
const tiny = {...sixMonthInput, amount:500000000, rateAnn:0.0000001, n:360};
near(calc.loan(tiny).extra, 7.52083333);
assert.ok(Math.abs(calc.loan({...tiny, grace:12}).ear - tiny.rateAnn) < 1e-11);
assert.ok(calc.loan({...sixMonthInput, amount:Number.MAX_VALUE}).error);
assert.deepEqual(calc.loanSchedule(sixMonthInput, {error:'invalid'}), []);
assert.deepEqual(calc.loanSchedule(sixMonthInput, {...sixMonthLoan,payment:Infinity}), []);
assert.deepEqual(calc.loanSchedule({...sixMonthInput, rateAnn:NaN},sixMonthLoan), []);
console.log('Passed: amortization and grace interest for both loan methods, zero/tiny rates, long high-rate loans and nonfinite inputs.');
