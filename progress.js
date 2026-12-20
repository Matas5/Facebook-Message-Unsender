const progressKey='stmProgress1';
function validDeletedDay(value) {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value>='2004-01-01' &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}

function runningTime(left,rate) {
  const minutes=Math.ceil(left*60/rate);
  return Math.floor(minutes/60).toLocaleString('en-US')+'h '+String(minutes%60).padStart(2,'0')+'m';
}
function progressEstimate(data={}) {
  const {tracked,prior,clock}=combinedStats(data);
  const total=data.overallTotal;
  const left=Number.isSafeInteger(total) && total>0 ? Math.max(0,total-tracked-prior) : null;
  const rate=clock?.count>=5 && clock.ms>0 ? clock.count*3600000/clock.ms : null;
  const format=n=>n.toLocaleString('en-US');
  const duration=left && rate ? ' · ~'+runningTime(left,rate)+' remaining' : '';
  const globalLine='All chats · '+(left===null ? format(tracked)+' verified' :
    left===0 ? 'Target reached' : format(left)+' left'+duration);
  const pace=rate ? format(Math.round(rate))+'/h across timed runs' : 'Pace available after 5 timed removals';
  const detail=left===null ? 'Set an overall total in Statistics for an estimate.' :
    format(tracked)+' verified + '+format(prior)+' earlier of '+format(total)+' · '+pace;
  return {globalLine,detail,tracked,prior,total,left,rate};
}

// An export folder ID may differ from the live encrypted thread ID.
// Link only unambiguous IDs automatically. Manual links take precedence.
const linkCache=new WeakMap();
function liveId(item,library) {
  if(Object.hasOwn(item,'link')) return item.link;
  if(!item.id) return '';
  let cache=linkCache.get(library);
  if(!cache || cache.version!==library.version) {
    const ids=new Map(),claimed=new Set();
    for(const entry of library.items) {
      ids.set(entry.id,(ids.get(entry.id)||0)+1);
      if(entry.link) claimed.add(entry.link);
    }
    cache={ids,claimed,version:library.version};
    linkCache.set(library,cache);
  }
  return cache.ids.get(item.id)===1 && !cache.claimed.has(item.id) ? item.id : '';
}
function chatForecast(item,library,data,rate,combined=combinedStats(data)) {
  const id=liveId(item,library);
  const tracked=id ? combined.chats[id]?.count||0 : 0;
  const done=Math.max(0,tracked-(library.baseline?.[id]||0));
  const prior=id ? Math.max(0,(combined.chats[id]?.prior||0)-(library.priorBaseline?.[id]||0)) : 0;
  const left=Math.max(0,item.count-done-prior);
  return {id,done,prior,left,time:left===0?'0h 00m':rate?'~'+runningTime(left,rate):'Learning pace'};
}

// Keep local verification records intact. Each foreign installation contributes
// one snapshot. Earlier manual entries may describe the same pre-tracking work.
function combinedStats(data={}) {
  const chats={};
  for(const [id,c] of Object.entries(data.chats||{})) chats[id]={...c};
  const clock={count:data.clock?.count||0,ms:data.clock?.ms||0};
  let other=data.other||0;
  for(const source of Object.values(data.sources||{})) {
    for(const [id,n] of Object.entries(source.chats)) {
      const row=chats[id]??={};
      row.count=(row.count||0)+n;
    }
    for(const [id,day] of Object.entries(source.oldestDeleted||{})) {
      const row=chats[id]??={};
      if(validDeletedDay(day) && (!row.oldestDeleted || day<row.oldestDeleted)) row.oldestDeleted=day;
    }
    for(const [id,n] of Object.entries(source.prior)) {
      const row=chats[id]??={};
      if(!row.override) row.prior=Math.max(row.prior||0,n);
    }
    if(!data.otherOverride) other=Math.max(other,source.other);
    clock.count+=source.count;
    clock.ms+=source.ms;
  }
  const tracked=Object.values(chats).reduce((n,c)=>n+(c.count||0),0);
  const prior=Object.values(chats).reduce((n,c)=>n+(c.prior||0),other);
  return {chats,clock,tracked,prior,other};
}
function combinedDays(records) {
  const days={};
  for(const [key,row] of Object.entries(records)) if(key.startsWith('stmDay:')) days[key]={...row};
  for(const source of Object.values(records.stmProgress1?.sources||{}))
    for(const [day,row] of Object.entries(source.days)) {
      const target=days['stmDay:'+day]??={};
      for(const [id,n] of Object.entries(row)) target[id]=(target[id]||0)+n;
    }
  return days;
}
