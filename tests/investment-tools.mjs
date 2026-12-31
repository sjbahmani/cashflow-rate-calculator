import { readPageSource } from './page-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import calc from '../hesabkesh/calc.js';
import {compound,investmentReturn,investmentSteps} from '../hesabkesh/investment-math.js';
import {parseSolarDate,solarDate} from '../hesabkesh/tools-dates.js';
import {persianDigits,formatNumberInput,formatPaymentLines} from '../hesabkesh/number-display.js';
assert.equal(persianDigits('1405/٠٨/۰۳'),'۱۴۰۵/۰۸/۰۳');
assert.equal(formatNumberInput('1405-08-03','date'),'۱۴۰۵/۰۸/۰۳');
assert.equal(formatNumberInput('2000000','money'),'۲٬۰۰۰٬۰۰۰');
assert.equal(formatNumberInput('٢,٠٠٠,٠٠٠','money'),'۲٬۰۰۰٬۰۰۰');
assert.equal(formatNumberInput('2.5','rate'),'۲٫۵');
assert.equal(formatNumberInput('۲٫','rate'),'۲٫');
assert.equal(formatNumberInput('-2000','money'),'-۲٬۰۰۰');
assert.equal(formatNumberInput('12x','money'),'۱۲x');
assert.equal(formatNumberInput('','money'),'');
assert.equal(formatPaymentLines('10000000.5\n٠\n۱۲٬۰۰۰٬۰۰۰\n'),'۱۰٬۰۰۰٬۰۰۰٫۵\n۰\n۱۲٬۰۰۰٬۰۰۰\n');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const reference=calc.COMPARISON_BENCHMARK;
near(reference.effectiveAnnual, ((1+reference.nominalAnnual/100/12)**12-1)*100);
assert.equal(calc.benchmarkProfile(10,'return').title,'پایین‌تر از مرجع');
assert.equal(calc.benchmarkProfile(10,'return').tone,'warn');
assert.equal(calc.benchmarkProfile(26.8,'return').title,'بالاتر از مرجع');
assert.equal(calc.benchmarkProfile(26.8,'return').tone,'good');
assert.equal(calc.benchmarkProfile(10,'return').gapText,'۱۵٫۶ واحد درصد کمتر از مرجع');
assert.equal(calc.benchmarkProfile(25.64,'return').title,'هم‌سطح مرجع');
assert.equal(calc.benchmarkProfile(-10,'return').title,'پایین‌تر از مرجع');
assert.equal(calc.benchmarkProfile(41.3,'cost').title,'گران');
assert.equal(calc.benchmarkProfile(10,'cost').tone,'good');
let r=compound({principal:100000000,monthlyRate:.02,months:12});
near(r.finalValue,126824179.45625456); near(r.annualRate,1.02**12-1); near(r.simpleValue,124000000);
assert.deepEqual(compound({principal:100,monthlyRate:0,months:12}),{finalValue:100,profit:0,simpleValue:100,compoundExtra:0,annualRate:0});
for(const params of [{principal:0,monthlyRate:.02,months:12},{principal:100,monthlyRate:-.1,months:12},{principal:100,monthlyRate:.02,months:1.5},{principal:100,monthlyRate:10,months:1200}]) assert.throws(()=>compound(params));
// Each deposit is made after that month's interest. Compare the closed form
// with independent month-by-month balances for both reinvestment policies.
const recurring={principal:100000000,monthlyRate:.02,months:12,monthlyContribution:5000000};
const example=compound(recurring);
near(example.finalValue,193884628.09689087);
near(example.profit,33884628.09689087);
near(example.simpleValue,190600000);
near(example.compoundExtra,3284628.09689087);
near(example.annualRate,r.annualRate);
assert.deepEqual(compound({...recurring,monthlyContribution:0}),r);
for(const months of [1,2,12,1200]) for(const monthlyRate of [0,1e-12,.01]) for(const principal of [0,10000]) {
  const monthlyContribution=750;
  const result=compound({principal,monthlyRate,months,monthlyContribution});
  let reinvested=principal,paidIn=principal,interest=0;
  for(let m=0;m<months;m++) {
    reinvested+=reinvested*monthlyRate+monthlyContribution;
    interest+=paidIn*monthlyRate;
    paidIn+=monthlyContribution;
  }
  near(result.finalValue,reinvested);
  near(result.simpleValue,paidIn+interest);
  near(result.profit+paidIn,reinvested);
  near(result.compoundExtra+result.simpleValue,reinvested);
}
for(const monthlyContribution of [-1,NaN,Infinity,'500',Number.MAX_SAFE_INTEGER]) assert.throws(()=>compound({...recurring,monthlyContribution}));
assert.throws(()=>compound({...recurring,principal:-1}));
const day=86400000, end=Date.UTC(2026,9,25), year=365*day;
const returns=(deposits,finalValue,finalDate=end)=>investmentReturn({deposits,finalValue,finalDate});
near(returns([{date:end-year,amount:100}],120).annualRate,.2);
near(returns([{date:end-2*year,amount:100},{date:end-year,amount:100}],231).annualRate,.1);
near(returns([{date:end-year,amount:100}],80).annualRate,-.2);
near(returns([{date:end-year,amount:100}],100).annualRate,0);
near(returns([{date:end-year,amount:100}],0).annualRate,-1);
near(returns([{date:end-year,amount:100},{date:end,amount:50}],170).annualRate,.2);
near(returns([{date:end-year/2,amount:100}],110).annualRate,.21);
const unsorted=[{date:end-80*day,amount:900},{date:end-800*day,amount:300},{date:end-320*day,amount:700}];
const expected=.173;
const terminal=unsorted.reduce((sum,f)=>sum+f.amount*(1+expected)**((end-f.date)/year),0);
near(returns(unsorted,terminal).annualRate,expected);
for(const [deposits,final] of [[[],100],[[{date:end+day,amount:100}],120],[[{date:end,amount:100}],120],[[{date:end-year,amount:-10}],100],[[{date:end-year,amount:100}],-1],[[{date:end-year,amount:100},{date:end,amount:100}],50]]) assert.throws(()=>returns(deposits,final));
{
 const deposits=[['1405/06/18',4e9],['1405/05/21',1.1e9],['1405/04/31',1.5e9],['1405/04/25',1.5e9],['1405/02/22',5e8]].map(([d,amount])=>({date:parseSolarDate(d),amount}));
 const finalDate=parseSolarDate('1405/09/23'), finalValue=12947100000;
 const {annualRate}=investmentReturn({deposits,finalDate,finalValue});
 const steps=investmentSteps({deposits,finalDate,finalValue,annualRate});
 assert.deepEqual(steps.rows.map(row=>row.days),[216,151,145,124,96]);
 near(steps.rows.reduce((sum,row)=>sum+row.value,0),finalValue);
 assert.deepEqual(steps.trials.map(t=>Math.round(t.rate*1e4)/1e4),[0,2,Math.round(annualRate*1e4)/1e4,2.5]);
 assert.deepEqual(steps.trials.map(t=>t.direction),['higher','higher',undefined,'lower']);
 assert.equal(steps.days,216); assert.ok(Math.abs(steps.weightedDays-124.7)<.1);
 assert.ok(Math.abs(investmentReturn({deposits,finalDate,finalValue}).weightedDays-124.7)<.1);
 const reference=investmentSteps({deposits,finalDate,finalValue,annualRate,referenceRate:.256}).referenceValue;
 near(reference,deposits.reduce((sum,d)=>sum+d.amount*1.256**((finalDate-d.date)/year),0));
 const loss=investmentSteps({deposits:[{date:end-year,amount:100}],finalDate:end,finalValue:0,annualRate:-1});
 assert.equal(loss.rows[0].value,0); assert.deepEqual(loss.trials.map(t=>t.rate),[-1,0]);
}
{
 // Withdrawals: the solved rate must reproduce the final value with signed flows.
 const flows=[{date:end-2*year,amount:1000},{date:end-year,amount:300,withdrawal:true},{date:end-182*day,amount:200}];
 const signed=r=>flows.reduce((sum,f)=>sum+(f.withdrawal?-1:1)*f.amount*(1+r)**((end-f.date)/year),0);
 const res=returns(flows,1100);
 near(signed(res.annualRate),1100);
 assert.equal(res.total,1200); assert.equal(res.withdrawn,300); assert.equal(res.profit,200); near(res.totalReturn,200/1200);
 // Selling everything: final value zero, withdrawal on the valuation day.
 const sold=returns([{date:end-year,amount:100},{date:end,amount:120,withdrawal:true}],0);
 near(sold.annualRate,.2); assert.equal(sold.profit,20);
 // Withdrawal before any deposit is refused; two fitting rates are refused.
 assert.throws(()=>returns([{date:end-2*year,amount:50,withdrawal:true},{date:end-year,amount:100}],60),/قبل از اولین واریز/);
 // 100x³ − 230x² + 132x = 0 holds for both x = 1.1 and x = 1.2 (10% and 20%).
 const twoRates=returns([{date:end-3*year,amount:100},{date:end-2*year,amount:230,withdrawal:true},{date:end-year,amount:132}],0);
 assert.equal(twoRates.annualRate,null); assert.equal(twoRates.rateIssue,'multiple'); assert.equal(twoRates.profit,-2);
 // 10%, 10.1% and 60% all fit; the two close rates once hid inside one cell of a
 // grid scan, so only 60% was reported. Profit stays; no annual rate is given.
 const close=returns([{date:end-3*year,amount:100000000},{date:end-2*year,amount:380100000,withdrawal:true},{date:end-year,amount:473270000}],193776000);
 assert.equal(close.annualRate,null); assert.equal(close.profit,606000);
 // Several sign changes but only one fitting rate still reports that rate.
 assert.equal(res.rateIssue,undefined); assert.equal(res.negativeBalance,false);
 // A rate of exactly 0% is the only root: 100x² − 50x − 50 = 0 at x = 1.
 near(returns([{date:end-2*year,amount:100},{date:end-year,amount:50,withdrawal:true}],50).annualRate,0);
 // No rate fits: 100x² − 50x + 50√x stays above zero. Profit is still given.
 const none=returns([{date:end-2*year,amount:100},{date:end-year,amount:50,withdrawal:true},{date:end-year/2,amount:50}],0);
 assert.equal(none.annualRate,null); assert.equal(none.rateIssue,'none'); assert.equal(none.profit,-100);
 // One rate (about −93%), but at it the 50 withdrawn exceeds the ~6.6 left.
 const borrowed=returns([{date:end-2*year,amount:100},{date:end-year,amount:50,withdrawal:true},{date:end-year/2,amount:50}],10);
 assert.ok(borrowed.annualRate>-.95&&borrowed.annualRate<-.9); assert.equal(borrowed.negativeBalance,true);
 const steps=investmentSteps({deposits:flows,finalDate:end,finalValue:1100,annualRate:res.annualRate});
 near(steps.rows.reduce((sum,row)=>sum+row.value,0),1100);
 assert.ok(steps.trials.every(t=>t.solution||['below','above'].includes(t.direction)));
}
assert.equal(parseSolarDate('۱۴۰۵/۰۸/۰۳'),end);
assert.equal(solarDate(end),'1405/08/03');
assert.equal(parseSolarDate('١٤٠٥/٠٨/٠٣'),end);
assert.ok(Number.isNaN(parseSolarDate('1404/12/30')));
assert.ok(Number.isFinite(parseSolarDate('1403/12/30')));
assert.ok(Number.isNaN(parseSolarDate('1405/07/31')));
for(let offset=-1500;offset<=1500;offset+=13) {
 const date=end+offset*day; assert.equal(parseSolarDate(solarDate(date)),date);
}
const html=readPageSource();
for(const [,attrs,source] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
 if(!/type="(?:module|application\/ld\+json)"/.test(attrs)) new vm.Script(source);
}
console.log('Passed: compound growth, zero/invalid inputs, annualized dated returns, losses, irregular and same-day deposits, short periods, Persian/Arabic dates, leap dates, calendar round trips, inline script syntax.');
