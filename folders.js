// Retain only message files. DirectoryReader may return many batches.
const isMessageFile=name=>/^message_\d+\.(html|json)$/i.test(name);
async function readFolder(root) {
  const files=[];
  async function visit(directory,path) {
    const reader=directory.createReader();
    while(true) {
      const entries=await new Promise((ok,fail)=>reader.readEntries(ok,fail));
      if(!entries.length) break;
      for(const entry of entries) {
        if(entry.isDirectory) await visit(entry,path+'/'+entry.name);
        else if(entry.isFile && isMessageFile(entry.name)) {
          files.push({name:entry.name,webkitRelativePath:path+'/'+entry.name,
            text:async()=> (await new Promise((ok,fail)=>entry.file(ok,fail))).text()});
        }
      }
    }
  }
  await visit(root,root.name);
  return {name:root.name,files};
}
function setupFolders() {
  const selected=new Map(),zone=el('dropFolders'),picker=el('folder');
  let busy=false;
  function paint(message='') {
    const files=[...selected.values()].flat();
    el('folderList').replaceChildren();
    for(const [name,items] of selected) {
      const line=document.createElement('div'),remove=document.createElement('button');
      remove.type='button';
      remove.textContent='Remove';
      remove.disabled=busy;
      remove.onclick=()=>{selected.delete(name);discardPreview();paint();};
      line.append(name+' · '+items.length+' message files ',remove);
      el('folderList').append(line);
    }
    el('folderNote').textContent=message || (files.length?selected.size+' folders · '+files.length+' message files ready':'Select an extracted folder containing message files. Media-only parts are optional.');
    el('calculate').disabled=busy || !files.length;
    picker.disabled=busy;
    el('addFolder').disabled=busy;
  }
  function add(groups) {
    discardPreview();
    for(const {name,files} of groups) selected.set(name,files);
    paint();
  }
  el('addFolder').onclick=()=>picker.click();
  picker.onchange=()=>{
    const files=Array.from(picker.files);
    if(files.length) add([{name:files[0].webkitRelativePath.split('/')[0],files:files.filter(f=>isMessageFile(f.name))}]);
    picker.value='';
  };
  zone.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';zone.classList.add('over');};
  zone.ondragleave=()=>zone.classList.remove('over');
  zone.ondrop=async e=>{
    e.preventDefault();
    zone.classList.remove('over');
    if(busy) return;
    const roots=Array.from(e.dataTransfer.items,i=>i.webkitGetAsEntry?.());
    if(!roots.length || roots.some(root=>!root?.isDirectory)) return paint('Drop extracted folders only. Unzip any archives first.');
    busy=true;discardPreview();paint('Reading folders…');
    try {
      const groups=[];
      for(const root of roots) groups.push(await readFolder(root));
      busy=false;add(groups);
    } catch {busy=false;paint('Could not read the drop. Use Add folder for each part.');}
  };
  paint();
  return {files:()=>[...selected.values()].flat(),lock:value=>{busy=value;paint();},clear:()=>{selected.clear();paint();}};
}
