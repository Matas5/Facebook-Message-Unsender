const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('fs');
const box=()=>({width:10,height:10,left:0,top:0});
function element(text,click) {
 return {innerText:text,click,matches:()=>false,dispatchEvent(){},getAttribute:()=>null,getBoundingClientRect:box};
}
let observer,reads=0,scans=0,rows=[],page=0,position=800,overlay,selected,submitted=[];
const more=element('More',()=>overlay=menu);
const action=element('Unsend message',()=>overlay=dialog);
const button=element('Unsend',()=>{submitted.push(selected);overlay=null;
 if(selected%20===0 && submitted.filter(n=>n===selected).length===1) return;
 const row = rows.find(r=>r.id===selected);
 if(selected%2) row.getAttribute=()=> 'Message sent '+selected+' by You: You unsent a message';
 else rows=rows.filter(r=>r!==row);
 if(selected%2)observer?.([{type:'attributes',target:row}]);
 else observer?.([{addedNodes:[],removedNodes:[row]}]);});
const menu={...element(''),querySelectorAll:()=>[action]};
const dialog={...element('Everyone will see'),isConnected:true,contains:b=>b===button,querySelectorAll:q=>q.includes('radio')?[]:[button]};
const root={isConnected:true,clientHeight:400,scrollHeight:1200,getAttribute:()=> 'Messages in conversation with Test',querySelectorAll:()=>{scans++;return rows},querySelector:()=>rows[0],contains:e=>rows.includes(e),
 get scrollTop(){return position},set scrollTop(n){position=n;if(n===0 && page<pages){page++;addPage();position=700}}};
function addPage(){
 for(let i=0;i<5;i++){
 const id=page*5+i, incoming=page===2;
 rows.unshift({id,nodeType:1,matches:()=>true,compareDocumentPosition(other){return id>other.id?4:2},...element(''),matches:()=>true,parentElement:root,contains:()=>false,scrollIntoView(){selected=id},querySelector:()=>null,querySelectorAll:()=>[more],getAttribute:()=> (++reads,'Message sent '+id+' by '+(incoming?'Other':'You')+': test message here')});observer?.([{addedNodes:[rows[0]],removedNodes:[]}]);
 }
}
addPage();
const ctx={window:{getComputedStyle:()=>({})},chrome:{runtime:{id:'test',onMessage:{addListener(){}}}},document:{addEventListener(){},removeEventListener(){},elementFromPoint:()=>null,querySelector:()=>root,querySelectorAll:q=>overlay && q.includes(overlay===menu?'menu':'dialog')?[overlay]:[],getElementById:()=>({firstElementChild:{},lastElementChild:{style:{}}})},location:{pathname:'/t/42'},setTimeout:fn=>queueMicrotask(fn),getComputedStyle:e=>({overflowY:e===root?'auto':'visible'}),MouseEvent:class{},PointerEvent:class{}};
const pages=Number(process.argv[2]||80);
ctx.MutationObserver=class{constructor(cb){observer=cb}observe(){}takeRecords(){return []}disconnect(){observer=null}};
ctx.NodeFilter={SHOW_ELEMENT:1,FILTER_ACCEPT:1,FILTER_SKIP:3};
ctx.Node={DOCUMENT_POSITION_FOLLOWING:4};
ctx.document.createTreeWalker=r=>{
 let arr=r===root?rows:[r],i=-1;
 return {set currentNode(el){i=arr.indexOf(el)},nextNode(){return arr[++i]},previousNode(){return arr[--i]}};
};
let saved,refreshes=0,menuMiss=0;
const original=rows.find(r=>r.id===1);
original.querySelectorAll=()=>menuMiss++<40?[]:[more];
ctx.location.reload=()=>assert.fail("ordinary reload");
let verified=0;
const history={local:{get:async()=>({}),set:async()=>{}},read:()=>({tracked:verified}),
  send:async m=>{assert.equal(m.deleted,++verified);return {ok:true,data:{chats:{42:{count:verified}}}}}};
ctx.chrome.storage={local:history.local};
ctx.chrome.runtime.sendMessage=async m=>{if(m.action==="STM_HARD_RELOAD")refreshes++;if(m.action==='STM_VERIFIED')return history.send(m);if(m.resume)saved=m.resume;return {ok:true}};
const scripts=require('../manifest.json').content_scripts[0].js;
vm.runInNewContext(scripts.map(file=>fs.readFileSync(file,'utf8')).join('\n'),ctx);
(async()=>{
 assert.ok(ctx.matchesOwnSearchResult('Example Sender\nhello\n3 years ago','Example Sender','hello'));
 assert.ok(!ctx.matchesOwnSearchResult('Other\nhello\n3 years ago','Example Sender','hello'));
 assert.ok(!ctx.matchesOwnSearchResult('Example Sender\nhello again\n3 years ago','Example Sender','hello'));
 let config={stopAtLimit:false,senderName:'Example Sender'};
 for(let cycle=1;cycle<=2;cycle++){
 const marker=saved ? rows.find(r=>r.getAttribute('aria-label')===saved.target.fullLabel) : null;
 const result=await ctx.run(false,1,false,false,true,false,false,!!saved,config,marker,false);
 assert.equal(result,null);assert.equal(history.read("42").tracked,cycle*50);
 assert.ok(menuMiss>40);
 assert.equal(new Set(submitted).size,cycle*50);
 assert.ok(!submitted.some(n=>n>=10 && n<=14));
 if(cycle===1)assert.equal(submitted.filter(n=>n===0).length,2);
 else assert.equal(saved.started,config.started);assert.equal(saved.deleted,cycle*50);assert.equal(refreshes,cycle);
 config=saved;console.log('Verified checkpoint',saved.deleted,'after',saved.submitted,'submissions');
 }
 // Simulate automatic handoff from an unsent checkpoint. Three outgoing rows
 // after the placeholder share its minute and must still be processed.
 verified=0;submitted=[];saved=null;page=pages;
 const makeRow=(id,time,body='test message here')=>({id,nodeType:1,isConnected:true,
   ...element(''),matches:()=>true,parentElement:root,contains:()=>false,
   compareDocumentPosition(other){return rows.indexOf(this)<rows.indexOf(other)?4:2},
   scrollIntoView(){selected=id},querySelector:()=>null,querySelectorAll:()=>[more],
   getAttribute:()=>`Message sent October 26, 2026, ${time} PM by You: ${body}`});
 rows=[makeRow(2001,'12:42')];
 for(let i=0;i<47;i++) rows.push(makeRow(2101+i,'12:43'));
 const boundary=makeRow(9999,'12:44','Deleted message');rows.push(boundary);
 rows.push(makeRow(9998,'12:44','Deleted message'));
 for(let i=0;i<3;i++) rows.push(makeRow(3001+i,'12:44'));
 rows.push(makeRow(4001,'12:45'));
 await ctx.run(false,1,false,false,true,false,false,true,{senderName:'Example Sender'},boundary,false,null,false,true);
 assert.ok([3001,3002,3003].every(id=>submitted.includes(id)));
 assert.ok(!submitted.includes(4001));
 assert.ok(submitted.includes(2101));
 console.log('Automatic deleted-boundary handoff processes same-minute and older messages');
 // A missing checkpoint can also be bracketed by a later incoming message.
 // The automatic handoff must process outgoing messages up to that boundary.
 verified=0;submitted=[];saved=null;page=pages;
 rows=[makeRow(5001,'9:00')];
 for(let i=0;i<47;i++) rows.push(makeRow(5101+i,'10:00'));
 for(let i=0;i<3;i++) rows.push(makeRow(6001+i,'4:13'));
 const incoming=makeRow(9997,'4:18');
 incoming.getAttribute=()=> 'Message sent October 26, 2026, 4:18 PM by Other: later message';
 rows.push(incoming,makeRow(7001,'4:19'));
 await ctx.run(false,1,false,false,true,false,false,true,{senderName:'Example Sender'},incoming,false,null,false,true);
 assert.ok([6001,6002,6003].every(id=>submitted.includes(id)));
 assert.ok(!submitted.includes(7001));
 assert.ok(!submitted.includes(9997));
 console.log('Automatic overlap handoff handles a later incoming boundary');
 // The later row is a navigation aid. A newer outgoing row is outside the
 // checkpoint even if the original message is missing after the refresh.
 verified=0;submitted=[];saved=null;
 const later=makeRow(8003,'4:18'),earlier=makeRow(8001,'4:12');
 earlier.getAttribute=()=> 'Message sent October 26, 2026 at 4:12 PM by You: earlier message';
 rows=[earlier,makeRow(8002,'4:13'),later];
 const target={fullLabel:'Message sent October 26, 2026, 4:13 PM by You: saved message'};
 await ctx.run(false,1,false,false,true,false,false,true,{senderName:'Example Sender',target},later,false,null,false,true);
 assert.deepEqual(submitted,[8002,8001]);
 const today=ctx.messageMinute('Message sent Today at 12:01 AM by You: new');
 const yesterday=ctx.messageMinute('Message sent Yesterday at 11:59 PM by You: older');
 assert.equal(today-yesterday,120000);
 assert.equal(ctx.messageMinute('Message sent Today at 26:59 by You: invalid'),null);
 console.log('Resume handles relative times and excludes newer outgoing rows');
})();
