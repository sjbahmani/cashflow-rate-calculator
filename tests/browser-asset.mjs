import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Load the shipped script, including every packed module and classic global,
// against a small DOM fixture before DOMContentLoaded. This catches packaging
// scope/order errors that isolated calculation tests cannot detect.
const elements=new Map();
function element() {
 const children=[], selectors=new Map();
 return {value:'',dataset:{},style:{},children,
  addEventListener(){},setAttribute(){},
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
console.log('Passed: shipped browser asset loads all modules and global handlers in order, exposes shared calculation helpers, and initializes investment inputs.');
