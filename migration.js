let incoming=null,priorListKey='',priorEditing=false;
const priorSelect=el('priorChat');
function fillPrior() {
  const view=combinedStats(records[progressKey]);
  const custom=priorSelect.value==='custom';
  el('customWrap').hidden=!custom;
  el('customId').required=custom;
  el('customId').disabled=!custom;
  const id=custom?el('customId').value:priorSelect.value;
  el('earlier').value=id ? view.chats[id]?.prior||0 : view.other;
  priorEditing=false;
}
function renderTransfers(data={},library) {
  const {chats,tracked,prior}=combinedStats(data);
  const names=new Map();
  for(const item of library?.items||[]) {
    const id=liveId(item,library);
    if(id) names.set(id,item.title);
  }
  el('accounted').textContent=fmt(tracked)+' verified + '+fmt(prior)+' earlier = '+fmt(tracked+prior)+' accounted for';
  el('byChat').textContent=Object.entries(chats).filter(([,c])=>c.count||c.prior)
    .map(([id,c])=>(names.get(id)||id)+' · '+fmt(c.count||0)+' verified + '+fmt(c.prior||0)+' earlier').join('\n');
  el('sources').textContent=Object.values(data.sources||{}).map(s=>'Imported · '+snapshotText(s)).join(' / ');
  const ids=[...new Set([...Object.keys(chats),...names.keys()])];
  const signature=JSON.stringify([ids,library?.version]);
  if(signature!==priorListKey) {
    priorListKey=signature;
    const selected=priorSelect.value;
    priorSelect.replaceChildren(new Option('Unassigned',''));
    for(const id of ids) priorSelect.add(new Option(names.has(id)?names.get(id)+' · '+id:id,id));
    priorSelect.add(new Option('Enter another chat ID','custom'));
    priorSelect.value=selected;
    if(priorSelect.selectedIndex<0) priorSelect.selectedIndex=0;
  }
  if(!priorEditing) fillPrior();
}
priorSelect.onchange=fillPrior;
el('customId').oninput=fillPrior;
el('earlier').oninput=()=>{priorEditing=true;el('adjusted').textContent='';};
async function updateStatistics(message) {
  const response=await chrome.runtime.sendMessage(message);
  if(!response?.ok) throw Error(response?.error||'Could not save statistics.');
  records[progressKey]=response.data;
  render();
  await showLocal();
}
el('manual').onsubmit=async event=>{
  event.preventDefault();
  try {
    const chatId=priorSelect.value==='custom'?el('customId').value:priorSelect.value||null;
    await updateStatistics({action:'STM_PRIOR',chatId,prior:el('earlier').valueAsNumber});
    if(chatId) priorSelect.value=chatId;
    fillPrior();
    el('adjusted').textContent='Adjustment saved. Verified history is unchanged.';
  } catch(error) {el('adjusted').textContent=error.message;}
};
el('statsFile').onchange=async event=>{
  incoming=null;
  el('merge').disabled=true;
  const file=event.target.files[0];
  const status=el('transferStatus');
  status.textContent='';
  if(!file) return;
  try {
    if(file.size>5000000) throw Error('Select a statistics JSON under 5 MB.');
    const snapshot=validateSnapshot(JSON.parse(await file.text()));
    const trial=structuredClone(records[progressKey]||{});
    const before=combinedStats(trial);
    mergeSource(trial,snapshot,await sourceIdentity());
    if(file!==event.target.files[0]) return;
    const after=combinedStats(trial);
    status.textContent=snapshotText(snapshot)+' · adds '+fmt(after.tracked-before.tracked)+
      ' verified · new total '+fmt(after.tracked)+' verified + '+fmt(after.prior)+' earlier';
    incoming=snapshot;
    el('merge').disabled=false;
  } catch(error) {status.textContent=error.message;}
};
el('transferForm').onsubmit=async event=>{
  event.preventDefault();
  if(!incoming) return;
  el('merge').disabled=true;
  try {
    await updateStatistics({action:'STM_IMPORT_STATS',snapshot:incoming});
    incoming=null;
    el('transferForm').reset();
    el('transferStatus').textContent='Statistics merged. Each browser source is counted once.';
  } catch(error) {el('transferStatus').textContent=error.message;el('merge').disabled=false;}
};
