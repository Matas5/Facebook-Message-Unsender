const el=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('en-US');
const key=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function summarize(records,now,period) {
  const total=combinedStats(records.stmProgress1).tracked;
  records=combinedDays(records);
  const keys=Object.keys(records).filter(k=>/^stmDay:\d{4}-\d\d-\d\d$/.test(k)).sort();

  const sum=d=>Object.values(records['stmDay:'+d]||{}).reduce((n,c)=>n+c,0);
  const dated=keys.reduce((n,k)=>n+sum(k.slice(7)),0);
  const first=keys[0]?.slice(7);
  const cursor=new Date(now);
  cursor.setHours(12,0,0,0);
  let week=0;
  const rows=[];
  for(let i=0;i<7 || (first && key(cursor)>=first && (!period || i<period));i++) {
    const day=key(cursor),count=sum(day);
    if(i<7) week+=count;
    if(first && day>=first && (!period || i<period))
      rows.push({day,count,chats:Object.keys(records['stmDay:'+day]||{}).length});
    cursor.setDate(cursor.getDate()-1);
  }
  return {today:sum(key(now)),week,total,undated:total-dated,rows};
}
let records={};
function render() {
  renderTarget(records[progressKey]);
  renderTransfers(records[progressKey],records.stmLibrary);
  const {today,week,total,undated,rows}=summarize(records,new Date(),Number(el('period').value));
  for(const [id,n] of Object.entries({today,week,total})) el(id).textContent=fmt(n);
  el('zone').textContent=Intl.DateTimeFormat().resolvedOptions().timeZone+' · Local time';
  el('note').textContent=fmt(undated)+' earlier verified deletions have no recorded day. They are included only in All verified.';
  const max=rows.reduce((m,r)=>Math.max(m,r.count),1);
  el('empty').hidden=!!rows.length;
  const body=document.createDocumentFragment();
  for(const r of rows) {
    const tr=document.createElement('tr');
    tr.insertCell().textContent=r.day;
    const track=tr.insertCell();track.className='track';
    const bar=document.createElement('b');
    bar.style.width=100*r.count/max+'%';
    track.appendChild(document.createElement('i')).append(bar);
    tr.insertCell().textContent=fmt(r.chats);
    tr.insertCell().textContent=fmt(r.count);
    body.append(tr);
  }
  el('days').replaceChildren(body);
}
el('period').onchange=render;
let timer;
function scheduleRender(){
  if(!timer) timer=setTimeout(()=>{timer=null;render();},250);
}
async function load(){
  const storage=chrome.storage.local;
  const keys=storage.getKeys ? await storage.getKeys() : Object.keys(await storage.get(null));
  const snapshot=await storage.get(keys.filter(k=>k==='stmLibrary'||k==='stmProgress1'||k.startsWith('stmDay:')));
  records={...snapshot,...records};
  render();
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local') return;
  for(const [k,v] of Object.entries(changes)) if(k==='stmLibrary'||k==='stmProgress1'||k.startsWith('stmDay:')){
    if(v.newValue) records[k]=v.newValue;else delete records[k];
    scheduleRender();
  }
});
window.addEventListener('DOMContentLoaded',()=>load().catch(()=>{el('error').textContent='Could not read local statistics. Reload this page.';}));
setInterval(render,60000);
const cards=new Map();
function describeRun(run,tab,clock,now) {
  const lines=run.status.split('\n').map(l=>l.trim()).filter(Boolean);
  const pick=re=>lines.find(l=>re.test(l));
  const elapsed=pick(/^Elapsed:/);
  const wait=pick(/Select this tab|paused |needs help|click the search field/i);
  let count=pick(/^Deleted this session:/);
  const snap=clock?.runs?.[String(tab.id)];
  const time=elapsed?.match(/(\d+):(\d+):(\d+)/);
  const chat=new URL(tab.url).pathname.match(/\/t\/(\d+)/)?.[1];
  if(!count && time && snap?.id===chat && Math.abs(now-snap.started-
      (+time[1]*3600+ +time[2]*60+ +time[3])*1000)<5000)
    count='Deleted this session: '+snap.count;
  const phase=wait || pick(/^(Waiting|Finding|Looking|Submitting|Checking|Searching|Opening|Hard reload|Trying|Verifying|Starting|Stopped|Stopping|Retrying|Loading|Scrolling|Counting|Resuming|Search jump|Automatic search|Nearby lookup)/i)
    || (count?'Processing messages':pick(/^(?!Background allowed|Skipping media|Window |Elapsed:)/)) || 'Starting';
  const visible=pick(/^Window /);
  return {phase,waiting:!!wait,info:[count,pick(/^Since refresh/),elapsed,
    visible?.startsWith('Window background')?'Background tab':visible?'Visible tab':''].filter(Boolean).join(' · ')};
}
const tile=el('tile'),note=el('layoutNote');
tile.onclick=async()=>{
  if(cards.size!==2 || tile.disabled)return;
  tile.disabled=true;
  try {
    const pair=[...cards].map(([id,c])=>({id,url:c.url,title:c.title.textContent,n:c.number}));
    async function check(c) {
      const t=await chrome.tabs.get(c.id);
      if(t.url!==c.url || t.pinned || t.discarded)throw Error('Chat tab changed or pinned.');
      const run=await chrome.tabs.sendMessage(t.id,{action:'RUN_STATUS'},{frameId:0});
      if(!run?.running || run.title!==c.title || run.runNumber!==c.n)throw Error('Run changed. Check both tabs.');
      return t;
    }
    await Promise.all(pair.map(check));
    const gap=8,w=Math.floor((screen.availWidth-gap)/2);
    if(w<500)throw Error('Use a wider display or show one tab at a time.');
    for(const [i,c] of pair.entries()){
      const t=await check(c);
      const bounds={width:w,height:screen.availHeight,left:screen.availLeft+i*(w+gap),top:screen.availTop};
      const siblings=await chrome.tabs.query({windowId:t.windowId});
      const win=await chrome.windows.get(t.windowId);
      if(siblings.length===1 && win.state==='normal')
        await chrome.windows.update(t.windowId,{...bounds,focused:true});
      else await chrome.windows.create({tabId:t.id,type:'normal',focused:true,...bounds});
    }
    note.textContent='Both chat windows are open. Keep them partly visible.';
  }catch(e){note.textContent='Could not position both chats. '+e.message;}
  finally{tile.disabled=false;}
};
async function monitor(){
  try{
    const tabs=(await chrome.tabs.query({})).filter(t=>!t.discarded && /^https:\/\/(?:[\w-]+\.)*(?:facebook\.com\/messages\/|messenger\.com\/)/i.test(t.url||''));
    const stale=new Set(cards.keys());
    await Promise.all(tabs.map(async t=>{
      const send=msg=>chrome.tabs.sendMessage(t.id,msg,{frameId:0});
      const run=await send({action:'RUN_STATUS'}).catch(()=>null);
      if(!run?.running)return;
      stale.delete(t.id);
      let card=cards.get(t.id);
      if(!card){
        const row=document.createElement('article'),title=document.createElement('strong'),info=document.createElement('small');
        const phase=document.createElement('small');phase.className='phase';
        const open=document.createElement('button'),stop=document.createElement('button');
        open.textContent='Show tab';stop.textContent='Stop';stop.className='stop';
        row.appendChild(document.createElement('div')).append(title,phase,info);
        row.append(open,stop);el('runs').append(row);
        card={row,title,phase,info,open,stop};cards.set(t.id,card);
      }
      card.title.textContent=run.title;
      card.url=t.url;card.number=run.runNumber;
      const view=describeRun(run,t,records.stmProgress1?.clock,Date.now());
      card.phase.textContent=view.phase;
      card.phase.classList.toggle('waiting',view.waiting);
      card.info.textContent=view.info;
      card.open.textContent=view.waiting?'Show to continue':'Show tab';
      card.open.onclick=async()=>{const tab=await chrome.tabs.update(t.id,{active:true});await chrome.windows.update(tab.windowId,{focused:true});};
      card.stop.onclick=()=>send({action:'STOP',runNumber:run.runNumber}).catch(()=>{});
    }));
    for(const id of stale){cards.get(id).row.remove();cards.delete(id);}
    tile.hidden=cards.size!==2;
    el('active').textContent='Active tabs · '+cards.size;
  }finally{setTimeout(monitor,1500);}
}
monitor();
