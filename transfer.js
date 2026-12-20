// A file describes only this installation. Imported counts never circulate back.
function validateSnapshot(input) {
  function check(ok) { if(!ok) throw Error('Invalid statistics file or inconsistent counts.'); }
  function integer(n) {check(Number.isSafeInteger(n)&&n>=0);return n;}
  function entries(obj) {check(obj && typeof obj==='object' && !Array.isArray(obj));return Object.entries(obj);}
  function counts(obj) {
    return Object.fromEntries(entries(obj).map(([id,n])=>{
      check(/^\d{1,32}$/.test(id));return [id,integer(n)];
    }));
  }
  check(input?.format==='stm-statistics-v1' && typeof input.source==='string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.source));
  const chats=counts(input.chats),prior=counts(input.prior);
  const oldestDeleted={};
  for(const [id,day] of entries(input.oldestDeleted||{})) {
    check(/^\d{1,32}$/.test(id) && validDeletedDay(day));
    oldestDeleted[id]=day;
  }
  const dated={},days={};
  for(const [date,values] of entries(input.days)) {
    check(/^20\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0,10)===date);
    days[date]=counts(values);
    for(const [id,n] of Object.entries(days[date])) {
      dated[id]=(dated[id]||0)+n;
      check(dated[id]<=(chats[id]||0));
    }
  }
  const total=integer(Object.values(chats).reduce((a,b)=>a+b,0));
  const count=integer(input.count),ms=integer(input.ms),other=integer(input.other);
  check(count<=total && total<=1e10 && ms<=1e13 && other+Object.values(prior).reduce((a,b)=>a+b,0)<=1e10);
  return {format:input.format,source:input.source,chats,prior,other,days,count,ms,oldestDeleted};
}
async function sourceIdentity() {
  return navigator.locks.request('stm-source',async()=>{
    const store=chrome.storage.local;
    let {stmSource}=await store.get('stmSource');
    if(!stmSource) {
      stmSource=crypto.randomUUID();
      await store.set({stmSource});
    }
    return stmSource;
  });
}
async function localSnapshot() {
  const source=await sourceIdentity();
  const store=chrome.storage.local;
  const keys=store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
  const values=await store.get(keys.filter(k=>k==='stmProgress1'||k.startsWith('stmDay:')));
  const data=values.stmProgress1||{};
  const field=name=>Object.fromEntries(Object.entries(data.chats||{}).map(([id,c])=>[id,c[name]||0]));
  const days=Object.fromEntries(Object.entries(values).filter(([k])=>k.startsWith('stmDay:')).map(([k,v])=>[k.slice(7),v]));
  return validateSnapshot({format:'stm-statistics-v1',source,chats:field('count'),prior:field('prior'),
    oldestDeleted:Object.fromEntries(Object.entries(data.chats||{}).filter(([,c])=>validDeletedDay(c.oldestDeleted)).map(([id,c])=>[id,c.oldestDeleted])),
    other:data.other||0,days,count:data.clock?.count||0,ms:data.clock?.ms||0});
}
function snapshotText(snapshot) {
  const sum=obj=>Object.values(obj).reduce((a,b)=>a+b,0).toLocaleString('en-US');
  return sum(snapshot.chats)+' verified · '+Object.keys(snapshot.days).length+' days · '+
    sum({...snapshot.prior,other:snapshot.other})+' earlier · source '+snapshot.source.slice(0,8);
}
function downloadSnapshot(snapshot) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot)],{type:'application/json'}));
  link.download='messenger-stats-'+snapshot.source.slice(0,8)+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

function mergeSource(data,input,self) {
  const snapshot=validateSnapshot(input);
  if(!self || snapshot.source===self) throw Error('This file came from this installation.');
  const sources=data.sources??={};
  const previous=sources[snapshot.source];
  if(previous) {
    const decreases=(old,next)=>Object.entries(old).some(([k,n])=>n>(next?.[k]||0));
    if(previous.count>snapshot.count || previous.ms>snapshot.ms || decreases(previous.chats,snapshot.chats) ||
       Object.entries(previous.days).some(([day,counts])=>decreases(counts,snapshot.days[day])))
      throw Error('Older or inconsistent snapshot. Kept the existing totals.');
  }
  sources[snapshot.source]=snapshot;
}
