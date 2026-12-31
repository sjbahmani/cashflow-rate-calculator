import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Load the shipped script, including every packed module and classic global,
// against a small DOM fixture before DOMContentLoaded. This catches packaging
// scope/order errors that isolated calculation tests cannot detect.
const elements=new Map();
function element() {
 const children=[], selectors=new Map(), listeners=new Map(), attributes=new Map();
 return {value:'',dataset:{},style:{},children,
  addEventListener(type,fn){listeners.set(type,fn);},
  dispatch(type){listeners.get(type)({preventDefault(){}});},
  requestSubmit(){this.dispatch('submit');},
  setAttribute(key,value){attributes.set(key,value);},getAttribute(key){return attributes.get(key);},
  classList:{add(){},remove(){},toggle(){}},focus(){},getBoundingClientRect(){return {top:0};},
  replaceChildren(...items){children.splice(0,children.length,...items);},
  append(child){children.push(child);},
  querySelector(selector){if(!selectors.has(selector))selectors.set(selector,element());return selectors.get(selector);},
  querySelectorAll(){return [];},
 };
}
const ready=[];
const document={
 body:{dataset:{rendered:'server'}},
 addEventListener(event,fn){if(event==='DOMContentLoaded')ready.push(fn);},
 getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},
 querySelector:()=>element(),querySelectorAll:()=>[],createElement:element,
};
const context=vm.createContext({document,URL,URLSearchParams,Intl,Date,console,location:{href:'https://hesabkesh.ir/',search:'',hash:''},addEventListener(){}});
context.window=context;
vm.runInContext(fs.readFileSync('hesabkesh/browser.js','utf8'),context);
assert.ok(ready.length>=3,'register the original UI initialization callbacks');
for(const name of ['calcInstallment','calcLoan','switchTab','restoreFromUrl','selectMoreTool','setCompoundMode','formatPaymentLines']) assert.equal(typeof context[name],'function',name);
assert.equal(context.calc.loan({amount:120000000,rateAnn:0,n:24,grace:0,loanType:'on-balance'}).payment,5000000);
assert.ok(elements.get('investment-final-date').value,'investment date initialization runs');
assert.equal(elements.get('investment-deposits').children.length,1);
// Exercise the form through the shipped handlers, including the query state
// used when copying a receipt and when opening a previously shared link.
const field=id=>document.getElementById('compound-'+id);
context.switchTab=name=>assert.equal(name,'tools');
context.matchMedia=()=>({matches:false});
let query;
context.syncUrl=()=>{query=new URLSearchParams();context.moreToolsState(query);};
context.loadCompoundExample(5000000);
assert.equal(field('monthly').value,'۵٬۰۰۰٬۰۰۰');
assert.equal(field('total').textContent,'۱۶۰٬۰۰۰٬۰۰۰ تومان');
assert.equal(field('profit').textContent,'۳۳٬۸۸۴٬۶۲۸ تومان');
assert.equal(field('simple').textContent,'۱۹۰٬۶۰۰٬۰۰۰ تومان');
assert.equal(field('final').children[0].textContent,'۱۹۳٬۸۸۴٬۶۲۸');
assert.match(field('chart').getAttribute('aria-label'),/۱۶۰٬۰۰۰٬۰۰۰/);
context.setCompoundMode('amount');
context.syncUrl();
const shared=query;
assert.equal(shared.get('monthly'),'5000000');
assert.equal(shared.get('yield'),'2000000');
field('form').dispatch('reset');
assert.equal(field('monthly').value,'');
assert.equal(query.has('monthly'),false);
shared.set('shared','1');
context.restoreMoreTools(shared);
assert.equal(field('monthly').value,'۵٬۰۰۰٬۰۰۰');
assert.equal(field('final').children[0].textContent,'۱۹۳٬۸۸۴٬۶۲۸');
assert.equal(field('result').hidden,false);
for(const invalid of ['-۱','متن','۹۹۹۹۹۹۹۹۹۹۹۹۹۹۹۹']) {
  field('monthly').value=invalid;
  field('form').requestSubmit();
  assert.equal(field('result').hidden,true);
  assert.equal(field('monthly').getAttribute('aria-invalid'),'true');
}
field('example').dispatch('click');
assert.equal(field('monthly').value,'');
assert.equal(field('monthly-row').hidden,true);
assert.equal(field('total-row').hidden,true);
assert.equal(field('final').children[0].textContent,'۱۲۶٬۸۲۴٬۱۷۹');
console.log('Passed: shipped browser asset loads all modules and global handlers in order, exposes shared calculation helpers, and initializes investment inputs.');
