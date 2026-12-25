const byId = id => document.getElementById(id);
const tab = chrome.tabs.query({active:true,currentWindow:true}).then(([t])=>t);
byId('Stats').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('stats.html')});
const background=byId('Background');
background.checked=localStorage.background!=='no';
background.onchange=()=>{localStorage.background=background.checked?'yes':'no';};
const speed = byId('Speed'), pause = byId('Delay');
speed.value = localStorage.speed === 'normal' ? 'normal' : 'fast';
pause.value = localStorage.delay || (speed.value==='fast' ? 1 : 5);
speed.onchange = () => {
  localStorage.speed = speed.value;
  localStorage.delay = pause.value = speed.value==='fast' ? 1 : 5;
};
pause.onchange = () => {
  if(pause.value && pause.checkValidity()) localStorage.delay = pause.value;
};
const media = byId('Media');
const access = {origins:['https://*.fbcdn.net/*']};
chrome.permissions.contains(access).then(granted=>{
  media.checked = granted && localStorage.skipMedia==='yes';
  media.disabled = false;
});
media.onchange = async () => {
  const wanted = media.checked;
  media.disabled = true;
  try {
    media.checked = wanted && await chrome.permissions.request(access);
  } catch { media.checked = false; }
  localStorage.skipMedia = media.checked ? 'yes' : 'no';
  media.disabled = false;
  byId('status').textContent = media.checked ? 'Media blocking enabled for future runs.' :
    'Media blocking off for future runs.';
};
const senderName=byId('SenderName');
let senderKey;
tab.then(({url})=>{
  const id=isChat(url) && new URL(url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
  if(id) {
    senderKey='sender:'+id;
    senderName.value=localStorage[senderKey] || '';
  }
});
senderName.oninput=()=>{senderName.setCustomValidity('');if(senderKey) localStorage[senderKey]=senderName.value.trim();};
let requestNumber=0;

async function send(action) {
  const request=++requestNumber;
  const show=status=>{
    if(request!==requestNumber) return;
    const field=byId('status');
    field.textContent=status;
    if(action==='REMOVE') field.scrollIntoView({block:'center'});
  };
  const reload=byId('ReloadChat');
  reload.hidden=true;
  try {
    const {id,url}=await tab;
    const delay=Number(pause.value);
    if(action==='REMOVE' && (!pause.checkValidity() || !delay)) {
      show('Enter a batch pause from 1 to 300 seconds.');
      return;
    }
    const ownName=[...new Set(senderName.value.split('\n').map(n=>n.trim()).filter(Boolean))].join(' • ');
    if((action==='LOCATE_MISSING' || action==='LOCATE_SAVED' || action==='RELOAD_LOCATE' ||
        (action==='REMOVE' && byId('BatchAction').value==='refresh')) && !ownName) {
      const missing='Enter your name as shown in Messenger search results, one name per line.';
      show(missing);
      senderName.setCustomValidity(missing);
      senderName.scrollIntoView({block:'center'});
      senderName.focus();
      senderName.reportValidity();
      return;
    }
    if(['JUMP_DATE','QUICK_DATE'].includes(action) && !byId('JumpDate').reportValidity()) return;
    const message={action,delay,url,missingLabel:action==='LOCATE_MISSING'?byId('MissingList').value:null,jumpDate:['JUMP_DATE','QUICK_DATE'].includes(action)?byId('JumpDate').value:null,senderName:ownName,background:background.checked,
      autoRefresh:byId('BatchAction').value==='refresh',stopAtLimit:byId('BatchAction').value==='stop',startFromHere:byId('StartFromHere').checked,
      fast:speed.value==='fast',skipMedia:media.checked && !media.disabled};
    const response=await chrome.tabs.sendMessage(id,message,{frameId:0});
    show(response?.status || 'Messenger did not return a status. Reopen the popup to check the run.');
  } catch(error) {
    if(request!==requestNumber) return;
    const {id,url}=await tab.catch(()=>({}));
    if(isChat(url) && /Receiving end does not exist|Extension context invalidated/i.test(error.message)) {
      show('This Messenger tab is disconnected. Reload it, then reopen the extension. Reloading may reset your scroll position.');
      reload.hidden=false;
      reload.onclick=async()=>{
        try {
          const current=await chrome.tabs.get(id);
          if(!current.active || current.url!==url) throw Error('The active conversation changed.');
          await chrome.tabs.reload(id);
          window.close();
        } catch(error) {
          show('Could not reload the conversation. '+error.message);
        }
      };
    } else {
      show('Could not contact Messenger. '+error.message);
    }
  }
}
byId('SaveLoaded').onclick=()=>send('SAVE_LOADED');
byId('ReloadLocate').onclick=()=>send('RELOAD_LOCATE');
byId('LocateSaved').onclick=()=>send('LOCATE_SAVED');
byId('QuickDate').onclick=()=>send('QUICK_DATE');
byId('Jump').onclick=()=>send('JUMP_DATE');
byId('Count').onclick = () => send('COUNT');
byId('Preview').onclick = () => send('PREVIEW');
byId('RemoveMessages').onclick = () => send('REMOVE');
byId('Stop').onclick = () => send('STOP');
tab.then(({url})=>{
  if(isChat(url) && /\/t\/\d+\/?$/.test(new URL(url).pathname)) {
    send('STATUS');
    const id=new URL(url).pathname.match(/\/t\/([^/]+)\/?$/)?.[1];
    if(id) showCheckpoint(id);
  }
  else byId('Local').textContent='Open a Messenger conversation to start a run.';
});

// Discover running chats using the existing host access. Remote controls
// only query status or stop a specific run. Never start work from another tab.
function isChat(url) {
  return /^https?:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(url||'');
}
const cards=new Map();
async function refreshRuns() {
  try {
    const current=await tab;
    const candidates=(await chrome.tabs.query({})).filter(t=>t.id!==current.id && isChat(t.url) && !t.discarded);
    if(isChat(current.url) && byId('Stop')) {
      const state=await chrome.tabs.sendMessage(current.id,{action:'RUN_STATUS'}).catch(()=>null);
      byId('Stop').hidden=!state?.running;
      byId('RemoveMessages').hidden=!!state?.running;
    }
    const remaining=new Set(cards.keys());
    await Promise.all(candidates.map(async ({id})=>{
      const state=await chrome.tabs.sendMessage(id,{action:'RUN_STATUS'}).catch(()=>null);
      if(!state?.running) return;
      remaining.delete(id);
      let card=cards.get(id);
      if(!card) {
        card=document.createElement('section');
        const info=document.createElement('div'), stop=document.createElement('button');
        stop.textContent='Stop this run';
        card.append(info,stop);
        byId('Remote').append(card);
        cards.set(id,card);
      }
      card.firstElementChild.textContent=state.title+'\n'+state.status;
      card.lastElementChild.onclick=async()=>{
        card.lastElementChild.textContent='Stopping…';
        await chrome.tabs.sendMessage(id,{action:'STOP',runNumber:state.runNumber}).catch(()=>{});
      };
    }));
    for(const id of remaining) {
      cards.get(id).remove();
      cards.delete(id);
    }
    if(!isChat(current.url)) byId('Local').hidden=!!cards.size;
  } finally { setTimeout(refreshRuns,1200); }
}
refreshRuns();

async function showCheckpoint(id) {
  const name='resume:'+id;
  const retryKey='stmMissing:'+id;
  function showMissing(items=[]) {
    const list=byId('MissingList'), previous=list.value;
    list.replaceChildren(...items.map((item,i)=>new Option((i+1)+' · '+item.time,item.fullLabel)));
    if(items.some(item=>item.fullLabel===previous)) list.value=previous;
    byId('Missing').hidden=!items.length;
  }
  byId('LocateMissing').onclick=()=>send('LOCATE_MISSING');
  showMissing((await chrome.storage.local.get(retryKey))[retryKey]);
  const lastKey='stmLastRun:'+id;
  const last=(await chrome.storage.local.get(lastKey))[lastKey];
  if(last) byId('LastRun').textContent='Last deletion run · '+new Date(last.at).toLocaleString()+'\n'+last.reason;
  const reveal=byId('RevealCheckpoint');
  const copy=byId('CopyCheckpoint');
  const details=byId('PhraseDetails');
  let current;
  function expand(open) {
    details.hidden=!open;
    reveal.textContent=open ? 'Hide phrase' : 'Reveal last phrase';
    reveal.setAttribute('aria-expanded',String(open));
    byId('Phrase').textContent=open ? current.phrase : '';
    copy.textContent='Copy search phrase';
  }
  function show(saved) {
    if(!combinedStats(progressData).chats[id]?.oldestDeleted && saved?.time && !saved.nearby && (!byId('JumpDate').value || byId('JumpDate').value===byId('JumpDate').dataset.saved)) {
      const match=saved.time.match(/^([A-Za-z]+) (\d{1,2}), (\d{4})\b/);
      if(match) {
        const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(match[1].slice(0,3).toLowerCase())+1;
        if(month) {
          byId('JumpDate').value=match[3]+'-'+String(month).padStart(2,'0')+'-'+match[2].padStart(2,'0');
          byId('JumpDate').dataset.saved=byId('JumpDate').value;
          byId('JumpHint').textContent='Saved position: '+saved.time+'. Stop cancels.';
        }
      }
    }
    // Older versions also stored incoming messages as nearby anchors.
    const clean=saved && !saved.nearby && checkpointPhrase(saved.phrase);
    current=clean ? {...saved,phrase:clean.phrase} : null;
    byId('Checkpoint').hidden=!current;
    byId('CheckpointText').textContent=current ? current.state+' · '+current.time : '';
    expand(false);
  }
  reveal.onclick=()=>expand(details.hidden);
  copy.onclick=async()=>{
    try {
      await navigator.clipboard.writeText(current.phrase);
      copy.textContent='Copied';
    } catch { copy.textContent='Select the phrase above and copy it'; }
  };
  byId('ForgetCheckpoint').onclick=()=>chrome.storage.local.remove(name);
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes[retryKey]) showMissing(changes[retryKey].newValue);
    if(area==='local' && changes[name]) show(changes[name].newValue);
  });
  show((await chrome.storage.local.get(name))[name]);
}

let library,currentChat,progressData;
function fillDeletedDate() {
  const day=combinedStats(progressData).chats[currentChat]?.oldestDeleted;
  const field=byId('JumpDate');
  if(validDeletedDay(day) && (!field.value || field.value===field.dataset.saved)) {
    field.value=day;
    field.dataset.saved=day;
    byId('JumpHint').textContent='Oldest verified deleted message: '+day+'. Search may land nearby.';
  }
}
function showProgress(data) {
  progressData=data;
  const estimate=progressEstimate(data);
  byId('Overall').textContent=estimate.globalLine;
  byId('Rate').textContent=estimate.detail;
  fillDeletedDate();
  const item=library?.items.find(i=>liveId(i,library)===currentChat);
  byId('chatPace').textContent='';
  if(item) {
    const view=chatForecast(item,library,data,estimate.rate);
    byId('chatPace').textContent=item.title+' · '+view.left.toLocaleString()+' left · '+view.time;
  }
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes[progressKey]) showProgress(changes[progressKey].newValue);
});
chrome.storage.local.get(progressKey).then(data=>showProgress(data[progressKey]));
async function showLinks() {
  const {url}=await tab;
  currentChat=isChat(url) && new URL(url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
  if(!currentChat) return;
  library=(await chrome.storage.local.get('stmLibrary')).stmLibrary;
  byId('mapping').hidden=!library;
  const select=byId('imported');
  select.replaceChildren(new Option('No linked chat',''));
  for(const item of library?.items||[]) {
    const id=liveId(item,library);
    const option=new Option(item.title+' · '+item.count+' sent · '+(item.id||'#'+(item.slot+1)),item.slot);
    select.add(option);
    if(id===currentChat) option.selected=true;
  }
  const item=library?.items.find(i=>liveId(i,library)===currentChat);
  byId('QuickDate').hidden=!item?.terms;
  byId('linkStatus').textContent=item ? item.terms+' indexed words' : 'Choose the matching chat to enable estimates and lookup.';
  showProgress(progressData);
}
byId('link')?.addEventListener('click',async()=>{
  const {id,url}=await tab;
  const value=byId('imported').value;
  const slot=value===''?null:Number(value);
  const item=library.items.find(i=>i.slot===slot);
  const prior=item && liveId(item,library);
  if(prior && prior!==currentChat && !confirm('Move this export link from another chat? Its earlier verification counts will stay with the original chat.')) return;
  const response=await chrome.runtime.sendMessage({action:'STM_LINK',slot,version:library.version,url,tabId:id});
  if(response?.ok) await showLinks();
  else byId('linkStatus').textContent=response?.error||'Could not link chat.';
});
showLinks();
