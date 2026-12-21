// Read-only date lookup. None of these candidates authorize an unsend.
function dateMatch(root,day,anchor) {
  const [time,own,phrase]=anchor;
  const matches=all(root,messageSelector).filter(row=>{
    if(oldestDate([row])!==day) return false;
    const label=normalizeResumeText(row.getAttribute('aria-label'));
    const [head,...body]=label.split(': ');
    const when=head.match(/(\d{1,2}):(\d{2})\s*(am|pm)?\s+by /i);
    if(!when || Number(/ by You$/i.test(head))!==own) return false;
    const hour=when[3]?Number(when[1])%12+(/^pm$/i.test(when[3])?12:0):Number(when[1]);
    return String(hour).padStart(2,'0')+':'+when[2]===time && (phrase ? body.join(': ')===phrase : !!anchor[3] && body.join(': ').toLowerCase().includes(anchor[3].toLowerCase()));
  });
  return matches.length===1 ? matches[0] : null;
}
function dateResult(phrase,skip=new Set(),word=null) {
  for(const pane of resumeSearchPanes()) {
    if(!/\b\d+\+? results?\b/i.test((pane.innerText||'')+' '+(pane.textContent||''))) continue;
    const scores=new Map();
    const results=visible(pane,buttons+', [role="option"], [role="link"], [role="listitem"], [tabindex="0"]').filter(el=>{
      if(!enabled(el) || el.contains(resumeSearchInput()) || el.closest('form')) return false;
      const text=withoutResultAge(el.innerText);
      if(skip.has(text)) return false;
      const score=phrase && text.endsWith(' '+phrase)?10000:snippetOverlap(text,phrase) ||
        (word && text.toLowerCase().includes(word.toLowerCase()) ? 1 : 0);
      if(score) scores.set(el,score);
      return !!score;
    });
    const row=results.filter(el=>!results.some(other=>other!==el && el.contains(other)))
      .sort((a,b)=>scores.get(b)-scores.get(a))[0];
    if(row) return row;
  }
}
// A search result can be in the middle of a day. Load the newer edge until
// the following day appears, so starting from here covers the entire day.
async function positionAtDayEnd(day,guard) {
  const deadline=Date.now()+120000;
  const root=conversation(), area=scrollParent(root);
  if(!area) return false;
  const visibleRows=()=>all(root,messageSelector)
    .filter(row=>resumeMarkerVisible(row,root))
    .map(row=>({row,day:oldestDate([row]),label:row.getAttribute('aria-label')}))
    .filter(x=>x.day && x.label);
  let previous=visibleRows();
  if(!previous.some(x=>x.day===day)) return false;
  for(let page=0;page<400 && Date.now()<deadline;page++) {
    guard();
    if(conversation()!==root || !root.isConnected) return false;
    const same=previous.filter(x=>x.day===day);
    // Only a newer row actually visible next to this day is evidence of the
    // boundary. Off-screen rows can belong to a disconnected newer segment.
    if(same.length && previous.some(x=>x.day>day)) {
      same.at(-1).row.scrollIntoView({block:'center',behavior:'instant'});
      await wait(300);guard();
      return true;
    }
    if(!same.length || previous.some(x=>x.day>day)) return false;
    const oldTop=area.scrollTop;
    const reversed=getComputedStyle(area).flexDirection==='column-reverse';
    const max=reversed?0:Math.max(0,area.scrollHeight-area.clientHeight);
    const step=Math.max(1,Math.floor(area.clientHeight*0.35));
    const nextTop=Math.min(max,oldTop+step);
    report('Checking messages on '+day+' · '+(page+1)+' · No deletions');
    area.scrollTop=nextTop;
    let next=null;
    const until=Date.now()+6500;
    while(Date.now()<until) {
      await wait(200);guard();
      const rows=visibleRows();
      const oldLabels=new Set(previous.map(x=>x.label));
      const overlap=rows.some(x=>oldLabels.has(x.label));
      const changed=rows.map(x=>x.label).join('\n')!==previous.map(x=>x.label).join('\n');
      if(changed && !overlap) return false;
      if(changed && overlap) {next=rows;break;}
      // Near the edge Messenger can load more rows without changing the
      // viewport immediately. Nudge only a small distance after it grows.
      const newMax=reversed?0:Math.max(0,area.scrollHeight-area.clientHeight);
      if(newMax>area.scrollTop+1) area.scrollTop=Math.min(newMax,area.scrollTop+step);
    }
    if(!next) return false;
    previous=next;
  }
  return false;
}
// From the newer edge of the requested day, inspect overlapping visible
// sections toward older history until an outgoing message remains.
async function findFirstRemaining(day,guard) {
  const root=conversation(),area=scrollParent(root),deadline=Date.now()+180000;
  if(!area) return null;
  const view=()=>all(root,messageSelector).filter(row=>resumeMarkerVisible(row,root))
    .map(row=>({row,day:oldestDate([row]),label:row.getAttribute('aria-label')}))
    .filter(x=>x.day && x.label);
  let previous=view();
  for(let page=0;page<600 && Date.now()<deadline;page++) {
    guard();
    if(conversation()!==root || !root.isConnected) return null;
    const found=previous.filter(x=>x.day<=day && mine(x.row)).at(-1);
    if(found) {
      found.row.scrollIntoView({block:'center',behavior:'instant'});
      await wait(300);guard();
      return {day:found.day,label:found.label};
    }
    if(!previous.length) return null;
    const reversed=getComputedStyle(area).flexDirection==='column-reverse';
    const top=reversed?area.clientHeight-area.scrollHeight:0;
    const step=Math.max(1,Math.floor(area.clientHeight*0.3));
    const next=Math.max(top,area.scrollTop-step);
    report('Looking for your remaining messages · '+(page+1)+' · No deletions');
    // Trigger a load even when the viewport already rests at the edge.
    if(Math.abs(area.scrollTop-top)<2) {
      area.scrollTop=Math.min(reversed?0:area.scrollHeight-area.clientHeight,top+Math.min(step,50));
      await wait(120);guard();
    }
    area.scrollTop=next;
    let changed=null;
    const until=Date.now()+10000;
    while(Date.now()<until) {
      await wait(200);guard();
      const rows=view();
      const labels=new Set(previous.map(x=>x.label));
      if(rows.map(x=>x.label).join('\n')!==previous.map(x=>x.label).join('\n')) {
        if(!rows.some(x=>labels.has(x.label))) return null;
        changed=rows;break;
      }
    }
    if(!changed) return null;
    previous=changed;
  }
  return null;
}
async function fastDateJump(day,check,automatic=false,minute=null,target=null) {
  const url=location.href, title=conversation()?.getAttribute('aria-label');
  const guard=()=>{
    if(stopped || location.href!==url) throw Error('Date lookup stopped. No deletions.');
    const current=conversation();
    if(current && current.getAttribute('aria-label')!==title) throw Error('Conversation changed.');
  };
  async function until(find,timeout) {
    const end=Date.now()+timeout;
    do {
      guard();
      const value=find();
      if(value) return value;
      await wait(150);
    } while(Date.now()<end);
  }
  check();
  const response=await resumeRequest('STM_DATE_LOOKUP',{url,day,minute});
  guard();
  const anchors=response?.anchors;
  // A date on either side can be useful on sparse days. Only the exact
  // requested outgoing label is ever allowed to continue an unsend run.
  if(!anchors?.length) return 'No indexed text near this date. Use Find by scrolling. No deletions.';
  const findSearch=()=>visible(document,buttons).find(el=>label(el)==='Search');
  if(!resumeSearchInput()) {
    if(!findSearch()) {
      const info=await until(()=>visible(document,'[aria-label="Conversation information"]')[0],6000);
      if(info) clickElement(info);
    }
    const search=await until(findSearch,6000);
    if(!search) return 'Open Search in conversation and try again. No deletions.';
    clickElement(search);
  }
  if(!await until(resumeSearchInput,6000)) return 'Conversation search unavailable. No deletions.';
  const deadline=Date.now()+30000;
  const used=new Set();
  for(const [date,...anchor] of anchors) {
    if(Date.now()>deadline) break;
    guard();
    const phrase=anchor[2];
    const word=anchor[3];
    const query=word || phrase;
    if(used.has(query)) continue;
    used.add(query);
    report('Finding '+date+' · nearby search '+used.size+'/'+anchors.length+' · No deletions');
    const sent=await resumeRequest('STM_SEARCH_ENTER',{phrase:query,url});
    if(!sent?.ok) { guard(); continue; }
    await wait(450);
    const skip=new Set();
    for(let attempt=0;attempt<2 && Date.now()<deadline;attempt++) {
      const result=await until(()=>{
        if(resumeSearchInput()?.value!==query) throw Error('Search changed. No deletions.');
        return dateResult(phrase,skip,word) || (resumeSearchPanes().some(p=>/No results found/i.test(p.innerText))?'empty':null);
      },3500);
      if(!result || result==='empty') break;
      guard();
      if(!result.isConnected || dateResult(phrase,skip,word)!==result) continue;
      skip.add(withoutResultAge(result.innerText));
      clickElement(result);
      const locate=()=>{
        const root=conversation();
        if(!root) return null;
        return (target && verifyResumeMarker(root,target)) || dateMatch(root,date,anchor);
      };
      const row=await until(locate,4500);
      if(!row) { if(!dateResult(phrase,skip,word)) break; continue; }
      await wait(450);
      guard();
      const live=locate();
      if(!live) continue;
      live.scrollIntoView({block:'center',behavior:'instant'});

      if(automatic) return {date,row:live};
      if(date===day) {
        const complete=await positionAtDayEnd(day,guard);
        if(!complete) return 'Found '+day+', but could not verify the end of that day. No deletions. Load newer messages before starting.';
        const remaining=await findFirstRemaining(day,guard);
        if(!remaining) return 'Reached '+day+' but could not verify a remaining message. No deletions. Check the visible history before starting.';
        return 'Found an outgoing item on '+remaining.day+' · No deletions. Some items cannot be unsent. Check Start from here to work backward.';
      }
      return 'No exact match for '+day+'. Showing nearby '+date+' at '+anchor[0]+' · No deletions. Check the position before starting.';
    }
  }
  return 'Could not verify a nearby message. Try Find by scrolling. No deletions.';
}

// A date search only positions the viewport. The full outgoing label
// (including timestamp) remains mandatory for automatic continuation.
function resumeMinute(label) {
  const match=normalizeResumeText(label).split(': ')[0].match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\s+by /i);
  if(!match) return null;
  if(Number(match[2])>59 || (match[3] ? Number(match[1])<1 || Number(match[1])>12 : Number(match[1])>23)) return null;
  const h=match[3]?Number(match[1])%12+(/^pm$/i.test(match[3])?12:0):Number(match[1]);
  return h*60+Number(match[2]);
}

async function locateAfterDateJump(resume,check) {
  const {target}=resume;
  if(!target?.day || !target.fullLabel) return null;
  const minute=resumeMinute(target.fullLabel);
  if(minute===null) return null;
  function guard() {
    check();
    const root=conversation();
    if(root && root.getAttribute('aria-label')!==resume.title) throw Error('Conversation changed during date lookup.');
    return root;
  }
  guard();
  report('Jumping to '+target.day+' after refresh…');
  const jump=await fastDateJump(target.day,guard,true,minute,target);
  if(!jump?.date) return null;
  let direction;
  const deadline=Date.now()+14000;
  for(let page=0;page<=8 && Date.now()<deadline;page++) {
    const root=guard();
    if(!root) return null;
    const match=verifyResumeMarker(root,target);
    if(match) {
      match.scrollIntoView({block:'center',behavior:'instant'});
      await wait(450);
      const current=guard();
      const landed=current && resumeLanding(current,target,null);
      return landed ? {...landed,mode:'date and exact message',before:null} : null;
    }
    const rows=all(root,messageSelector);
    // Encrypted history may mount the matching minute in several frames.
    if(!page && location.pathname.includes('/e2ee/')){
      const until=Date.now()+1800;
      while(Date.now()<until && !verifyResumeMarker(root,target)){
        await wait(150);
        if(guard()!==root)return null;
      }
      if(verifyResumeMarker(root,target))continue;
    }
    const minutes=rows.filter(row=>oldestDate([row])===target.day)
      .map(row=>resumeMinute(row.getAttribute('aria-label'))).filter(t=>t!==null);
    if(page===8) return null;
    const days=rows.map(row=>oldestDate([row])).filter(day=>day && day>'2003-12-31');
    if(!minutes.length && !days.length) return null;
    const older=minutes.length ? minute<Math.min(...minutes) : days.every(day=>day>target.day);
    if(!older && (minutes.length ? minute<=Math.max(...minutes) : !days.every(day=>day<target.day))) return null;
    if(direction!==undefined && direction!==older) return null;
    direction=older;
    const area=scrollParent(root);
    if(!area) return null;
    const edgeLabel=()=>all(root,messageSelector).filter(row=>oldestDate([row])).at(older?0:-1)?.getAttribute('aria-label');
    const before=edgeLabel();
    const reversed=getComputedStyle(area).flexDirection==='column-reverse';
    const extent=area.scrollHeight-area.clientHeight;
    const edge=(older?0:extent)-(reversed?extent:0);
    report('Checking nearby messages on '+target.day+' · '+(page+1)+'/8');
    if(Math.abs(area.scrollTop-edge)<4) {
      area.scrollTop=edge+(older?1:-1)*Math.min(300,area.clientHeight/2);
      await wait(120);
      if(guard()!==root) return null;
    }
    area.scrollTop=edge;
    const end=Date.now()+3000;
    while(Date.now()<end && edgeLabel()===before) {
      await wait(150);
      if(guard()!==root) return null;
    }
    if(edgeLabel()===before) return null;
    await wait(200);
  }
  return null;
}
