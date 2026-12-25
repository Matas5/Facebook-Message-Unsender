const refreshInterval = 50;
const manualStopLimit = 100;
const normalizeResumeText = text => (text || '').replace(/\s+/g,' ').trim();
// Messenger briefly mounts an unnamed conversation while restoring the page.
// It is not evidence that the chat changed; the exact title is still required
// before searching or handing off to the deletion loop.
const pendingConversationTitle = title => /^Messages in (?:conversation with|chat(?: with)?)\s*$/i.test(title || '');
const resumeTitleChanged = (title,expected) => !!title && title!==expected && !pendingConversationTitle(title);
const resumeRequest = (action, data={}) => chrome.runtime.sendMessage({action,...data});

function resumeTarget(marker) {
  const fullLabel = normalizeResumeText(marker?.getAttribute('aria-label'));
  const [header,...body] = fullLabel.split(': ');
  const phrase=body.join(': ');
  if(!/^(?:Enter, )?Message sent .* by You$/i.test(header) || phrase.length>200 || removedText.test(phrase)) return null;
  const clean=checkpointPhrase(phrase);
  if(!clean) return null;
  // Search with the cleaned phrase but verify the complete original message.
  return {fullLabel,phrase};
}

// Capture nearby incoming text while it is still mounted. These are only
// navigation hints: a matching result does not establish a resume position.
function incomingResumeHints(root,marker) {
  const rows=all(root,messageSelector), at=rows.indexOf(marker), hints=[];
  if(at<0) return hints;
  for(let distance=1;distance<=12 && hints.length<2;distance++) {
    for(const i of [at-distance,at+distance]) {
      const row=rows[i];
      if(!row || mine(row)) continue;
      const label=normalizeResumeText(row.getAttribute('aria-label'));
      const [header,...parts]=label.split(': '), phrase=parts.join(': ');
      if(!/^(?:Enter, )?Message sent .+ by (?!You$|a participant$).+$/i.test(header) ||
         phrase.length<12 || phrase.length>200 || removedText.test(phrase) || !checkpointPhrase(phrase)) continue;
      if(!hints.some(h=>h.phrase===phrase)) hints.push({phrase,incoming:true});
      if(hints.length===2) break;
    }
  }
  return hints;
}

// Store unique rows on both sides while the checkpoint is still mounted.
// They prove the position even if Messenger omits the selected row on jump.
function captureResumeAnchors(root,marker) {
  const rows=all(root,messageSelector), at=rows.indexOf(marker);
  if(at<0) return null;
  const labels=rows.map(row=>normalizeResumeText(row.getAttribute('aria-label')));
  const gaps=all(root,'[aria-label*="Messages are missing"]');
  function choose(step) {
    for(let i=at+step; i>=0 && i<rows.length && Math.abs(i-at)<=20; i+=step) {
      const label=labels[i], body=label.split(': ').slice(1).join(': ');
      if(!label || !body || removedText.test(body) || labels.indexOf(label)!==labels.lastIndexOf(label) || messageMinute(label)===null) continue;
      const older=step<0?rows[i]:marker, newer=step<0?marker:rows[i];
      if(gaps.some(g=>(older.compareDocumentPosition(g)&Node.DOCUMENT_POSITION_FOLLOWING) &&
          (g.compareDocumentPosition(newer)&Node.DOCUMENT_POSITION_FOLLOWING))) return null;
      return label;
    }
    return null;
  }
  const older=choose(-1), newer=choose(1);
  return older && newer ? {older,newer} : null;
}

function anchoredCheckpointFallback(root,target) {
  if(!root || !target.anchors?.older || !target.anchors?.newer) return null;
  const rows=all(root,messageSelector);
  const find=label=>rows.filter(row=>normalizeResumeText(row.getAttribute('aria-label'))===label);
  const older=find(target.anchors.older), newer=find(target.anchors.newer);
  if(older.length!==1 || newer.length!==1 || rows.indexOf(older[0])>=rows.indexOf(newer[0])) return null;
  const gaps=all(root,'[aria-label*="Messages are missing"]');
  if(gaps.some(g=>(older[0].compareDocumentPosition(g)&Node.DOCUMENT_POSITION_FOLLOWING) &&
      (g.compareDocumentPosition(newer[0])&Node.DOCUMENT_POSITION_FOLLOWING))) return null;
  return {marker:newer[0],mode:'verified surrounding messages',anchorBoundary:true,
    key:'anchors:'+target.anchors.older+'|'+target.anchors.newer};
}

// A snippet only nominates a result to inspect. It never authorizes
// continuation; verifyResumeMarker checks the full outgoing row in the chat.
function withoutResultAge(text) {
  return normalizeResumeText(text).replace(/(?:\s*[·•]\s*|\s+)(?:\d+\s*(?:s|m|h|d|w|mo|y|sec|mins?|hours?|days?|weeks?|months?|years?)(?: ago)?|yesterday|today)$/i,'').trim();
}
function snippetOverlap(text,phrase) {
  // Messenger can start in the middle, cut words and repeat fragments
  // on either side of an ellipsis. Compare contiguous runs only.
  const norm=s=>normalizeResumeText(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
  const target=norm(phrase);
  if(!target) return 0;
  let best=0;
  for(const piece of text.split(/…|\.{2,}/)) {
    const words=norm(piece).split(' ');
    for(let i=0;i<words.length-1;i++) {
      let run=words[i];
      for(let j=i+1;j<words.length;j++) {
        run+=' '+words[j];
        if(!target.includes(run)) break;
        if(run.length>=9) best=Math.max(best,run.length);
      }
    }
  }
  return best;
}
function searchNames(value) {
  return [...new Set(normalizeResumeText(value).split(' • ').map(normalizeResumeText).filter(Boolean))];
}
const foldSender = value => normalizeResumeText(value).normalize('NFC').toLowerCase();
function ownResultScore(text,senderName,phrase,separateSender=false) {
  return Math.max(0,...searchNames(senderName).map(sender=>scoreSender(text,sender,phrase,separateSender)));
}
function scoreSender(text,sender,phrase,separateSender) {
  const message=normalizeResumeText(phrase);
  const row=normalizeResumeText(text).normalize('NFC');
  const name=normalizeResumeText(sender).normalize('NFC');
  const lines=(text || '').split(/\r?\n/).map(normalizeResumeText).filter(Boolean);
  if(!name || !message || row[name.length]!==' ' ||
     foldSender(row.slice(0,name.length))!==foldSender(name) ||
     (foldSender(lines[0])!==foldSender(name) && !separateSender)) return 0;
  const raw=row.slice(name.length+1), body=withoutResultAge(raw);
  if(raw===message || body===message) return 10000;
  if(!/…|\.{2,}/.test(body) && body.length>=message.length) return 0;
  return snippetOverlap(body,message);
}
function matchesOwnSearchResult(...args) {
  return ownResultScore(...args)>0;
}

const resumeSearchInput=()=>visible(document,'input[placeholder="Search in conversation"]')[0];
function resumeSearchPanes() {
  const panes=[];
  for(let pane=resumeSearchInput()?.parentElement;pane && !pane.contains(conversation());pane=pane.parentElement)
    panes.push(pane);
  return panes;
}

function ownSearchResults(phrase,senderName) {
  const names=searchNames(senderName);
  const selector=buttons+', a[href], [role="link"], [role="option"], [role="listitem"], [tabindex="0"]';
  for(const pane of resumeSearchPanes()) {
    if(!/\b\d+\+? results?\b/i.test(pane.innerText || '') &&
       !/\b\d+\+? results?\b/i.test(pane.textContent || '')) continue;
    const scores=new Map();
    const candidates=visible(pane,selector).filter(el=>{
      if(el.contains(resumeSearchInput()) || el.closest('form') || !enabled(el)) return false;
      const text=el.innerText;
      const labels=new Set([...el.querySelectorAll('span,div,strong,b')]
        .filter(part=>isProbablyVisible(part)).map(part=>foldSender(part.innerText)));
      // Bind each inline name to its own label. A prefix or an alias in
      // someone else's message body cannot establish authorship.
      const score=Math.max(0,...names.map(name=>scoreSender(text,name,phrase,labels.has(foldSender(name)))));
      if(score) scores.set(el,score);
      return !!score;
    });
    // Prefer the innermost complete result rather than a wrapper that may
    // contain several controls. Keep the displayed newest-first order.
    const rows=candidates.filter(el=>!candidates.some(other=>other!==el && el.contains(other)));
    if(rows.length) return rows.sort((a,b)=>scores.get(b)-scores.get(a));
  }
  return [];
}

// Incoming-message hints may use a nickname in search results. They may
// nominate a row to inspect, but cannot themselves authorize continuation.
function hintSearchResults(phrase,wordOnly=false) {
  const selector=buttons+', a[href], [role="link"], [role="option"], [role="listitem"], [tabindex="0"]';
  for(const pane of resumeSearchPanes()) {
    if(!/\b\d+\+? results?\b/i.test((pane.innerText||'')+' '+(pane.textContent||''))) continue;
    const scores=new Map();
    const candidates=visible(pane,selector).filter(el=>{
      if(el.contains(resumeSearchInput()) || el.closest('form') || !enabled(el)) return false;
      const body=withoutResultAge(el.innerText);
      const score=wordOnly ? (body.toLocaleLowerCase().includes(normalizeResumeText(phrase).toLocaleLowerCase()) ? 1 : 0) :
        body.endsWith(' '+normalizeResumeText(phrase)) ? 10000 : snippetOverlap(body,phrase);
      if(score) scores.set(el,score);
      return !!score;
    });
    const rows=candidates.filter(el=>!candidates.some(other=>other!==el && el.contains(other)));
    if(rows.length) return rows.sort((a,b)=>scores.get(b)-scores.get(a));
  }
  return [];
}

// Messenger can change the accessibility timestamp or the leading "Enter,"
// hint when search highlights a row. Check authorship and complete body text
// independently of the timestamp. Never accept a substring or incoming row.
function resumeBodyMatches(marker,target) {
  if(!marker || !mine(marker)) return false;
  const name=normalizeResumeText(marker.getAttribute('aria-label'));
  const [header,...body]=name.split(': ');
  return / by You$/i.test(header) || /^Message from You$/i.test(header)
    ? !!target.phrase && body.join(': ')===normalizeResumeText(target.phrase)
    : false;
}
function resumeMarkerVisible(marker,root) {
  if(!marker?.isConnected) return false;
  const style=getComputedStyle(marker);
  const rect=marker.getBoundingClientRect();
  if(!rect.width || !rect.height || style.display==='none' || style.visibility==='hidden') return false;
  const bounds=root.getBoundingClientRect();
  let top=Math.max(0,bounds.top), bottom=Math.min(window.innerHeight,bounds.bottom);
  let left=Math.max(0,bounds.left), right=Math.min(window.innerWidth,bounds.right);
  // Use the row's own clipping ancestors, not a scroller inferred from
  // another row, which can be wrong while search results are open.
  for(let el=marker.parentElement;el && el!==root;el=el.parentElement) {
    const style=getComputedStyle(el), r=el.getBoundingClientRect();
    if(/auto|scroll|hidden|clip/.test(style.overflowY)) {
      top=Math.max(top,r.top); bottom=Math.min(bottom,r.bottom);
    }
    if(/auto|scroll|hidden|clip/.test(style.overflowX)) {
      left=Math.max(left,r.left); right=Math.min(right,r.right);
    }
  }
  return Math.min(rect.bottom,bottom)>Math.max(rect.top,top) &&
    Math.min(rect.right,right)>Math.max(rect.left,left);
}
function verifyResumeMarker(root,target) {
  // Messenger can give the accessible message button a zero-sized box
  // while drawing the highlight on a separate bubble in the same row.
  const canonical=text=>normalizeResumeText(text).replace(/^Enter,\s*/i,'');
  const candidates=markers(root).filter(el=>el.isConnected && resumeBodyMatches(el,target));
  if(target.fullLabel) {
    const exact=candidates.filter(el=>canonical(el.getAttribute('aria-label'))===canonical(target.fullLabel));
    return exact.length===1 ? exact[0] : null;
  }
  // The read-only popup test only has a query, without a saved date.
  if(candidates.length!==1) return null;
  const marker=candidates[0];
  const header=canonical(marker.getAttribute('aria-label')).split(': ')[0];
  const date=header.replace(/^Message sent /,'').replace(/ by You$/,'');
  const expected='At '+date+', You: '+normalizeResumeText(target.phrase)+', Highlighted';
  const highlighted=all(root,'[aria-label$=", Highlighted"]').some(el=>
    normalizeResumeText(el.getAttribute('aria-label'))===expected);
  return highlighted || resumeMarkerVisible(marker,root) ? marker : null;
}

// A search jump can render the highlighted bubble with a different label or
// replace its DOM node. Observe the actual chat viewport, not the search pane.
function resumeViewport(root) {
  const rows=all(root,messageSelector).filter(el=>resumeMarkerVisible(el,root));
  const outgoing=rows.filter(mine);
  return {root, outgoing, key:JSON.stringify(rows.map(el=>el.getAttribute('aria-label')))};
}
function resumeLanding(root,target,before) {
  if(!root) return null;
  const marker=verifyResumeMarker(root,target);
  if(marker) return {marker,mode:'exact message',key:'exact:'+marker.getAttribute('aria-label')};
  // Both previously captured neighbors must be present in their original
  // order, with no explicit missing-history gap between them.
  return anchoredCheckpointFallback(root,target);
}

// If the original row is unavailable, an outgoing deleted placeholder at its
// saved date and minute supplies a time boundary. Several placeholders in the
// same minute are fine: resume includes the whole minute, not a particular row.
function deletedCheckpointFallback(root,target) {
  if(!root || !target.day || !target.fullLabel) return null;
  const minute=resumeMinute(target.fullLabel);
  if(minute===null) return null;
  const rows=all(root,messageSelector);
  const deleted=rows.filter(row=>{
    const label=normalizeResumeText(row.getAttribute('aria-label'));
    const [head,...body]=label.split(': ');
    return / by You$/i.test(head) && removedText.test(body.join(': ')) &&
      oldestDate([row])===target.day && resumeMinute(label)===minute;
  });
  if(!deleted.length) return null;
  return {marker:deleted[0],mode:'deleted checkpoint boundary',deletedBoundary:true,
    key:'deleted:'+target.fullLabel};
}

// Some encrypted histories omit the checkpoint and its deleted placeholder.
// If the loaded history brackets the saved time, restart at the newer row so
// the run overlaps the interval. Never cross an explicit missing-history marker.
function bracketedCheckpointFallback(root,target) {
  if(!root || !target.day || !target.fullLabel) return null;
  const wanted=messageMinute(target.fullLabel);
  if(wanted===null) return null;
  const rows=all(root,messageSelector);
  const gaps=all(root,'[aria-label*="Messages are missing"]');
  for(let i=0;i<rows.length-1;i++) {
    const older=rows[i], newer=rows[i+1];
    // At least one neighboring row must be on the checkpoint's day. Sparse
    // conversations can have their previous (or next) message on another day.
    if(oldestDate([older])!==target.day && oldestDate([newer])!==target.day) continue;
    const lo=messageMinute(older.getAttribute('aria-label'));
    const hi=messageMinute(newer.getAttribute('aria-label'));
    // The saved minute may contain other incoming or outgoing rows even when
    // the checkpoint itself is gone. Start from the first later minute so the
    // entire checkpoint minute remains inside the overlapping scan.
    if(lo===null || hi===null || !(lo<=wanted && wanted<hi)) continue;
    if(gaps.some(gap=>(older.compareDocumentPosition(gap)&Node.DOCUMENT_POSITION_FOLLOWING) &&
       (gap.compareDocumentPosition(newer)&Node.DOCUMENT_POSITION_FOLLOWING))) continue;
    return {marker:newer,mode:'overlapping nearby history',overlapBoundary:true,
      key:'overlap:'+normalizeResumeText(newer.getAttribute('aria-label'))};
  }
  return null;
}
function searchList() {
  // Stay within the conversation search sidebar, never the chat history.
  for(const pane of resumeSearchPanes()) {
    if(!/\b\d+\+? results?\b/i.test(pane.innerText || '')) continue;
    const lists=[pane,...all(pane,'div,section,ul,[role="list"]')].filter(el=>
      el.clientHeight>0 && el.scrollHeight>el.clientHeight+1 &&
      /auto|scroll|overlay/.test(getComputedStyle(el).overflowY) &&
      el.querySelector(buttons+', [role="option"], [role="link"], [tabindex="0"]'));
    if(lists.length) return lists.sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0];
  }
  return null;
}

// Search sometimes opens the correct day while leaving the selected message
// just outside the mounted history. Inspect a few adjacent history pages, but
// accept only the original full outgoing label (including its timestamp).
async function findNearbyResumeMarker(target,checkChat,show) {
  if(!target.day || !target.fullLabel) return null;
  const minute=resumeMinute(target.fullLabel);
  if(minute===null) return null;
  let direction;
  for(let page=0;page<4;page++) {
    checkChat();
    const root=conversation();
    if(!root) return null;
    const exact=verifyResumeMarker(root,target);
    if(exact) return {marker:exact,mode:'exact message',key:'exact:'+exact.getAttribute('aria-label')};
    const rows=all(root,messageSelector);
    const times=rows.filter(row=>oldestDate([row])===target.day)
      .map(row=>resumeMinute(row.getAttribute('aria-label'))).filter(t=>t!==null);
    if(!times.length) return null;
    const older=minute<Math.min(...times), newer=minute>Math.max(...times);
    // If the target's minute is already loaded, more scrolling cannot prove
    // that a different row is the saved message.
    if(!older && !newer || direction!==undefined && direction!==older) return null;
    direction=older;
    const area=scrollParent(root);
    if(!area) return null;
    const before=rows.map(row=>row.getAttribute('aria-label')).join('\n');
    const reversed=getComputedStyle(area).flexDirection==='column-reverse';
    const extent=area.scrollHeight-area.clientHeight;
    const edge=(older?0:extent)-(reversed?extent:0);
    if(Math.abs(area.scrollTop-edge)<4) {
      area.scrollTop=edge+(older?1:-1)*Math.min(300,area.clientHeight/2);
      await wait(120);
    }
    area.scrollTop=edge;
    show('Checking nearby messages for the exact saved position…');
    const end=Date.now()+3000;
    while(Date.now()<end) {
      await wait(150);checkChat();
      if(conversation()!==root) return null;
      const marker=verifyResumeMarker(root,target);
      if(marker) return {marker,mode:'exact message',key:'exact:'+marker.getAttribute('aria-label')};
      if(all(root,messageSelector).map(row=>row.getAttribute('aria-label')).join('\n')!==before) break;
    }
  }
  return null;
}

async function selectResumePosition(target,senderName,checkChat,show=()=>{}) {
  const query=resumeSearchInput()?.value;
  const tried=new WeakSet();
  const attempts=new Map();
  const deadline=Date.now()+45000;
  let idleSince=Date.now(), steps=0, lastTop=-1, lastHeight=-1;
  while(true) {
    checkChat();
    if(Date.now()>deadline) throw Object.assign(Error('Could not verify the saved message within 45 seconds. Your position is saved.'),{retrySearch:true});
    if(!query || resumeSearchInput()?.value!==query) throw Error('Conversation search changed.');
    const root=conversation();
    const matches=ownSearchResults(target.phrase,senderName);
    const loaded=resumeLanding(root,target,null) || deletedCheckpointFallback(root,target) || bracketedCheckpointFallback(root,target);
    if(loaded) {
      const exactHit=matches.some(el=>withoutResultAge(el.innerText).endsWith(' '+normalizeResumeText(target.phrase)));
      return exactHit && (loaded.deletedBoundary || loaded.overlapBoundary) ? {...loaded,requireCheckpoint:true} : loaded;
    }
    const candidate=matches.find(el=>!tried.has(el));
    if(candidate) {
      candidate.scrollIntoView({block:'nearest'});
      await wait(150);
      checkChat();
      if(resumeSearchInput()?.value!==query) throw Error('Conversation search changed.');
      if(candidate.isConnected && ownSearchResults(target.phrase,senderName).includes(candidate)) {
        // A re-render may replace a clicked result with a fresh node.
        const list=searchList();
        const offset=list && candidate.getBoundingClientRect && list.getBoundingClientRect
          ? Math.round(list.scrollTop+candidate.getBoundingClientRect().top-list.getBoundingClientRect().top)
          : list?.scrollTop;
        const key=offset+'|'+matches.indexOf(candidate)+'|'+candidate.innerText;
        const count=(attempts.get(key)||0)+1;
        if(count>2) { tried.add(candidate); continue; }
        attempts.set(key,count);
        tried.add(candidate);
        const landing=await openResumeResult(candidate,target,checkChat,show);
        if(landing) return landing;
        idleSince=Date.now();
        continue;
      }
    }
    const list=searchList();
    if(list) {
      if(list.scrollTop>lastTop || list.scrollHeight>lastHeight) {
        idleSince=Date.now();
        lastTop=list.scrollTop;
        lastHeight=list.scrollHeight;
      }
      const next=Math.min(list.scrollTop+Math.max(1,Math.floor(list.clientHeight*0.75)),
        list.scrollHeight-list.clientHeight);
      if(next>list.scrollTop+0.5) {
        list.scrollTop=next;
        show('Searching older results for your exact message… '+(++steps)+' scrolls');
      }
    }
    if(Date.now()-idleSince>6000)
      throw Object.assign(Error('Search stopped loading results without a verified match from '+senderName+'.'),{retrySearch:true});
    await wait(250);
  }
}

// Search hints are not checkpoints. Inspect matching results across the
// sidebar, but only accept the exact saved outgoing message in the chat.
async function selectNearbyResumePosition(target,query,findResults,checkChat,show=()=>{},quick=false) {
  const tried=new WeakSet(), attempts=new Map();
  const deadline=Date.now()+45000;
  let idleSince=Date.now(),lastTop=-1,lastHeight=-1,steps=0;
  while(Date.now()<deadline) {
    checkChat();
    if(resumeSearchInput()?.value!==query) throw Error('Conversation search changed.');
    const candidate=findResults().find(el=>!tried.has(el));
    if(candidate) {
      candidate.scrollIntoView({block:'nearest'});
      await wait(150);checkChat();
      if(resumeSearchInput()?.value!==query) throw Error('Conversation search changed.');
      if(candidate.isConnected && findResults().includes(candidate)) {
        const list=searchList();
        const offset=list && candidate.getBoundingClientRect && list.getBoundingClientRect
          ? Math.round(list.scrollTop+candidate.getBoundingClientRect().top-list.getBoundingClientRect().top)
          : list?.scrollTop;
        const key=offset+'|'+candidate.innerText;
        const count=(attempts.get(key)||0)+1;
        tried.add(candidate);
        if(count>2) continue;
        attempts.set(key,count);
        const before=resumeViewport(conversation());
        const landing=await openResumeResult(candidate,target,checkChat,show,false,quick);
        if(landing) return landing;
        // A nearby result can still locate a checkpoint that was unsent.
        // Only accept an actual visible bracket around the saved time after
        // the search jump changed the conversation; a placeholder alone is
        // not proof that it is the saved message.
        const root=conversation(), after=root && resumeViewport(root);
        if(after && (after.root!==before.root || after.key!==before.key)) {
          const overlap=bracketedCheckpointFallback(root,target);
          if(overlap && resumeMarkerVisible(overlap.marker,root)) return overlap;
        }
        idleSince=Date.now();
        continue;
      }
    }
    const list=searchList();
    if(list) {
      if(list.scrollTop>lastTop || list.scrollHeight>lastHeight) {
        idleSince=Date.now();lastTop=list.scrollTop;lastHeight=list.scrollHeight;
      }
      const next=Math.min(list.scrollTop+Math.max(1,Math.floor(list.clientHeight*0.75)),list.scrollHeight-list.clientHeight);
      if(next>list.scrollTop+0.5) {
        list.scrollTop=next;
        show('Checking nearby search results… '+(++steps)+' scrolls');
      }
    }
    if(Date.now()-idleSince>6000) break;
    await wait(250);
  }
  throw Object.assign(Error('Nearby search results did not lead to the verified saved message.'),{retrySearch:true});
}

async function openResumeResult(candidate,target,checkChat,show,allowFallback=true,quick=false) {
  const before=resumeViewport(conversation());
  const partial=!withoutResultAge(candidate.innerText).endsWith(' '+normalizeResumeText(target.phrase));
  // When our complete saved text is still a search hit, a deleted placeholder
  // from that minute does not prove that this particular message was unsent.
  const fallback=()=>{
    if(!allowFallback) return null;
    const root=conversation();
    const result=deletedCheckpointFallback(root,target) || bracketedCheckpointFallback(root,target);
    return result && {...result,requireCheckpoint:!partial};
  };
  show('Checking your matching search result…');
  clickElement(candidate);
  const deadline=Date.now()+(quick?5000:12000);
  let stableKey=null, stableSince=0;
  do {
    checkChat();
    const root=conversation();
    const landing=resumeLanding(root,target,before);
    if(!landing && partial && Date.now()>deadline-(quick?3500:6000)) {
      const nearby=await findNearbyResumeMarker(target,checkChat,show);
      return nearby || fallback() || null;
    }
    if(!landing && root && (partial || target.fullLabel) && Date.now()>deadline-9000) {
      // The same reply can occur on different dates. Keep looking when
      // Messenger explicitly highlights a different copy of our own text.
      const suffix=', You: '+normalizeResumeText(target.phrase)+', Highlighted';
      const other=all(root,'[aria-label$=", Highlighted"]').some(el=>
        normalizeResumeText(el.getAttribute('aria-label')).endsWith(suffix));
      if(allowFallback && (other || (partial && all(root,'[aria-label$=", Highlighted"]').length)))
        return fallback() || null;
    }
    const key=landing ? landing.mode+' '+landing.key : null;
    if(key!==stableKey) { stableKey=key; stableSince=Date.now(); }
    if(landing && Date.now()-stableSince >= (landing.marker ? 450 : 1800)) {
      show('Search jump verified · '+landing.mode);
      return {...landing,before};
    }
    await wait(125);
  } while(Date.now()<deadline);
  return await findNearbyResumeMarker(target,checkChat,show) || fallback() || null;
}

// Short queries are navigation hints only. Keep the saved label intact.
function resumeQueries(phrase) {
  const clean=checkpointPhrase(phrase)?.phrase;
  if(!clean) return [];
  const words=(clean.match(/[\p{L}\p{M}]+/gu)||[]).filter(w=>w.length>=5 && w.length<=32);
  const seen=new Set([clean.toLowerCase()]);
  const queries=[clean];
  for(const word of words.sort((a,b)=>b.length-a.length)) {
    if(seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    queries.push(word);
    if(queries.length===4) break;
  }
  return queries;
}
async function findResumeMessage(resume) {
  // The checkpoint may already be mounted even when Messenger's search
  // index omits it. Check the live conversation before any date or search
  // jump can move away from the correct position.
  const root=conversation();
  if(root && root.getAttribute('aria-label')===resume.title) {
    const loaded=resumeLanding(root,resume.target,null);
    if(loaded) return {...loaded,before:null};
  }
  const queries=resumeQueries(resume.target.phrase);
  if(!queries.length) throw Error('The saved message needs at least two searchable words.');
  // Exact text is most selective. If Messenger omits that row, search a
  // nearby message before trying broad single-word matches in a long chat.
  const attempts=[{query:queries[0],neighbor:null}];
  const seenNeighbors=new Set();
  for(const neighbor of resume.target.neighbors || []) {
    const phrase=typeof neighbor==='string' ? neighbor : neighbor?.phrase;
    if(!phrase || seenNeighbors.has(phrase)) continue;
    seenNeighbors.add(phrase);
    const choices=resumeQueries(phrase);
    if(choices.length) {
      attempts.push({neighbor,query:choices[0]});
      if(choices[1]) attempts.push({neighbor,query:choices[1]});
    }
  }
  attempts.push(...queries.slice(1).map(query=>({query,neighbor:null})));
  let reason;
  for(const [index,{query,neighbor}] of attempts.entries()) {
    if(stopped || location.href!==resume.url) throw Error('Stopped or conversation changed.');
    try {
      const result=await findResumeByPhrase(resume,neighbor,query,index===0);
      if(result) return result;
    } catch(error) {
      if(stopped || location.href!==resume.url || !error.retrySearch) throw error;
      reason=error.message;
    }
    if(index+1<attempts.length) report('Trying another search · '+(index+2)+' of '+attempts.length);
  }
  throw Error('Could not verify the saved message after '+attempts.length+' searches. '+(reason||''));
}
async function findResumeByPhrase(resume,neighbor,query,first) {
  const senderName=normalizeResumeText(resume.senderName);
  const searchPhrase=(typeof neighbor==='string' ? neighbor : neighbor?.phrase) || resume.target.phrase;
  const incomingHint=!!neighbor && typeof neighbor==='object' && neighbor.incoming===true;
  if(!query) throw Error('The saved message needs at least two searchable words.');
  if(!senderName) throw Error('Set your Messenger search-result sender name in the extension before starting a refresh-and-resume run.');
  const checkChat = () => {
    if (stopped) throw Error('Stopped by you.');
    const currentTitle=conversation()?.getAttribute('aria-label');
    if(resumeTitleChanged(currentTitle,resume.title)) throw Error('Conversation changed during search.');
    if (location.href!==resume.url) throw Error('The original conversation changed.');
  };
  async function waitFor(find, error, timeout=15000) {
    const end=Date.now()+timeout;
    do {
      checkChat();
      const found=find();
      if(found) return found;
      await wait(125);
    } while(Date.now()<end);
    throw Error(error);
  }
  async function waitForConversation(error) {
    let elapsed=0, nextNotice=15000;
    while(elapsed<90000) {
      checkChat();
      if(conversation()?.getAttribute('aria-label')===resume.title) return;
      if(elapsed>=nextNotice) {
        report('Waiting for the original conversation to finish loading…');
        nextNotice+=15000;
      }
      const before=Date.now();
      await wait(125);
      // Sleep or a suspended tab can make a short timer take hours. Give
      // Messenger time to render after waking, but keep the wait bounded.
      elapsed+=Math.min(5000,Math.max(125,Date.now()-before));
    }
    checkChat();
    if(conversation()?.getAttribute('aria-label')===resume.title) return;
    throw Object.assign(Error(error),{conversationLoadTimeout:true});
  }
  await waitForConversation(
    'Could not verify the original conversation after refresh.');
  if(first && resume.target.day) {
    const landed=await locateAfterDateJump(resume,checkChat);
    checkChat();
    if(landed) return landed;
    const boundary=deletedCheckpointFallback(conversation(),resume.target) || bracketedCheckpointFallback(conversation(),resume.target);
    if(boundary) return boundary;
    report('Checking the saved message by phrase…');
    await waitForConversation(
      'Could not verify the conversation after date lookup.');
  }
  const findInput=resumeSearchInput;
  if(!findInput()) {
    // The info pane controls the conversation-specific search.
    const findSearch=()=>visible(document,buttons).find(el=>label(el)==='Search');
    if(!findSearch()) {
      const info=await waitFor(()=>visible(document,'[aria-label="Conversation information"]')[0],
        'Could not open conversation information.');
      clickElement(info);
    }
    const search=await waitFor(findSearch,'Could not open Search in conversation.');
    clickElement(search);
  }
  const input=await waitFor(findInput,'Could not find the conversation search field.');
  // Populate and submit using the browser's keyboard input path, not DOM events.
  checkChat();
  report('Submitting the saved Messenger search using browser keyboard input…');
  const submission=await resumeRequest('STM_SEARCH_ENTER',{phrase:query,url:resume.url});
  checkChat();
  function awaitingEnter() {
    return resumeSearchPanes().some(pane=>/press\s+["“”']?enter["“”']?\s+to search/i.test(pane.innerText || ''));
  }
  const exactResults=()=> {
    return incomingHint ? hintSearchResults(searchPhrase) : ownSearchResults(searchPhrase,senderName);
  };
  await wait(800);
  checkChat();

  if(awaitingEnter() || !submission?.ok) {
    report('Automatic search submission needs help'+(submission?.error ? ': '+submission.error : '.')+
      '\nClick the search field and press Enter. Waiting up to 60 seconds; no messages will be deleted until the saved result is verified.');
  } else {
    report('Waiting for the saved Messenger search result…');
  }
  const retry=message=>Object.assign(Error(message),{retrySearch:true});
  // A stale empty state may briefly survive replacement of the query.
  let emptySince=null;
  const end=Date.now()+(submission?.ok ? 15000 : 60000);
  while(true) {
    checkChat();
    const current=findInput();
    if(current && current.value!==query) throw Error('Conversation search changed.');
    if(current && !awaitingEnter()) {
      const panes=resumeSearchPanes();
      if(exactResults().length || panes.some(p=>/\b\d+\+? results?\b/i.test(p.innerText || ''))) break;
      if(panes.some(p=>/No results found/i.test(p.innerText || ''))) {
        emptySince ??= Date.now();
        if(Date.now()-emptySince>=950) throw retry('Messenger returned no results.');
      } else emptySince=null;
    } else emptySince=null;
    if(Date.now()>end) {
      if(!submission?.ok) throw Error('Messenger search submission failed.');
      throw retry('Messenger search timed out.');
    }
    await wait(125);
  }
  await wait(300);
  checkChat();
  if(neighbor) {
    return selectNearbyResumePosition(resume.target,query,exactResults,checkChat,report);
  }
  // When the full saved text is missing from Messenger's index, a distinctive
  // word can lead to nearby messages from either participant. The result is
  // only a navigation hint: the saved row or a verified time bracket is still
  // required before continuing.
  if(query!==resumeQueries(resume.target.phrase)[0] && query.length>=7) {
    return selectNearbyResumePosition(resume.target,query,()=>hintSearchResults(query,true),checkChat,report,true);
  }
  return selectResumePosition(resume.target,senderName,()=>{
    checkChat();
    const currentTitle=conversation()?.getAttribute('aria-label');
    if(resumeTitleChanged(currentTitle,resume.title))
      throw Error('The original conversation changed during selection.');
  },report);
}
