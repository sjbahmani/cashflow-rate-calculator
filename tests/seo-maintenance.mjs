import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import pages from '../hesabkesh/pages.js';
import calc from '../hesabkesh/calc.js';
const root=new URL('../hesabkesh/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root),'utf8');
const template=read('index.html');
const context=vm.createContext({fs:{readFileSync:path=>read(path.endsWith('/about.html')?'about.html':'index.html')},calc,pages});
vm.runInContext(read('og.js').replace(/^import .*;$/gm,'').replace('export default { page };',''),context);
const articleIds=[...template.matchAll(/<article class="card article-card" id="([^"]+)"/g)].map(m=>m[1]);
const urls=['/',...Object.keys(pages),'/about','/articles',...articleIds.map(id=>'/articles/'+id.slice(8))];
for(const uri of urls){
 const url=new URL(uri,'https://hesabkesh.ir');let html;
 context.page({uri:url.pathname,args:Object.fromEntries(url.searchParams),variables:{document_root:'.',request_uri:uri},headersOut:{},return(status,body){assert.equal(status,200);html=body;},error:assert.fail});
 const headings=[...html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/g)]
  .map(m=>m[1].replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim());
 assert.equal(new Set(headings).size,headings.length,'duplicate heading text on '+uri);
 const scripts=[...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(m=>m[1]);
 if(uri==='/' || Object.hasOwn(pages,uri)) {
  assert.equal(scripts.length,1,'calculator should load one browser asset');
  assert.match(scripts[0],/browser\.js\?v=/);
 } else assert.equal(scripts.length,0,'content pages do not load calculator JavaScript');
 for(const [,href] of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)){
  const target=new URL(href.replaceAll('&amp;','&'),url);
  if(target.origin!==url.origin)continue;
  assert.ok(urls.includes(target.pathname), 'broken link from '+uri+' to '+href);
  assert.equal(target.search, '', 'internal navigation must use clean URLs: '+href);
 }
 for(const [,asset,token] of html.matchAll(/(?:src|href)="\.\/([a-z0-9-]+\.(?:css|js))\?v=([^"]+)"/g)){
  const expected=createHash('sha256').update(fs.readFileSync(new URL(asset,root))).digest('hex').slice(0,10);
  assert.equal(token,expected,'stale asset version: '+asset);
 }
 assert.ok(html.includes('دربارهٔ حساب کش') || uri==='/about');
}
const bundleCheck=spawnSync(process.execPath,['scripts/build-browser.mjs','--check'],{encoding:'utf8'});
assert.equal(bundleCheck.status,0,bundleCheck.stderr);
for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.js'))){
 const check=spawnSync('node',['--check',new URL(name,root).pathname],{encoding:'utf8'});assert.equal(check.status,0,check.stderr);
 for(const [,dep,token] of read(name).matchAll(/from\s+['"]\.\/([a-z0-9-]+\.js)\?v=([^'"]+)['"]/g)){
  const expected=createHash('sha256').update(fs.readFileSync(new URL(dep,root))).digest('hex').slice(0,10);
  assert.equal(token,expected,'stale import version: '+name+' -> '+dep);
 }
}
const install=calc.installment({cash:80000000,down:20000000,payment:5800000,n:12,mode:'payment',kind:'purchase'});
assert.equal(install.totalPaid,89600000);assert.equal(install.extra,9600000);assert.equal(install.financedAmount,60000000);
const phone=calc.installment({cash:60000000,down:0,payment:6200000,n:12,mode:'payment',kind:'purchase'});
assert.equal(phone.totalPaid,74400000);assert.equal(phone.extra,14400000);
const fee=calc.installment({cash:50000000,down:3000000,payment:5000000,n:12,mode:'payment',kind:'loan'});
assert.equal(fee.totalPaid,63000000);assert.equal(fee.extra,13000000);assert.equal(fee.financedAmount,47000000);
assert.equal(calc.fmtPct(fee.ear), '۵۹٫۶٪');
const graceExample = { amount:120000000, rateAnn:18, n:24, grace:3, loanType:'on-balance' };
const accumulated = calc.loan({ ...graceExample, graceType:'accumulate' });
const interestOnly = calc.loan({ ...graceExample, graceType:'interest-only' });
assert.deepEqual([accumulated, interestOnly].map(result => [
 Math.round(result.gracePmt), Math.round(result.payment), Math.round(result.totalPaid), calc.fmtPct(result.ear),
]), [[0, 7010081, 147211697, '۱۹٫۶٪'], [1800000, 6703859, 146181048, '۱۹٫۶٪']]);
assert.equal(calc.loan({amount:120000000,rateAnn:0,n:24,grace:0,loanType:'on-balance'}).payment,5000000);
assert.equal(calc.loan({amount:300000000,rateAnn:0,n:120,grace:0,loanType:'on-balance'}).payment,2500000);
for (const [amount, fee1, fee2, fee10, total] of [
  [300000000, 12000000, 10800000, 1200000, 366000000],
  [350000000, 14000000, 12600000, 1400000, 427000000]
]) {
  const payments = calc.marriageSchedule(amount);
  assert.equal(payments.length,120);
  assert.deepEqual([payments[0],payments[12],payments[108]],[fee1,fee2,fee10]);
  for (let year=0; year<10; year++) {
    const principal = payments.slice(12*year+1, 12*year+12);
    assert.ok(principal.every(value=>Number.isInteger(value) && Math.abs(value-amount/110)<1));
    assert.equal(principal.reduce((a,b)=>a+b),amount/10);
  }
  const receipt=calc.installment({cash:amount,down:0,kind:'loan',mode:'variable',varPayments:payments});
  assert.equal(receipt.totalPaid,total);
  assert.equal(receipt.extra,total-amount);
}
for (const [months,payment,total] of [[6,11200000,67200000],[12,6200000,74400000],[24,3700000,88800000]]) {
  const receipt=calc.installment({cash:60000000,down:0,kind:'purchase',mode:'store',
    storeKind:'monthly',monthlyBase:'financed',storeN:months,storeValue:2});
  assert.equal(receipt.payment,payment);
  assert.equal(receipt.totalPaid,total);
}
const bank = {amount:500000000,rateAnn:23,n:60,grace:0};
for (const [method, payment, extra, rate] of [
  ['on-balance',14095236,345714133,'۲۵٫۶٪'], ['on-principal',17916667,575000000,'۴۱٫۹٪']
]) {
  const result=calc.loan({...bank,loanType:method});
  assert.deepEqual([Math.round(result.payment),Math.round(result.extra),calc.fmtPct(result.ear)],[payment,extra,rate]);
}
console.log('Passed: canonical article links on every page, actual content-based asset versions, module syntax, and independently checked guide examples.');
console.log('Calculator template payload: '+Buffer.byteLength(template)+' bytes ('+gzipSync(template).length+' bytes gzip).');

// Validate the amounts printed in the fully rendered term comparison even
// before the browser script runs. Keep the clean route on the same method.
const loanPage = pages['/bank-loan'];
const example = new URLSearchParams(loanPage.preset);
assert.equal(example.get('type'),'on-balance');
assert.equal(example.get('amount'),'100000000');
assert.equal(example.get('rate'),'23');
const termTable = loanPage.body.match(/<table class="guide-table loan-term-table">([\s\S]*?)<\/table>/)[1];
const terms = [...termTable.matchAll(/<th scope="row">([۰-۹]+) ماه<\/th>(.*?)<\/tr>/g)];
assert.deepEqual(terms.map(m=>calc.parseNumberInput(m[1])),[12,24,36,48,60]);
for (const [,months,cells] of terms) {
  const values = [...cells.matchAll(/<td>([^<]+)<\/td>/g)].map(m=>calc.parseNumberInput(m[1]));
  const result = calc.loan({amount:100000000,rateAnn:23,loanType:'on-balance',n:calc.parseNumberInput(months),grace:0});
  assert.deepEqual(values,[result.payment,result.extra,result.totalPaid].map(Math.round));
}
console.log('Passed: loan term comparison matches monthly payments, interest and total repayment.');
