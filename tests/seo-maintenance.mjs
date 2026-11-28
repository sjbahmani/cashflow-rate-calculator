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
const urls=['/',...Object.keys(pages),'/about',...articleIds.map(id=>'/?tab=articles&article='+id)];
for(const uri of urls){
 const url=new URL(uri,'https://hesabkesh.ir');let html;
 context.page({uri:url.pathname,args:Object.fromEntries(url.searchParams),variables:{document_root:'.',request_uri:uri},headersOut:{},return(status,body){assert.equal(status,200);html=body;},error:assert.fail});
 for(const [,href] of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)){
  const target=new URL(href.replaceAll('&amp;','&'),url);
  if(target.origin!==url.origin || !target.searchParams.has('article'))continue;
  assert.equal(target.pathname,'/','article links must use the canonical root path');
  assert.equal(target.searchParams.get('tab'),'articles');
 }
 for(const [,asset,token] of html.matchAll(/(?:src|href)="\.\/([a-z0-9-]+\.(?:css|js))\?v=([^"]+)"/g)){
  const expected=createHash('sha256').update(fs.readFileSync(new URL(asset,root))).digest('hex').slice(0,10);
  assert.equal(token,expected,'stale asset version: '+asset);
 }
 assert.ok(html.includes('دربارهٔ حساب‌کش') || uri==='/about');
}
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
assert.equal(calc.loan({amount:120000000,rateAnn:0,n:24,grace:0,loanType:'on-balance'}).payment,5000000);
assert.equal(calc.loan({amount:300000000,rateAnn:0,n:120,grace:0,loanType:'on-balance'}).payment,2500000);
console.log('Passed: canonical article links on every page, actual content-based asset versions, module syntax, and independently checked guide examples.');
console.log('Calculator template payload: '+Buffer.byteLength(template)+' bytes ('+gzipSync(template).length+' bytes gzip).');
