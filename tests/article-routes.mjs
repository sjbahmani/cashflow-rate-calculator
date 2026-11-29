import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import calc from '../hesabkesh/calc.js';
import pages from '../hesabkesh/pages.js';
const html=fs.readFileSync('hesabkesh/index.html','utf8');
const context=vm.createContext({fs:{readFileSync:()=>html},calc,pages});
vm.runInContext(fs.readFileSync('hesabkesh/og.js','utf8').replace(/^import .*;$/gm,'').replace('export default { page };',''),context);
function request(path,args={}) {
 const headersOut={};let status,body;
 context.page({uri:path,args,headersOut,variables:{document_root:'.',request_uri:path+'?'+new URLSearchParams(args)},return(s,b){
  status=s;
  // njs uses the second argument as the destination for redirect statuses.
  if([301,302,303,307,308].includes(s)) {
   assert.ok(typeof b==='string' && b.length,'redirect must pass its destination to r.return');
   headersOut.Location=b;
  } else body=b;
 },error:assert.fail});
 return {status,body,headers:headersOut};
}
const ids=[...html.matchAll(/<article class="card article-card" id="([^"]+)"/g)].map(m=>m[1]);
for(const id of ids) {
 const path='/articles/'+id.slice(8);
 for(const previous of ['/',...Object.keys(pages)]) {
  const legacy=request(previous,{tab:'articles',article:id});
  assert.equal(legacy.status,301);
  assert.equal(legacy.headers.Location,path);
  const inputs={tab:'articles',article:id,cash:'100000000',pmt:'10000000',n:'12',down:'15000000',var:'1,0,2',shared:'1'};
  const result=request(previous,inputs);
  assert.equal(result.status,301);
  const target=new URL(result.headers.Location,'https://hesabkesh.ir');
  for(const [key,value] of Object.entries(inputs)) if(!['tab','article'].includes(key)) assert.equal(target.searchParams.get(key),value,'preserve legacy input '+key);
  assert.equal(request(target.pathname,Object.fromEntries(target.searchParams)).status,200);
 }
 const clean=request(path);
 assert.equal(clean.status,200);
 assert.ok(clean.body.includes('href="https://hesabkesh.ir'+path+'"'));
 for(const [,href] of clean.body.matchAll(/(?:href|src)="([^"]+)"/g)) {
  const target=new URL(href,'https://hesabkesh.ir'+path);
  if(/\.(css|png|svg|woff2)$/.test(target.pathname)) assert.ok(!target.pathname.startsWith('/articles/'),'article assets must resolve at the site root');
 }
}
assert.equal(request('/articles/not-found').status,404);
assert.equal(request('/',{tab:'articles'}).headers.Location,'/articles');
const index=request('/articles');
assert.equal(index.status,200);
for(const id of ids) assert.ok(index.body.includes('href="/articles/'+id.slice(8)+'"'));
// Calculator states must continue to reach the renderer on every existing route.
for(const path of ['/',...Object.keys(pages)]) {
 for(const args of [
  {inst:'loan',cash:'100000000',pmt:'10000000',n:'12',down:'15000000',shared:'1'},
  {tab:'loan',amount:'120000000',rate:'23',term:'24',grace:'3',gtype:'accumulate',shared:'1'},
  {cash:'100000000',mode:'variable',var:'10000000,0,30000000,80000000',shared:'1'},
  {cash:'100000000',mode:'store',kind:'extra',su:'percent',sv:'23',sn:'12',down:'15000000',shared:'1'},
 ]) {
  const response=request(path,args);
  assert.equal(response.status,200);
  assert.equal(response.headers.Location,undefined,'never redirect calculation inputs');
  assert.ok(response.body.includes('noindex, follow'));
  assert.ok(response.body.includes('نرخ مؤثر سالانه'));
 }
}
console.log('Passed: old article redirects preserve inputs, clean article assets and index, unknown article 404, and shared calculator URLs on all existing landing routes.');
