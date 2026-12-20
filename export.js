// Treat exported HTML as text. Never mount a document or load its media.
function senderKey(name) {
  return name.normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
}
function decodeHeading(raw) {
  return raw.replace(/<[^>]*>/g,'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,code)=>{
    if(code.startsWith('#')) return String.fromCodePoint(parseInt(code.slice(/^#x/i.test(code)?2:1),/^#x/i.test(code)?16:10));
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[code.toLowerCase()];
  }).trim();
}
function unicode(value) {
  if(typeof value!=='string') return '';
  if(/^[\x00-\xff]*$/.test(value) && /[\x80-\xff]/.test(value)) {
    try { return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(value,c=>c.charCodeAt(0))); }
    catch { /* Already Unicode. */ }
  }
  return value;
}
function parsePart(text,format,names) {
  let count=0,rows=0,title='';
  const candidates=[];
  function add(name,time,body) {
    if(!name.trim()) return;
    const own=names.has(senderKey(name));
    rows++;
    if(own) count++;
    if(!Number.isFinite(time) || time<Date.UTC(2004,0) || time>Date.now()+86400000) return;
    if(/https?:|www\.|@|attached|unsent a message|deleted a message|reacted to/i.test(body)) return;
    const words=body.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}]+/gu);
    const word=words?.filter(w=>w.length>=5 && w.length<=32).sort((a,b)=>b.length-a.length)[0];
    if(word) candidates.push([time,Number(own),word]);
  }
  if(format==='json') {
    const data=JSON.parse(text);
    if(!Array.isArray(data.messages)) throw Error('Unsupported JSON layout.');
    title=unicode(data.title);
    for(const entry of data.messages)
      add(unicode(entry?.sender_name),entry?.timestamp_ms,unicode(entry?.content));
  } else {
    title=decodeHeading(text.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');
    for(const section of text.split(/<section\b/i)) {
      const sender=section.match(/<h2\b[^>]*\bclass=["'][^"']*\b_a6-i\b[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
      if(!sender) continue;
      const stamp=decodeHeading(section.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1]||'');
      const body=section.match(/<div class="_2ph_ _a6-p">\s*<div>\s*<div><\/div>\s*<div>([^<>]+)<\/div>/i)?.[1]||'';
      const time=/^[a-z]{3} \d{1,2}, \d{4} \d{1,2}:\d\d(:\d\d)? [ap]m$/i.test(stamp)?Date.parse(stamp):NaN;
      add(decodeHeading(sender[1]),time,decodeHeading(body));
    }
  }
  return {title,count,rows,candidates};
}
function selectParts(files) {
  const groups=new Map(),formats=new Set(),seen=new Set();
  for(const file of files) {
    const match=file.name.match(/^message_(\d+)\.(html|json)$/i);
    if(!match) continue;
    const format=match[2].toLowerCase();
    formats.add(format);
    const folder=file.webkitRelativePath.split('/').at(-2);
    const key=folder+'/'+match[1];
    if(seen.has(key)) throw Error('Duplicate conversation files. Select only one copy of each export part.');
    seen.add(key);
    if(!groups.has(folder)) groups.set(folder,[]);
    groups.get(folder).push({file,format});
  }
  if(!groups.size) throw Error('No message files found. Extract the ZIP files first.');
  if(formats.size>1) throw Error('Choose a single format to avoid counting the same messages twice.');
  return groups;
}
// Prefer uncommon incoming words. Sent messages may already have disappeared.
function sampleAnchors(candidates) {
  const frequency=new Map();
  for(const [,,word] of candidates) frequency.set(word,(frequency.get(word)||0)+1);
  candidates.sort((a,b)=>a[0]-b[0]);
  const score=([,own,w])=>frequency.get(w)+own*5-w.length/100;
  const result=[];
  for(let i=0;i<candidates.length;i+=6) {
    const best=candidates.slice(i,i+6).sort((a,b)=>score(a)-score(b))[0];
    result.push([...best,frequency.get(best[2])]);
  }
  return result;
}
async function buildIndex(files,names,report) {
  const groups=selectParts(files);
  const items=[],anchors=[];
  let skipped=0,total=0;
  for(const [folder,parts] of groups) {
    let count=0,title='',rows=0;
    const candidates=[];
    for(const {file,format} of parts) {
      let part;
      try { part=parsePart(await file.text(),format,names); }
      catch { skipped++;continue; }
      if(!part.rows) {skipped++;continue;}
      title ||= part.title;
      rows+=part.rows;
      count+=part.count;
      for(const row of part.candidates) candidates.push(row);
    }
    if(!rows) continue;
    const terms=sampleAnchors(candidates);
    const id=folder.match(/(?:^|_)(\d+)$/)?.[1]||'';
    const slot=anchors.length;
    items.push({title:(title||folder).slice(0,160),id,slot,count,terms:terms.length});
    anchors.push(terms);
    total+=count;
    report(items.length,groups.size);
  }
  if(!total) throw Error('No matching outgoing entries. Check the sender name and export format.');
  // Keep the search index modest even on very large exports.
  while(new Blob([JSON.stringify(anchors)]).size>5000000) {
    const before=anchors.reduce((n,a)=>n+a.length,0);
    for(const item of items) {
      const reduced=anchors[item.slot].filter((_,i)=>i%2===0);
      anchors[item.slot]=reduced;
      item.terms=reduced.length;
    }
    if(before===anchors.reduce((n,a)=>n+a.length,0)) throw Error('Index too large. Import fewer chats.');
  }
  items.sort((a,b)=>b.count-a.count);
  return {items,anchors,total,skipped};
}
