importScripts('progress.js','transfer.js');
// One temporary rule per running tab. No request bodies or URLs are logged.
const cdn = 'https://*.fbcdn.net/*';
const pending = new Map();
function schedule(tabId, block) {
  const prior = pending.get(tabId) || Promise.resolve();
  const task = prior.catch(()=>{}).then(async()=>{
    const api = chrome.declarativeNetRequest;
    if(block && !await chrome.permissions.contains({origins:[cdn]}))
      throw Error('Enable media access in the popup first.');
    const rule = {
      id:tabId,
      action:{type:'block'},
      condition:{
        tabIds:[tabId],
        initiatorDomains:['facebook.com','messenger.com'],
        requestDomains:['fbcdn.net'],
        resourceTypes:['image','media']
      }
    };
    await api.updateSessionRules({removeRuleIds:[tabId],addRules:block?[rule]:[]});
  });
  pending.set(tabId,task);
  const done=()=>{if(pending.get(tabId)===task) pending.delete(tabId);};
  task.then(done,done);
  return task;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.action!=='STM_MEDIA') return;
  const id=sender.tab?.id;
  if(!Number.isInteger(id) || id<1 || sender.frameId!==0 ||
     !/^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(sender.url||'')) {
    reply({ok:false});
    return;
  }
  schedule(id,msg.block===true).then(()=>reply({ok:true}),()=>reply({ok:false}));
  return true;
});
// A navigation can destroy the content script before its finally block runs.
async function cleanup(id) {
  if(id<1) return;
  try {
    if(pending.has(id) || (await chrome.declarativeNetRequest.getSessionRules()).some(r=>r.id===id))
      await schedule(id,false);
  } catch { /* The extension may have been reloaded. */ }
}
chrome.tabs.onRemoved.addListener(id=>cleanup(id));
chrome.tabs.onUpdated.addListener((id,change)=>{
  if(change.status==='loading') cleanup(id);
});

// A background tab's page timers can be rounded to seconds. The worker
// only wakes an existing wait. All DOM and chat checks stay in that tab.
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.action!=='STM_WAIT' || !sender.tab || sender.frameId!==0) return;
  setTimeout(()=>reply(true),Math.min(1000,Math.max(20,Number(msg.ms)||50)));
  return true;
});

// Messenger changes routes without a full navigation. The sender's document
// URL may be stale. Require the exact live tab URL and the original origin.
async function sameChat(sender,url) {
  const tab=await chrome.tabs.get(sender.tab.id);
  if(tab.discarded || !url || tab.url!==url) return false;
  const live=new URL(url);
  return live.origin===new URL(sender.url).origin &&
    /^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(url) &&
    /\/t\/[^/]+\/?$/.test(live.pathname);
}
// Reserve each conversation independently across Messenger and Facebook.
let ownerQueue=Promise.resolve();
function ownerTask(fn) {
  const task=ownerQueue.then(fn);
  ownerQueue=task.catch(()=>{});
  return task;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(!['STM_CLAIM','STM_RELEASE'].includes(msg.action)) return;
  ownerTask(async()=>{
    const id=sender.tab?.id;
    const chat=new URL(msg.url).pathname.match(/\/t\/([^/]+)\/?$/)?.[1];
    if(!id || sender.frameId!==0 || !chat || !msg.token) throw Error('Invalid run.');
    const key='stmOwner:'+chat,session=chrome.storage.session;
    const owner=(await session.get(key))[key];
    if(msg.action==='STM_RELEASE') {
      if(owner?.id===id && owner.token===msg.token) await session.remove(key);
      return {ok:true};
    }
    if(!await sameChat(sender,msg.url)) throw Error('Conversation changed.');
    if(owner && owner.id!==id) {
      const other=await chrome.tabs.get(owner.id).catch(()=>null);
      if(other && !other.discarded && other.url===owner.url) {
        const handoff='stmReload'+owner.id;
        const saved=(await session.get(handoff))[handoff];
        const state=await chrome.tabs.sendMessage(owner.id,{action:'RUN_STATUS'},{frameId:0}).catch(()=>null);
        if(state?.running || saved?.expires>Date.now() || other.status==='loading' || !state)
          throw Error('This chat is already in use. Stop or close its other tab first.');
      }
    }
    if(!/^\d+$/.test(chat)) throw Error('Cannot save statistics for this chat ID.');
    await chrome.storage.local.get('stmProgress1');
    await session.set({[key]:{id,token:msg.token,url:msg.url}});
    return {ok:true};
  }).then(reply,e=>reply({ok:false,error:e.message}));
  return true;
});
chrome.tabs.onRemoved.addListener(id=>ownerTask(async()=>{
  const session=chrome.storage.session;
  const keys=Object.entries(await session.get(null)).filter(([k,v])=>k.startsWith('stmOwner:') && v.id===id).map(([k])=>k);
  if(keys.length) await session.remove(keys);
}));

// A continuation belongs to one tab and one identical URL. Consume it once.
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(!['STM_HARD_RELOAD','STM_SAVE_RELOAD','STM_TAKE_RELOAD','STM_CANCEL_RELOAD'].includes(message.action)) return;
  const tabId=sender.tab?.id;
  if(!Number.isInteger(tabId) || sender.frameId!==0 ||
     !/^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(sender.url||'')) {
    reply({ok:false});
    return;
  }
  const key='stmReload'+tabId;
  async function handle() {
    const storage=chrome.storage.session;
    if(message.action==='STM_SAVE_RELOAD') {
      if(!await sameChat(sender,message.resume?.url))
        return {ok:false,error:'The live Messenger tab changed.',changed:true};
      await storage.set({[key]:{...message.resume,armed:false,sourceDocument:sender.documentId,expires:Date.now()+120000}});
      return {ok:true};
    }
    const resume=(await storage.get(key))[key];
    if(message.action==='STM_HARD_RELOAD') {
      if(!resume || resume.armed || resume.sourceDocument!==sender.documentId ||
         !(Date.now()<resume.expires) || !await sameChat(sender,resume.url))
        return {ok:false,error:'Refresh checkpoint unavailable or chat changed.'};
      try {
        await storage.set({[key]:{...resume,armed:true}});
        await chrome.tabs.reload(tabId,{bypassCache:true});
        return {ok:true};
      } catch(error) {
        await storage.remove(key);
        throw error;
      }
    }
    await storage.remove(key);
    if(!resume?.armed || (sender.documentId && resume.sourceDocument===sender.documentId))
      return {ok:true};
    if(message.action==='STM_CANCEL_RELOAD' || !resume || !(Date.now()<resume.expires) || !await sameChat(sender,resume.url))
      return {ok:true};
    return {ok:true,resume};
  }
  handle().then(reply,error=>reply({ok:false,error:error.message}));
  return true;
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove('stmReload'+id));

// Use a short-lived, tab-scoped DevTools session only to submit the chat search.
// Never forward arbitrary commands or send keys to a different browser tab.
const searchTasks=new Set();
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.action!=='STM_SEARCH_ENTER') return;
  const id=sender.tab?.id;
  if(!Number.isInteger(id) || sender.frameId!==0 ||
      !/^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(sender.url||'') ||
      typeof msg.url!=='string' ||
      typeof msg.phrase!=='string' || !msg.phrase.trim() || msg.phrase.length>200 || searchTasks.has(id)) {
    reply({ok:false,error:'Search request rejected.'}); return;
  }
  searchTasks.add(id);
  const target={tabId:id};
  async function submit() {
    let attached=false;
    try {
      const sameTab=async()=>{
        const tab=await chrome.tabs.get(id);
        if(tab.url!==msg.url || tab.discarded) throw Error('The Messenger tab changed.');
      };
      if(!await sameChat(sender,msg.url)) throw Error('The Messenger tab changed.');
      await chrome.debugger.attach(target,'1.3'); attached=true;
      const send=(method,params)=>chrome.debugger.sendCommand(target,method,params);
      // Fixed expression: arguments are JSON data only. Require exactly one visible
      // conversation-search input, outside the actual chat/composer.
      async function guard(mode) {
        await sameTab();
        const args=JSON.stringify({mode,url:msg.url,phrase:msg.phrase});
        const expression=`(({mode,url,phrase})=>{
          if(location.href!==url) return false;
          const roots=[...document.querySelectorAll('[aria-label^="Messages in conversation"],[aria-label^="Messages in chat"]')];
          const inputs=[...document.querySelectorAll('input[placeholder="Search in conversation"]')].filter(el=>{
            const r=el.getBoundingClientRect();
            return r.width>0 && r.height>0 && !el.disabled && !el.readOnly &&
              !roots.some(root=>root.contains(el));
          });
          if(inputs.length!==1) return false;
          const input=inputs[0];
          if(mode==='select') { input.focus(); input.select(); return document.activeElement===input; }
          if(mode==='focus') return document.activeElement===input;
          return document.activeElement===input && input.value===phrase;
        })(${args})`;
        const res=await send('Runtime.evaluate',{expression,returnByValue:true});
        if(res.exceptionDetails || res.result?.value!==true) throw Error('Could not verify the conversation search field.');
      }
      await guard('select');
      await guard('focus');
      await send('Input.insertText',{text:msg.phrase});
      await new Promise(resolve=>setTimeout(resolve,300));
      await guard('verify');
      const enter={key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13};
      await send('Input.dispatchKeyEvent',{type:'keyDown',...enter,text:'\r',unmodifiedText:'\r'});
      await sameTab();
      await send('Input.dispatchKeyEvent',{type:'keyUp',...enter});
      return {ok:true};
    } catch(error) { return {ok:false,error:error.message || String(error)}; }
    finally { if(attached) await chrome.debugger.detach(target).catch(()=>{}); }
  }
  submit().then(reply,()=>reply({ok:false,error:'Browser keyboard submission failed.'})).finally(()=>searchTasks.delete(id));
  return true;
});

// Serialize updates from separate chat tabs and Statistics.
let progressQueue=Promise.resolve();
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(!['STM_VERIFIED','STM_FINISH_TIME','STM_ADJUST','STM_IMPORT_STATS','STM_PRIOR'].includes(msg.action)) return;
  const task=progressQueue.then(async()=>{
    const store=chrome.storage.local;
    const key='stmProgress1';
    const updates={};
    const data=(await store.get(key))[key]||{chats:{}};
    const id=msg.chatId;
    if(id && !/^\d+$/.test(id)) throw Error('Invalid chat ID.');
    if(msg.action==='STM_IMPORT_STATS' || msg.action==='STM_PRIOR') {
      if(sender.url!==chrome.runtime.getURL('stats.html')) throw Error('Open Statistics.');
      if(msg.action==='STM_IMPORT_STATS') {
        const {stmSource}=await store.get('stmSource');
        mergeSource(data,msg.snapshot,stmSource);
      } else {
        if(!Number.isSafeInteger(msg.prior) || msg.prior<0 || msg.prior>1e10) throw Error('Enter a nonnegative whole count.');
        if(id===null) {
          data.other=msg.prior;
          data.otherOverride=true;
        } else {
          if(typeof id!=='string' || !/^\d{1,32}$/.test(id)) throw Error('Invalid chat ID.');
          const row=data.chats[id]??={};
          row.prior=msg.prior;
          row.override=true;
        }
      }
    } else if(msg.action!=='STM_ADJUST') {
      if(!id || sender.frameId!==0 || !sender.tab) throw Error('Missing chat or tab identity.');
      // A Messenger tab can start on another Facebook route. Accept the
      // recorded owner even if the original document URL is stale.
      if(msg.owner) {
        const ownerKey='stmOwner:'+id;
        const owner=(await chrome.storage.session.get(ownerKey))[ownerKey];
        if(owner?.id!==sender.tab.id || owner.token!==msg.owner) throw Error('Chat reservation changed.');
      } else if(!/^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(sender.url||''))
        throw Error('Invalid Messenger document.');
      if(!Number.isSafeInteger(msg.started) || !Number.isSafeInteger(msg.elapsed) || msg.elapsed<0)
        throw Error('Invalid session clock.');
      // Replace the previous cumulative snapshot for this tab. The same
      // start time survives auto-refresh, whereas manual restarts get a new one.
      const clock=data.clock??={count:0,ms:0,runs:{},blocks:[]};
      const token=String(sender.tab.id);
      const old=clock.runs[token];
      const same=old && old.started===msg.started && old.id===id;
      if(old && old.started>msg.started) throw Error('Stale progress update.');
      const finish=msg.action==='STM_FINISH_TIME';
      if(finish && !same) return {ok:true,data};
      const run=same?old:{started:msg.started,id,count:0,ms:0,blockStart:0};
      if(!finish) {
        if(!Number.isSafeInteger(msg.deleted) || msg.deleted<1) throw Error('Invalid verified count.');
        if(msg.deleted<=run.count) return {ok:true,data};
        if(msg.deleted!==run.count+1) throw Error('Missing earlier session count.');
        const chat=data.chats[id]??={};
        chat.count=(chat.count||0)+1;
        if(msg.deletedDay!=null) {
          if(!validDeletedDay(msg.deletedDay)) throw Error('Invalid message date.');
          if(!chat.oldestDeleted || msg.deletedDay<chat.oldestDeleted) chat.oldestDeleted=msg.deletedDay;
        }
        // Stamp verification time in the local calendar, never the message date.
        const at=new Date(msg.started+msg.elapsed);
        const day=[at.getFullYear(),String(at.getMonth()+1).padStart(2,'0'),String(at.getDate()).padStart(2,'0')].join('-');
        const dailyKey='stmDay:'+day;
        const daily=(await store.get(dailyKey))[dailyKey]||{};
        daily[id]=(daily[id]||0)+1;
        updates[dailyKey]=daily;
        clock.count++;
        run.count=msg.deleted;
      }
      clock.ms+=Math.max(0,msg.elapsed-run.ms);
      run.ms=Math.max(run.ms,msg.elapsed);
      if(!finish && run.count%25===0 && run.ms>run.blockStart) {
        clock.blocks=[...clock.blocks.slice(-99),run.ms-run.blockStart];
        run.blockStart=run.ms;
      }
      clock.runs[token]=run;
      delete data.samples;
    } else {
      if(sender.url!==chrome.runtime.getURL('stats.html')) throw Error('Open Statistics.');
      if(msg.total!==null && (!Number.isSafeInteger(msg.total) || msg.total<1))
        throw Error('Enter a positive whole number or leave the field empty.');
      if(msg.library) {
        const {items,anchors,total,skipped}=msg.library;
        if(!Array.isArray(items) || !Array.isArray(anchors) || items.length!==anchors.length ||
           items.reduce((n,item)=>n+item.count,0)!==msg.total || total!==msg.total) throw Error('Invalid import.');
        updates.stmLibrary={items,skipped,total,version:crypto.randomUUID()};
        updates.stmAnchors=anchors;
        data.overallTotal=total;
      } else {
        if(msg.forget) {
          updates.stmLibrary=null;
          updates.stmAnchors=null;
        }
        data.overallTotal=msg.total;
      }
    }
    await store.set({...updates,[key]:data});
    return {ok:true,data};
  });
  progressQueue=task.catch(()=>{});
  task.then(reply,e=>reply({ok:false,error:e.message}));
  return true;
});

chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.action==='STM_LINK') {
    const task=progressQueue.then(async()=>{
      if(sender.url!==chrome.runtime.getURL('popup.html')) throw Error('Open the popup.');
      const tab=await chrome.tabs.get(msg.tabId);
      const id=new URL(tab.url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
      if(!id || tab.url!==msg.url || !tab.active) throw Error('Chat changed.');
      const {stmLibrary:library}=await chrome.storage.local.get('stmLibrary');
      if(!library || library.version!==msg.version) throw Error('Import changed. Reopen the popup.');
      const selected=library.items.find(item=>item.slot===msg.slot);
      if(msg.slot!==null && !selected) throw Error('Unknown conversation.');
      const old=library.items.find(item=>liveId(item,library)===id);
      if(old) old.link='';
      if(selected) selected.link=id;
      library.version=crypto.randomUUID();
      await chrome.storage.local.set({stmLibrary:library});
      return {ok:true};
    });
    progressQueue=task.catch(()=>{});
    task.then(reply,e=>reply({error:e.message}));
    return true;
  }
  if(msg.action!=='STM_DATE_LOOKUP') return;
  async function lookup() {
    if(!sender.tab || sender.frameId!==0 || !/^\d{4}-\d\d-\d\d$/.test(msg.day) ||
        !await sameChat(sender,msg.url)) return {};
    const id=new URL(msg.url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
    if(!id) return {};
    const {stmLibrary:library,stmAnchors}=await chrome.storage.local.get(['stmLibrary','stmAnchors']);
    const item=library?.items.find(i=>liveId(i,library)===id);
    if(!item?.terms) return {};
    return {anchors:nearestAnchors(stmAnchors[item.slot],msg.day,msg.minute)};
  }
  lookup().then(reply,()=>reply({}));
  return true;
});
function nearestAnchors(terms,day,minute) {
  const automatic=Number.isInteger(minute);
  const target=new Date(day+'T00:00:00');
  target.setMinutes(automatic?minute:720);
  const distance=([t])=>Math.abs(t-target)/60000;
  const score=row=>distance(row)+row[1]*(automatic?15:60)+Math.min(50,row[3]);
  const seen=new Set(),anchors=[];
  for(const row of terms.filter(r=>!automatic || distance(r)<1440).sort((a,b)=>score(a)-score(b))) {
    const [stamp,own,word,count]=row;
    if(seen.has(word)) continue;
    seen.add(word);
    const date=new Date(stamp);
    const local=new Date(stamp-date.getTimezoneOffset()*60000).toISOString();
    anchors.push([local.slice(0,10),local.slice(11,16),own,'',word,count]);
    if(anchors.length===6) break;
  }
  return anchors;
}
