const form=document.getElementById('targetForm');
const totalInput=document.getElementById('target');
let editing=false;
function renderTarget(data) {
  const estimate=progressEstimate(data);
  renderLibrary(data,estimate.rate);
  el('forecast').textContent=estimate.globalLine;
  el('pace').textContent=estimate.detail;
  if(!editing) totalInput.value=estimate.total??'';
}
totalInput.oninput=()=>{editing=true;el('saved').textContent='';};
form.onsubmit=async event=>{
  event.preventDefault();
  try {
    const total=totalInput.value===''?null:totalInput.valueAsNumber;
    const response=await chrome.runtime.sendMessage({action:'STM_ADJUST',total});
    if(!response?.ok) throw Error(response?.error||'Could not save your total.');
    editing=false;
    records[progressKey]=response.data;
    renderTarget(response.data);
    el('saved').textContent=total===null?'Estimate disabled. History kept.':'Saved on this device.';
  } catch(error) {el('saved').textContent=error.message;}
};
const folders=setupFolders();
let previewIndex=null;
const result=el('countResult');
function discardPreview() {
  previewIndex=null;
  el('review').hidden=true;
  result.textContent='';
}
el('counter').oninput=discardPreview;
el('discard').onclick=discardPreview;
el('counter').onsubmit=async event=>{
  event.preventDefault();
  discardPreview();
  folders.lock(true);
  const inputs=[el('names')];
  inputs.forEach(input=>input.disabled=true);
  try {
    const names=new Set(el('names').value.split('\n').map(senderKey).filter(Boolean));
    if(!names.size) throw Error('Enter your sender name from the export.');
    previewIndex=await buildIndex(folders.files(),names,(done,total)=>{
      result.textContent='Reading chat '+done+' of '+total+'…';
    });
    const {total,items,skipped}=previewIndex;
    result.textContent=fmt(total)+' outgoing entries in '+fmt(items.length)+' chats. '+
      fmt(items.reduce((n,i)=>n+i.terms,0))+' search words. '+
      (skipped?fmt(skipped)+' empty, unreadable or unsupported files skipped. Counts may be incomplete.':'');
    el('review').hidden=false;
  } catch(error) {result.textContent=error.message;}
  finally {folders.lock(false);inputs.forEach(input=>input.disabled=false);}
};
async function applyIndex(library) {
  try {
    const response=await chrome.runtime.sendMessage({action:'STM_ADJUST',library,total:library?.total??null,
      forget:!library});
    if(!response?.ok) throw Error(response?.error||'Could not update the index.');
    editing=false;
    discardPreview();
    el('counter').reset();
    folders.clear();
    el('saved').textContent=library?'Import saved locally.':'Index and total removed. Verification history kept.';
    await load();
    renderTarget(response.data);
  } catch(error) {el('error').textContent=error.message;}
}
el('saveIndex').onclick=()=>{if(previewIndex) applyIndex(previewIndex);};
el('forget').onclick=()=>{
  if(confirm('Remove all imported chat names, links, search words and the overall target? Daily statistics and saved resume phrases will remain.')) applyIndex(null);
};
el('filter').oninput=()=>renderTarget(records[progressKey]);
function renderLibrary(data,rate) {
  const library=records.stmLibrary;
  el('library').hidden=!library;
  if(!library) {el('chatRows').replaceChildren();return;}
  el('coverage').textContent=fmt(library.items.length)+' chats · '+fmt(library.total)+' sent · '+fmt(library.skipped)+' files skipped';
  const filter=senderKey(el('filter').value);
  const combined=combinedStats(data);
  const rows=document.createDocumentFragment();
  for(const item of library.items) {
    if(!senderKey(item.title+' '+item.id).includes(filter)) continue;
    const {id,done,prior,left,time}=chatForecast(item,library,data,rate,combined);
    const row=document.createElement('tr');
    const label=item.title+' · '+(item.id||'#'+(item.slot+1))+(id?(item.link?' · linked':' · by ID'):' · unlinked');
    for(const text of [label,fmt(item.count),fmt(done),fmt(prior),fmt(left),time,combined.chats[id]?.oldestDeleted||'Unknown',fmt(item.terms)])
      row.insertCell().textContent=text;
    rows.append(row);
  }
  el('chatRows').replaceChildren(rows);
}
