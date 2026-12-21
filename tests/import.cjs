const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const listeners=[],state={};
const url='https://www.facebook.com/messages/e2ee/t/42';
const sender={tab:{id:1},url,frameId:0};
const local={get:async()=>structuredClone(state),set:async values=>Object.assign(state,structuredClone(values))};
const context={Blob,TextDecoder,URL,crypto:require('node:crypto'),importScripts(){},
  chrome:{storage:{local},tabs:{onRemoved:{addListener(){}},onUpdated:{addListener(){}},get:async()=>({url,active:true})},
  runtime:{getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener:f=>listeners.push(f)}}}};
const read=file=>fs.readFileSync(file,'utf8');
vm.runInNewContext(['progress.js','export.js','background.js'].map(read).join('\n'),context);
const send=(msg,from=sender)=>new Promise(resolve=>{
  assert(listeners.some(listener=>listener(msg,from,resolve)===true));
});
const adjust=params=>send({action:'STM_ADJUST',...params},{url:context.chrome.runtime.getURL('stats.html')});
const file=(path,text)=>({name:path.split('/').pop(),webkitRelativePath:path,text:async()=>text});
const part=file('inbox/example_5/message_1.json',JSON.stringify({title:'Example',messages:[
  {sender_name:'Example User',content:'sent words',timestamp_ms:Date.parse('2021-03-01T12:05:00')},
  {sender_name:'Other',content:'oranges here',timestamp_ms:Date.parse('2021-03-01T12:04:00')}]}));
const names=new Set(['example user']);
(async()=>{
  const html='<h1>Title</h1><section><h2 class="_a6-i">Example User</h2><div class="_2ph_ _a6-p"><div><div></div><div>Weather today</div></div></div><footer>Mar 01, 2021 12:05:00 pm</footer></section>';
  const parsed=context.parsePart(html,'html',names);
  assert.equal(parsed.count,1);
  assert.equal(parsed.candidates[0][2],'weather');
  assert.throws(()=>context.selectParts([part,part]),/Duplicate/);
  assert.throws(()=>context.selectParts([part,file('other/message_2.html',html)]),/single format/);
  const library=await context.buildIndex([part,file('inbox/example_5/message_2.json',await part.text())],names,()=>{});
  assert.equal(library.total,2);
  assert.equal(library.items.length,1);
  assert(!JSON.stringify(library).includes('oranges here'));
  assert.equal(context.progressEstimate().rate,null);
  assert.equal((await adjust({total:-1})).ok,false);
  assert((await adjust({total:500000})).ok);
  for(let deleted=1;deleted<=5;deleted++) assert((await send({action:'STM_VERIFIED',chatId:'42',started:1000,elapsed:deleted*2000,deleted})).ok);
  // A lost worker reply can cause the content script to resend a committed update.
  assert((await send({action:'STM_VERIFIED',chatId:'42',started:1000,elapsed:10000,deleted:5})).ok);
  assert.equal(state.stmProgress1.clock.count,5);
  assert.equal(Object.values(context.combinedDays(state)).reduce((n,row)=>n+row['42'],0),5);
  assert.equal(context.progressEstimate(state.stmProgress1).rate,1800);
  assert.equal(context.progressEstimate(state.stmProgress1).left,499995);
  library.items[0].count=library.total=7;
  assert((await adjust({library,total:7})).ok);
  const lookup={action:'STM_DATE_LOOKUP',url,day:'2021-03-01',minute:725};
  assert.equal((await send(lookup)).anchors,undefined);
  assert((await send({action:'STM_LINK',slot:0,tabId:1,url,version:state.stmLibrary.version},{url:context.chrome.runtime.getURL('popup.html')})).ok);
  assert.equal((await send(lookup)).anchors[0][4],'oranges');
  assert.equal((await send({...lookup,url:url+'9'})).anchors,undefined);
  assert.equal(context.progressEstimate(state.stmProgress1).left,2);
  assert((await send({action:'STM_VERIFIED',chatId:'42',started:1000,elapsed:12000,deleted:6})).ok);
  assert.equal(context.chatForecast(state.stmLibrary.items[0],state.stmLibrary,state.stmProgress1,1800).left,1);
  assert((await adjust({forget:true,total:null})).ok);
  assert.equal(state.stmAnchors,null);
  assert.equal(state.stmLibrary,null);
  assert.equal(context.progressEstimate(state.stmProgress1).tracked,6);
  console.log('Import, matching, progress, date lookup and removal passed.');
})();
