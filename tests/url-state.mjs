import { readPageSource } from './page-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { formatPaymentLines } from '../hesabkesh/number-display.js';
import calc from '../hesabkesh/calc.js';

const html = readPageSource();
const source = html.match(/function restoreFromUrl\(\) \{[\s\S]*?\n\}/)[0];
function restore(search, preset = '') {
  const fields = {};
  const calls = {};
  const context = {
    formatPaymentLines,
    profitIsPercent: () => new URLSearchParams(search).get('su') === 'percent', URLSearchParams, location: { search }, restoringState: false,
    document: {
      body: { dataset: { preset } },
      getElementById(id) {
        return fields[id] ||= { value: '', classList: { contains: () => false } };
      },
    },
    setFmtValue(id, value) { context.document.getElementById(id).value = value; },
  };
  for (const name of ['setInstallmentKind', 'setProfitUnit', 'setInstallmentEntryMode', 'toggleVariable',
    'setFirstPaymentTiming', 'setInstallmentDownVisibility', 'setStoreKind',
    'updateVarCounter', 'updateStoreDerived', 'setLoanRateFromAnnual', 'setLoanType', 'toggleGrace',
    'setSelectIfValid', 'switchTab', 'selectMoreTool', 'calcInstallment', 'calcLoan']) {
    context[name] = (...args) => { calls[name] = args; };
  }
  vm.runInNewContext(source + '\nrestoreFromUrl();', context);
  assert.equal(context.restoringState, false);
  return { fields, calls };
}
const example = '?inst=loan&cash=200000000&pmt=18815300&n=12';
let result = restore(example);
assert.equal(result.fields['inst-cash'].value, '200000000');
assert.equal(result.fields['inst-payment'].value, '18815300');
assert.equal(result.fields['inst-n'].value, '12');
assert.deepEqual(result.calls.setInstallmentKind, ['loan']);
assert.equal(result.calls.calcInstallment, undefined);
assert.ok(restore(example + '&shared=1').calls.calcInstallment);
result = restore('?cash=10000000&mode=store&kind=extra&sv=0&sn=12&down=0&first=now');
assert.equal(result.fields['inst-store-value'].value, '0');
assert.equal(result.fields['inst-store-n'].value, '12');
assert.deepEqual(result.calls.setInstallmentEntryMode, ['store']);
assert.deepEqual(result.calls.setFirstPaymentTiming, [true]);
assert.deepEqual(result.calls.setInstallmentDownVisibility, [true]);
result = restore('?cash=10000000&mode=variable&var=6000000,0,6000000');
assert.ok(result.calls.toggleVariable);
assert.equal(result.fields['inst-payments-var'].value.split('\n').length, 3);
result = restore('?tab=loan&amount=120000000&rate=0&term=24&grace=3&gtype=accumulate');
assert.equal(result.fields['loan-amount'].value, '120000000');
assert.deepEqual(result.calls.setLoanRateFromAnnual, ['0', null]);
assert.equal(result.fields['loan-n'].value, '24');
assert.equal(result.fields['loan-grace'].value, '3');
assert.deepEqual(result.calls.switchTab, ['loan']);
assert.ok(result.calls.toggleGrace);
assert.equal(result.calls.calcLoan, undefined);
assert.ok(restore('?tab=loan&amount=120000000&rate=0&term=24&shared=1').calls.calcLoan);
assert.deepEqual(restore('?tab=loan&rate=24&rateUnit=monthly').calls.setLoanRateFromAnnual, ['24', 'monthly']);
assert.deepEqual(restore('?tab=loan&rateUnit=monthly').calls.setLoanRateFromAnnual, ['', 'monthly']);
assert.deepEqual(restore('?inst=loan').fields, {});
assert.deepEqual(restore('').fields, {});
console.log('Passed: URL fields and modes restore without shared=1; shared links still calculate.');
result = restore('?inst=loan&cash=100000000&mode=store&kind=extra&su=percent&sv=23500000&pv=23.5&sn=24&down=5000000');
assert.deepEqual(result.calls.setProfitUnit,['percent']);
assert.equal(result.fields['inst-profit-rate'].value,'23.5');
assert.equal(result.fields['inst-down'].value,'5000000');
console.log('Passed: percentage profit and upfront fee restore from a shared URL.');

// Generated links must keep sv in the same unit as su. Older running njs
// workers understand this format and do not need the temporary pv extension.
const buildSource = html.match(/function buildStateParams\(prefix\) \{[\s\S]*?\n\}/)[0];
for (const kind of ['purchase', 'loan']) {
  const values = {
    'inst-cash': '100000000', 'inst-profit-rate': '23',
    'inst-store-n': '12', 'inst-down': '15000000',
  };
  const state = vm.createContext({
    URLSearchParams, location: {search:''}, lastCalculatorTab:'installment',
    instKind:kind, instEntryMode:'store', instFirstPaymentNow:false,
    profitIsPercent:()=>true, rawNum:id=>values[id] || '',
    document:{
      querySelector:()=>({id:'panel-installment'}),
      getElementById:id=>({value:id==='inst-store-kind'?'extra':'',classList:{contains:()=>id==='inst-down-panel'}}),
    },
  });
  vm.runInContext(buildSource,state);
  const params=state.buildStateParams('inst');
  assert.equal(params.get('su'),'percent');
  assert.equal(params.get('sv'),'23');
  assert.equal(params.has('pv'),false);
  const roundTrip=restore('?'+params);
  assert.equal(roundTrip.fields['inst-profit-rate'].value,'23');
  assert.equal(roundTrip.fields['inst-down'].value,'15000000');
}
console.log('Passed: generated percentage URLs preserve matching units and restore in purchases and loans.');

const og = vm.createContext({calc});
vm.runInContext(readFileSync(new URL('../hesabkesh/og.js',import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace('export default { page };',''),og);
for (const basis of ['financed','cash']) {
  const amounts = {'inst-cash':'60000000', 'inst-down':'12000000', 'inst-monthly-rate':'2.5', 'inst-store-n':'12'};
  const state = vm.createContext({
    URLSearchParams, location:{search:''}, lastCalculatorTab:'installment', instKind:'purchase',
    instEntryMode:'store', instFirstPaymentNow:true, rawNum:id=>amounts[id] || '',
    document:{
      querySelector:()=>({id:'panel-installment'}),
      getElementById:id=>({value:id==='inst-store-kind'?'monthly':basis,classList:{contains:()=>id==='inst-down-panel'}}),
    }
  });
  vm.runInContext(buildSource,state);
  const params=state.buildStateParams('inst');
  params.set('shared','1');
  assert.equal(params.has('sv'),false);
  assert.equal(params.has('su'),false);
  const roundTrip=restore('?'+params);
  assert.deepEqual(roundTrip.calls.setStoreKind,['monthly']);
  assert.deepEqual(roundTrip.calls.setFirstPaymentTiming,[true]);
  assert.equal(roundTrip.fields['inst-monthly-base'].value,basis);
  for (const [id,value] of Object.entries(amounts)) assert.equal(roundTrip.fields[id].value,value);
  assert.ok(roundTrip.calls.calcInstallment);
  const query=Object.fromEntries(params);
  const preview=og.resultFromQuery(query);
  const expected=calc.installment({cash:60000000, down:12000000, mode:'payment',
    n:12, payment:basis==='cash'?5500000:5200000, firstPaymentNow:true, kind:'purchase'});
  assert.deepEqual(preview,expected);
  assert.ok(og.resultFromQuery({...query,mr:''}).error);
  assert.ok(og.resultFromQuery({...query,mr:'-2'}).error);
}
console.log('Passed: monthly seller rate and base round-trip through shared URLs and the server preview.');

result = restore('?tab=tools&tool=return');
assert.deepEqual(result.calls.switchTab,['tools']);
assert.deepEqual(result.calls.selectMoreTool,['return']);
assert.equal(result.calls.calcInstallment,undefined);
assert.equal(result.calls.calcLoan,undefined);
assert.equal(restore('?cash=10000000&mode=variable&var=6000000.5,0,6000000').fields['inst-payments-var'].value,'۶٬۰۰۰٬۰۰۰٫۵\n۰\n۶٬۰۰۰٬۰۰۰');
console.log('Passed: investment tool routing and localized variable-payment URL restoration.');

// Direct landing URLs initialize the matching calculator without overwriting shared state.
const gracePreset = 'tab=loan&type=on-balance&grace=3&gtype=accumulate';
result = restore('', gracePreset);
assert.deepEqual(result.calls.switchTab, ['loan']);
assert.deepEqual(result.calls.setLoanType, ['on-balance']);
assert.equal(result.fields['loan-grace'].value, '3');
assert.deepEqual(result.calls.setSelectIfValid, ['loan-grace-type', 'accumulate']);
result = restore('?tab=loan&type=on-principal', gracePreset);
assert.deepEqual(result.calls.setLoanType, ['on-principal']);
assert.equal(result.fields['loan-grace'], undefined);
for (const query of ['', '?utm_source=search', '?page=bank-loan']) {
  assert.deepEqual(restore(query, 'tab=loan&amount=300000000').calls.switchTab, ['loan']);
  assert.deepEqual(restore(query, 'inst=loan&cash=50000000').calls.setInstallmentKind, ['loan']);
  assert.deepEqual(restore(query, 'tab=tools&tool=return').calls.selectMoreTool, ['return']);
  assert.deepEqual(restore(query, 'tab=tools&tool=compound').calls.switchTab, ['tools']);
}
assert.deepEqual(restore('?tab=loan', 'tab=tools&tool=return').calls.switchTab, ['loan']);
assert.equal(restore('?tab=loan', 'tab=tools&tool=return').calls.selectMoreTool, undefined);
assert.deepEqual(restore('?inst=loan', 'tab=loan').calls.setInstallmentKind, ['loan']);
assert.equal(restore('?inst=loan', 'tab=loan').calls.switchTab, undefined);
assert.equal(restore('?cash=10000000&pmt=1000000&n=12', 'tab=tools&tool=return').calls.switchTab, undefined);
console.log('Passed: clean landing URLs, tracking parameters, static previews, and explicit calculator overrides.');
