function eventInit(el) {
  const rect = el.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX,
    clientY,
    screenX: clientX,
    screenY: clientY,
  };
}

function hoverElement(el) {
  const init = eventInit(el);
  el.dispatchEvent(new PointerEvent('pointerover', init));
  el.dispatchEvent(new PointerEvent('pointerenter', init));
  el.dispatchEvent(new MouseEvent('mouseover', init));
  el.dispatchEvent(new MouseEvent('mouseenter', init));
  el.dispatchEvent(new PointerEvent('pointermove', init));
  el.dispatchEvent(new MouseEvent('mousemove', init));
}

function clickElement(el) {
  const init = eventInit(el);
  hoverElement(el);
  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new MouseEvent('mousedown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  el.click();
}

// Returns the deepest rendered element at the visual center of `el`, if it is
// inside `el`. Dispatching hover events on this element guarantees that every
// listener between it and the document root sees them (synthetic events only
// reach the target and its ANCESTORS, never its descendants).
function deepestElementAtCenter(el) {
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const hit = document.elementFromPoint(
    rect.left + rect.width / 2,
    rect.top + rect.height / 2,
  );
  return hit && el.contains(hit) && hit !== el ? hit : null;
}

function isProbablyVisible(el) {
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    style.pointerEvents !== 'none'
  );
}

const all = (root, selector) => [...root.querySelectorAll(selector)];
const visible = (root, selector) => all(root, selector).filter(isProbablyVisible);
const label = el => (el.getAttribute('aria-label') || el.innerText || '').trim().replace(/\s+/g,' ');
const buttons = 'button,[role="button"],[role="menuitem"]';
const conversation = () => document.querySelector('[aria-label^="Messages in conversation"],[aria-label^="Messages in chat"]') || document.querySelector('[role="main"]');
const messageSelector = '[aria-label*="Message sent "], [aria-label^="Message from "]';
const removedText = /^(?:Deleted message|Unsent message|Removed message)$|^(?:You )?(?:unsent|deleted|removed) (?:a|this) message[.]?$/i;
function mine(el) {
  const name = el.getAttribute('aria-label') || '';
  const [header,...body] = name.split(': ');
  return / by You$|^Message from You$/i.test(header) && !removedText.test(body.join(': '));
}

// A closed dialog alone is not evidence that the message disappeared.
// Keep a snapshot only until the current request settles.
function removalCheck(root, marker, name) {
  const before = all(root,messageSelector);
  const index = before.indexOf(marker);
  const neighbors = [before[index-1],before[index+1]].filter(Boolean)
    .map(el=>el.getAttribute('aria-label'));
  const copies = before.filter(el=>el.getAttribute('aria-label')===name).length;
  return () => {
    const after = all(root,messageSelector).map(el=>el.getAttribute('aria-label'));
    if (after.filter(value=>value===name).length>=copies) return false;
    const current = marker.getAttribute('aria-label') || '';
    if (root.contains(marker) && removedText.test(current.split(': ').slice(1).join(': '))) return true;
    return neighbors.some(value=>value!==name && after.includes(value));
  };
}
const markers = root => all(root,messageSelector).filter(mine);
const enabled = el => !el.matches(':disabled,[aria-disabled="true"]');
const unsend = /^(unsend|delete|remove)( message)?( for everyone)?$/i;
const radioSelector = '[role="radio"],input[type="radio"]';
const selected = el => el.checked || el.getAttribute('aria-checked')==='true';
function optionText(el) {
  const ids = (el.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean);
  const linked = ids.map(id=>document.getElementById(id)?.textContent || '').join(' ');
  const direct = (linked.trim() || el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || '').trim();
  if (direct) return direct;
  // Some builds render the caption beside an invisible native radio.
  for(let parent=el.parentElement;parent;parent=parent.parentElement) {
    if(all(parent,radioSelector).length!==1) break;
    if(parent.innerText?.trim()) return parent.innerText.trim();
  }
  return '';
}
function everyone(el) {
  const text = optionText(el).replace(/\s+/g,' ');
  return /^(unsend|delete|remove)( message)? for everyone\b/i.test(text) &&
    !/(unsend|delete|remove)( message)? for you\b/i.test(text);
}
// Only skip dialogs that explicitly offer local removal, never an unknown dialog.
const localRemoval = /\b(?:unsend|delete|remove)(?: message)? for you\b/i;
const localWarning = /\b(?:other (?:chat )?(?:members|people|participants)|(?:chat )?participants)\b[^.\n]*\b(?:still be able to see|still see|continue to see)\b/i;
function localOnlyDialog(dialog) {
  const options = all(dialog,radioSelector);
  if(options.length) return options.every(el=>localRemoval.test(optionText(el)) && !everyone(el));
  const controls = visible(dialog,buttons);
  if(controls.some(el=>/^(unsend|remove|delete)( message)? for everyone$/i.test(label(el)))) return false;
  const text = ((dialog.getAttribute('aria-label')||'')+' '+(dialog.innerText||'')).replace(/\s+/g,' ');
  return localRemoval.test(text) || localWarning.test(text);
}
function cancelRemovalButton(dialog) {
  const controls = visible(dialog,buttons).filter(enabled);
  return controls.find(el=>/^cancel$/i.test(label(el))) || controls.find(el=>/^close(?: dialog)?$/i.test(label(el)));
}
function confirmButton(dialog) {
  if(localOnlyDialog(dialog)) return null;
  const controls = visible(dialog,buttons).filter(el=>enabled(el) && !el.closest?.('[role="radio"],label'));
  const options = all(dialog,radioSelector);
  if(options.length) {
    const checked = options.filter(selected);
    if(!checked.length || !checked.every(everyone)) return null;
  } else {
    const text = ((dialog.getAttribute('aria-label')||'')+' '+(dialog.innerText||'')).replace(/\s+/g,' ');
    if(localRemoval.test(text) || localWarning.test(text)) return null;
    const explicit = controls.find(el=>/^(unsend|remove|delete)( message)? for everyone$/i.test(label(el)));
    if(explicit) return explicit;
    if(!/everyone|all (chat )?participants|other (chat )?(members|people).*see/i.test(text)) return null;
    if(/only (for )?you|for you only|just for you|(?:remove|delete|unsend) for you\b/i.test(text)) return null;
  }
  return controls.find(el=>unsend.test(label(el)));
}
function scrollParent(root) {
  for(let el=root.querySelector(messageSelector) || root;el && el!==document.body;el=el.parentElement)
    if(/auto|scroll/.test(getComputedStyle(el).overflowY) && el.clientHeight>0 && el.scrollHeight>el.clientHeight) return el;
  return null;
}
function escapeMenu() {
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true}));
}
const wait = ms => document.hidden && backgroundRun && ms<=1000
  ? chrome.runtime.sendMessage({action:'STM_WAIT',ms}).then(ok=>{
      if(!ok) throw Error('Background timer disconnected.');
    })
  : new Promise(resolve=>setTimeout(resolve,ms));
let running = false, stopped = false, statusText = '';
let mediaBlocked=false;
let backgroundRun=false, runTitle='', runNumber=0;
async function setMedia(block) {
  const response=await chrome.runtime.sendMessage({action:'STM_MEDIA',block});
  if(!response?.ok) throw Error('Could not change media blocking. Check extension permissions.');
  mediaBlocked=block;
}
let ownerToken=null;
async function waitForTab(note) {
  while(document.hidden && backgroundRun && !stopped) {
    report(note+' · Select this tab to continue.');
    await wait(500);
  }
  if(stopped) throw Error('Stopped by you.');
}
let reloadPending=false;
async function hardRefresh() {
  reloadPending=true;
  try {
    const result=await resumeRequest('STM_HARD_RELOAD');
    if(!result?.ok || stopped) throw Error(result?.error || 'Refresh cancelled.');
    // If navigation is cancelled the old document must not stay armed.
    if(window.addEventListener) await new Promise((resolve,reject)=>{
      const left=()=>{clearTimeout(timer); resolve();};
      const timer=setTimeout(()=>{
        window.removeEventListener('pagehide',left);
        reject(Error('Refresh did not complete. Use Find saved message to recover.'));
      },15000);
      window.addEventListener('pagehide',left,{once:true});
    });
  } catch(error) {
    reloadPending=false;
    await resumeRequest('STM_CANCEL_RELOAD').catch(()=>{});
    throw error;
  }
}
function requestStop() {
  if (!running || stopped) return;
  stopped = true;
  if(reloadPending) resumeRequest('STM_CANCEL_RELOAD').catch(()=>{});
  report(statusText+'\nStopping…');
}
function onEscape(event) {
  if (event.key==='Escape' && event.isTrusted) requestStop();
}
let sessionStart=null;
function elapsedTime(start) {
  const seconds=Math.max(0,Math.floor((Date.now()-start)/1000));
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,'0')).join(':');
}
function report(text) {
  if(sessionStart!==null)
    text=text.replace(/\nElapsed: \d+:\d+:\d+/g,'')+'\nElapsed: '+elapsedTime(sessionStart);
  statusText = text;
  let panel = document.getElementById('stm-progress');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'stm-progress';
    panel.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:2147483647;background:#173650;color:white;padding:14px;max-width:320px;max-height:calc(100vh - 64px);overflow:auto;border-radius:12px;font:14px/1.5 system-ui;box-shadow:0 4px 20px #0004';
    const message = document.createElement('div');
    message.style.whiteSpace = 'pre-line';
    const control = document.createElement('button');
    control.type = 'button';
    control.style.cssText = 'position:sticky;bottom:0;width:100%;margin-top:10px;padding:10px;border:0;border-radius:7px;color:white;font:600 15px system-ui;cursor:pointer';
    control.onclick = () => running ? requestStop() : panel.remove();
    panel.append(message,control);
    document.body.append(panel);
  }
  const content = (running && backgroundRun ? 'Background allowed\n' : '')+(mediaBlocked ? 'Skipping media downloads\n' : '')+text;
  if(panel.firstElementChild.textContent!==content) panel.firstElementChild.textContent=content;
  const control = panel.lastElementChild;
  const caption=running ? (stopped ? 'Stopping…' : 'Stop (Esc)') : 'Dismiss';
  if(control.textContent!==caption) control.textContent=caption;
  control.style.background = running ? '#bc253c' : '#355879';
}
// The count belongs to this tab and conversation. Never persist message text.
let inventory = null;
// Use the calendar date displayed by Messenger, without a UTC conversion.
// Incoming messages also mark how far back the scan has reached.
function oldestDate(rows, earliest=null) {
  const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  for (const row of rows) {
    const name = row.getAttribute('aria-label') || '';
    const match = name.match(/^(?:Enter,\s*)?Message sent\s+(?:([a-z]+)\.?\s+(\d{1,2})|(\d{1,2})\s+([a-z]+)\.?),?\s+(\d{4})\b/i);
    if(!match) {
      const recent = name.match(/^(?:Enter,\s*)?Message sent\s+(?:(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Today|Yesterday)[,\s]+)?(?:at\s+)?\d{1,2}:\d{2}(?:\s*[ap]m)?\s+by\s/i);
      if(!recent) continue;
      const dayName = (recent[1] || 'today').toLowerCase();
      const local = new Date();
      const weekday = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(dayName);
      const back = weekday>=0 ? (local.getDay()-weekday+7)%7 : dayName==='yesterday' ? 1 : 0;
      local.setDate(local.getDate()-back);
      const iso = [local.getFullYear(),local.getMonth()+1,local.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
      if(!earliest || iso<earliest) earliest=iso;
      continue;
    }
    const month = months.indexOf((match[1] || match[4]).slice(0,3).toLowerCase())+1;
    const day = Number(match[2] || match[3]);
    if(Number(match[5])<2004 || !month || !day || day>31) continue;
    const iso = match[5]+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
    if(!earliest || iso<earliest) earliest=iso;
  }
  return earliest;
}
function dateLine(date) {
  return '\nOldest date: '+(date || 'unavailable');
}
function countText(count,scope) {
  return count.toLocaleString('en-US')+' outgoing messages · '+scope;
}
function currentInventory(root) {
  if(inventory && (inventory.path!==location.pathname || inventory.root!==root ||
      inventory.title!==root.getAttribute('aria-label'))) inventory=null;
  return inventory;
}
// Older rows are prepended. Anchor on a sequence rather than deduplicating
// identical messages, which may have the same timestamp and text.
function olderPrefix(previous, next) {
  if(!previous.length) return next.length;
  const n = Math.min(5,previous.length);
  for(let i=0;i<=next.length-n;i++) {
    if(next[i]!==previous[0]) continue;
    let j=1;
    while(j<Math.min(previous.length,next.length-i) && next[i+j]===previous[j]) j++;
    if(j>=n) return i;
  }
  return -1;
}
// Stop walking once we reach the previously counted rows. Messenger can
// rebuild the list, so fall back to matching a short overlap by label.
function leadingRows(root,limit=5,anchor=null) {
  if(!document.createTreeWalker) {
    const rows=all(root,messageSelector);
    const end=anchor ? rows.indexOf(anchor) : -1;
    return rows.slice(0,end<0 ? limit : Math.min(limit,end));
  }
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT);
  const rows=[];
  for(let el=walker.nextNode();el && el!==anchor && rows.length<limit;el=walker.nextNode()) {
    if(el.matches(messageSelector)) rows.push(el);
  }
  return rows;
}

// Only track currently mounted outgoing messages. Drop detached rows and
// their labels promptly. No changes are made to Messenger's own DOM.
function watchSent(root) {
  if(typeof MutationObserver==='undefined') return null;
  const active=new Map(), copies=new Map();
  function update(el) {
    const prior=active.get(el);
    const next=root.contains(el) && el.matches(messageSelector) && mine(el)
      ? el.getAttribute('aria-label') : undefined;
    if(prior===next) return;
    if(prior!==undefined) {
      active.delete(el);
      const n=copies.get(prior)-1;
      if(n) copies.set(prior,n);
      else copies.delete(prior);
    }
    if(next!==undefined) {
      active.set(el,next);
      copies.set(next,(copies.get(next)||0)+1);
    }
  }
  function visit(node) {
    if(node.nodeType!==1) return;
    if(active.has(node)||node.matches(messageSelector)) update(node);
    if(node.childElementCount) for(const el of node.querySelectorAll(messageSelector)) update(el);
  }
  const apply = records=>{
    for(const entry of records) {
      if(entry.type==='attributes') update(entry.target);
      else {
        entry.removedNodes.forEach(visit);
        entry.addedNodes.forEach(visit);
      }
    }
  };
  const observer=new MutationObserver(apply);
  for(const el of root.querySelectorAll(messageSelector)) update(el);
  observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label']});
  return {
    active,copies,
    flush(){apply(observer.takeRecords());},
    close(){observer.disconnect();active.clear();copies.clear();}
  };
}
function indexedRemoval(root,marker,name,index) {
  if(!index) return removalCheck(root,marker,name);
  index.flush();
  const before=index.copies.get(name)||0;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT,{
    acceptNode:el=>el.matches(messageSelector)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP
  });
  walker.currentNode=marker;
  const prev=walker.previousNode();
  walker.currentNode=marker;
  const neighbors=[prev,walker.nextNode()].filter(Boolean).map(el=>[el,el.getAttribute('aria-label')]);
  return ()=>{
    index.flush();
    if((index.copies.get(name)||0)>=before) return false;
    if(root.contains(marker) && removedText.test((marker.getAttribute('aria-label')||'').split(': ').slice(1).join(': '))) return true;
    return neighbors.some(([el,label])=>label!==name && root.contains(el) && el.getAttribute('aria-label')===label);
  };
}
// Pace the start of attempts. Time spent in Messenger, loading history,
// verification and cooldowns already counts toward the minimum gap.
function adaptivePace(saved={},enabled=true) {
  const gaps=[0,1500,2000,2500,3000];
  let level=enabled && Number.isInteger(saved.level) && gaps[saved.level] ? saved.level : 0;
  let clean=level ? saved.clean||0 : 0;
  let lastStart=null;
  return {
    get gap(){return gaps[level];},
    get state(){return {level,clean};},
    remaining(now){return lastStart===null ? 0 : Math.max(0,lastStart+gaps[level]-now);},
    begin(now){lastStart=now;},
    retry(){
      if(!enabled) return;
      clean=0;
      level=Math.min(level+1,gaps.length-1);
    },
    success(retried){
      if(!level || retried) return;
      // A single miss used to slow the next five successful messages.
      // Keep the full backoff for sustained failures and recover in steps.
      const needed=level===1 ? 2 : level===2 ? 3 : 5;
      if(++clean>=needed) {level--;clean=0;}
    }
  };
}

async function run(preview,delay,scan=false,one=false,fast=false,countOnly=false,benchmark=false,startFromHere=false,recycle=null,resumeMarker=null,stopAtLimit=false,jumpDate=null,quickDate=false,deletedBoundary=false,requiredCheckpoint=null) {
  const path = location.pathname, root = conversation();
  const title = root?.getAttribute('aria-label');
  const check = () => {
    if (stopped) throw Error('Stopped by you.');
    if (!chrome.runtime.id || (document.hidden && !backgroundRun) || location.pathname !== path || !root?.isConnected || conversation() !== root || root.getAttribute("aria-label") !== title) throw Error(backgroundRun ? 'Stopped. The original conversation is no longer available.' : 'Stopped. Keep the same chat open and visible.');
  };
  async function poll(find,timeout=2000) {
    // Probe quickly during the first render, then back off for network waits.
    const deadline=Date.now()+timeout;
    for(let i=0;i<timeout;) {
      const interval = fast ? (i<300 ? 25 : 50) : 100;
      if(i && Date.now()>deadline+1000) break;
      check();
      const result = find();
      if(result) return result;
      await wait(interval);
      i+=interval;
    }
    return null;
  }
  let menuNote='';
  async function menuFor(marker) {
    const expected=marker.getAttribute('aria-label');
    const guard=()=>{
      check();
      if(!root.contains(marker) || !mine(marker) || marker.getAttribute('aria-label')!==expected)
        throw Error('Message moved. Check your saved position.');
    };
    guard();
    marker.scrollIntoView({block:'center',behavior:'instant'});
    if(!fast) await wait(180);
    guard();
    let row = marker;
    for(let i=0;i<12 && row.parentElement!==root;i++) {
      const parent = row.parentElement;
      if(!parent || leadingRows(parent,2).length>1) break;
      row = parent;
    }
    const selector=buttons+', [aria-haspopup="menu"]';
    const findControl=()=>{
      // Messenger appends the message to action labels. Words like "react"
      // or "reply" inside that text never determine which action this is.
      const controls=visible(row,selector).filter(el=>el!==marker && enabled(el) &&
        !el.closest?.('[aria-label="Go to replied message"],[role="heading"]'));
      const menus=controls.filter(el=>el.matches('[aria-haspopup="menu"]') &&
        /^(?:More|Options)\b/i.test(el.getAttribute('aria-label')||label(el)));
      if(menus.length) return menus.length===1 ? menus[0] : null;
      const named=controls.filter(el=>/^(?:More|More actions|More options|Options)(?: for (?:this )?message)?$/i.test(label(el)) &&
        (el.getAttribute('aria-label') || !el.matches('[role="button"]') || el.tagName==='BUTTON'));
      return named.length===1 ? named[0] : null;
    };
    if(visible(document,'[role="menu"],[role="dialog"]').length) throw Error('Close open menus or dialogs first.');
    let pass=0;
    const more=await poll(()=>{
      guard();
      if(row!==marker && (!row.contains(marker) || leadingRows(row,2).length!==1))
        throw Error('Message layout changed. Check the saved position.');
      for(const el of new Set([deepestElementAtCenter(row),marker,row,row.querySelector('[dir="auto"]')]))
        if(el) hoverElement(el);
      // A reply may start with a quote. Try the actual bubble if needed.
      if(++pass===4 || pass===12) {
        const parts=visible(row,'[dir="auto"],[dir="ltr"],[dir="rtl"]');
        const bubble=parts.at(-1);
        if(bubble && row.contains(bubble)) {
          bubble.scrollIntoView({block:'center',behavior:'instant'});
          hoverElement(bubble);
          const inner=deepestElementAtCenter(bubble);
          if(inner) hoverElement(inner);
        }
      }
      return findControl();
    });
    if(!more) {
      if(document.hidden && backgroundRun) {
        await waitForTab('Messenger paused the message menu');
        guard();
        return menuFor(marker);
      }
      menuNote='Could not identify a unique More button for this message.';
      return null;
    }
    guard();
    if(row!==marker && (!row.contains(more) || !row.contains(marker) || leadingRows(row,2).length!==1))
      throw Error('Message controls changed before opening the menu.');
    clickElement(more);
    const menu=await poll(()=>visible(document,'[role="menu"]')[0]);
    if(!menu) menuNote='More button found, but Messenger did not open its menu.';
    else menuNote='';
    return menu;
  }
  check();
  if (preview) {
    const list = markers(root);
    if (!list.length) return 'No sent messages detected here. Scroll to one of yours and try again.';
    const menu = await menuFor(list.at(-1));
    if (!menu) return menuNote+' No changes.';
    const actions = visible(menu,buttons).map(label).filter(s=>unsend.test(s));
    escapeMenu();
    return list.length+' sent messages loaded. Menu: '+(actions.join(', ')||'no removal option')+'. No changes.';
  }

  async function pause(ms) {
    const end=Date.now()+ms;
    for(let left=ms;left>0;left-=200) {
      await wait(Math.min(200,left));
      check();
      if(Date.now()>=end) break;
    }
  }

  // Messenger can prepend rows while preserving the previous scroll position,
  // or recycle rows so the total number stays constant. Track the oldest edge.
  function oldest() {
    return leadingRows(root,3).map(el=>el.getAttribute('aria-label')).join('\n');
  }
  // Wake on changes rather than sleeping through a ready page. A timeout
  // still checks Stop, navigation, and Messenger's occasional silent stalls.
  let lastLoadMs = null;
  const loadTime = () => lastLoadMs===null ? '' : '\nLast history load: '+(lastLoadMs/1000).toFixed(2)+'s';
  async function loadOlder() {
    const before = oldest();
    const startedAt = Date.now();
    let wake=null;
    const observer = fast && typeof MutationObserver!=='undefined' && typeof clearTimeout==='function'
      ? new MutationObserver(()=>wake?.()) : null;
    observer?.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label']});
    async function nextChange() {
      if(!observer) return pause(fast ? 50 : 200);
      await new Promise(resolve=>{
        const timer=setTimeout(done,200);
        function done() {
          clearTimeout(timer);
          wake=null;
          resolve();
        }
        wake=done;
      });
      check();
    }
    try {
      for(let attempt=0;attempt<3;attempt++) {
        check();
        const area=scrollParent(root);
        if(!area) return false;
        const reversed=getComputedStyle(area).flexDirection==='column-reverse';
        const edge=()=>reversed ? area.clientHeight-area.scrollHeight : 0;
        if(attempt || Math.abs(area.scrollTop-edge())<4) {
          area.scrollTop=edge()+Math.min(450,area.clientHeight*0.8);
          await pause(fast ? 100 : 300);
        }
        area.scrollTop=edge();
        const timeout=4000+attempt*3000;
        const deadline=Date.now()+timeout;
        // Bound retries even when the page produces constant mutations.
        for(let ticks=0;ticks<timeout/10 && Date.now()<=deadline;ticks++) {
          const candidate=oldest();
          if(candidate && candidate!==before) {
            // Additional rows may arrive in chunks. Require a stable leading
            // sequence before counting, or scrolling to trigger another load.
            await pause(fast ? 100 : 500);
            if(oldest()===candidate) {
              lastLoadMs=Date.now()-startedAt;
              return true;
            }
          } else {
            await nextChange();
          }
        }
      }
      if(backgroundRun && document.hidden) {
        observer?.disconnect();
        await waitForTab('Messenger paused history loading');
        check();
        return oldest()!==before || await loadOlder();
      }
      return false;
    } finally {
      observer?.disconnect();
    }
  }

  // The conversation shell can mount long before encrypted history arrives.
  if(!root.querySelector(messageSelector)) {
    report('Waiting for Messenger to load messages…');
    const first = await poll(()=>root.querySelector(messageSelector),20000);
    if(!first) return 'No message rows available. Wait for Messenger to finish loading and retry.';
  }
  // Read-only date navigation ends here, before any deletion setup.
  if(jumpDate!==null) {
    if(!scan || !/^\d{4}-\d{2}-\d{2}$/.test(jumpDate)) throw Error('Choose a date.');
    if(quickDate) return fastDateJump(jumpDate,check);
    let pages=0, direction=null;
    const status=day=>'Finding '+jumpDate+' · '+pages+' batches · No deletions\nReached '+day;
    while(true) {
      check();
      // Once moving into older history, inspect only the leading rows
      // until the desired day is in reach.
      if(direction===true) {
        const firstDate=oldestDate(leadingRows(root,4));
        if(firstDate && firstDate>jumpDate) {
          report(status(firstDate));
          if(!await loadOlder()) return status(firstDate)+'\nNo further history loaded. Date not reached.';
          pages++;
          continue;
        }
      }
      const rows=all(root,messageSelector);
      const dated=rows.map(row=>({row,day:oldestDate([row])})).filter(item=>item.day);
      if(!dated.length) return 'Messenger supplied no readable dates. No deletions.';
      const first=dated[0],last=dated.at(-1);
      const target=dated.findLast(item=>item.day<=jumpDate);
      if(target && last.day>=jumpDate) {
        const {row,day}=target;
        let bubble=row;
        for(let i=0;i<5 && bubble.parentElement && bubble.parentElement!==root;i++) {
          const parent=bubble.parentElement;
          if(leadingRows(parent,2).length!==1) break;
          bubble=parent;
        }
        check();
        bubble.scrollIntoView({block:'center',behavior:'instant'});
        bubble.animate?.([{outline:'3px solid #ffb200'},{outline:'3px solid transparent'}],{duration:5000});
        return (day===jumpDate?'Found '+day:'No messages on '+jumpDate+' in this section. Showing '+day)+
          ' · No deletions.\nStart from here includes all loaded messages, including nearby newer ones.';
      }
      const older=first.day>jumpDate;
      if(direction!==null && older!==direction) return 'Messenger skipped past the selected date. No deletions.';
      direction=older;
      const edge=older?first:last;
      report(status(edge.day));
      let changed=false;
      if(older) changed=await loadOlder();
      else {
        const area=scrollParent(root);
        if(area) {
          const before=edge.row.getAttribute('aria-label');
          for(let attempt=0;attempt<2 && !changed;attempt++) {
            const bottom=getComputedStyle(area).flexDirection==='column-reverse'?0:area.scrollHeight-area.clientHeight;
            area.scrollTop=bottom-Math.min(350,area.clientHeight/2);
            await pause(120);
            area.scrollTop=bottom;
            changed=await poll(()=>all(root,messageSelector).at(-1)?.getAttribute('aria-label')!==before,4000);
          }
          if(changed) await pause(150);
        }
      }
      check();
      if(!changed) return status(edge.day)+'\nNo further history loaded. Date not reached.';
      pages++;
    }
  }
  // Benchmark the same scroll-to-stable-row path used by Count and Remove.
  // Starting at the current oldest edge lets a second run measure deeper history.
  if(benchmark) {
    const times=[];
    const mean = values=>values.reduce((sum,n)=>sum+n,0)/values.length;
    const seconds = ms=>(ms/1000).toFixed(2)+'s';
    const start=performance.now();
    function result(note) {
      const n=times.length;
      const lines=[(fast?'Fast':'Normal')+' · '+n+'/100 batches · '+seconds(performance.now()-start)+' elapsed'];
      if(n) {
        lines.push('Average '+seconds(mean(times))+' · Slowest '+seconds(Math.max(...times)));
        if(n>=10) {
          const first=mean(times.slice(0,10));
          lines.push('First 10 avg '+seconds(first));
          if(n>=20) {
            const last=mean(times.slice(-10));
            const delta=Math.round(100*(last/first-1));
            lines.push('Last 10 avg '+seconds(last)+' ('+(delta>0?'+':'')+delta+'% time)');
          }
        }
        lines.push('Latest '+seconds(times[n-1]));
      }
      lines.push(note);
      return lines.join('\n');
    }
    try {
      while(times.length<100) {
        report(result('Loading older messages · No deletions'));
        check();
        const tick=performance.now();
        const loaded=await loadOlder();
        check();
        if(!loaded) return result('No more history loaded. Test ended early.');
        times.push(performance.now()-tick);
      }
      return result('Benchmark complete · No deletions');
    } catch(error) {
      return result(error.message);
    }
  }
  const scroller = startFromHere ? null : scrollParent(root);
  if (scroller) {
    scroller.scrollTop = getComputedStyle(scroller).flexDirection==='column-reverse' ? 0 : scroller.scrollHeight;
    await pause(1200);
  }
  const initial = scan ? markers(root).length : 0;
  let loads = 0;
  if(countOnly) {
    inventory=null;
    const names = rows => rows.map(el=>el.getAttribute('aria-label'));
    let total, previous, earliest, anchor;
    {
      const first=all(root,messageSelector);
      total=first.filter(mine).length;
      previous=names(first.slice(0,5));
      earliest=oldestDate(first);
      anchor=first[0];
    }
    const partial = () => countText(total,'scanned so far')+dateLine(earliest)+'\n'+loads+' older batches · No deletions'+loadTime();
    try {
      while(true) {
        report(partial());
        const changed = await loadOlder();
        check();
        let added;
        if(anchor && root.contains(anchor) && anchor.getAttribute('aria-label')===previous[0]) {
          added=leadingRows(root,Infinity,anchor);
        } else {
          const rows=all(root,messageSelector);
          const prefix=olderPrefix(previous,names(rows));
          if(prefix<0) return partial()+'\nHistory changed. Count incomplete.';
          added=rows.slice(0,prefix);
        }
        if(!added.length) {
          if(changed) return partial()+'\nHistory changed. Count incomplete.';
          break;
        }
        total += added.filter(mine).length;
        earliest = oldestDate(added,earliest);
        previous = names(added.slice(0,5)).concat(previous).slice(0,5);
        anchor = added[0];
        loads++;
      }
      inventory={path,root,title,total,earliest};
      return countText(total,'scanned history')+dateLine(earliest)+'\nNo further history loaded. No deletions.'+loadTime();
    } catch(error) {
      return partial()+'\n'+error.message;
    }
  }
  if (scan) {
    let peak = initial;
    while(loads<3) {
      report('Testing scroll · '+loads+' older batches loaded. No deletions.');
      if(!await loadOlder()) break;
      loads++;
      peak = Math.max(peak,markers(root).length);
    }
    return 'Scroll test: '+initial+' sent messages initially, '+peak+' at peak. '+loads+' older batches loaded. No deletions.'+loadTime();
  }
  const index = watchSent(root);
  const seen = new WeakMap();
  // Keep the original run's newest loaded minute across automatic reloads.
  // The checkpoint is a search target, not proof that every newer row was
  // processed: Messenger can mount additional rows after a search jump.
  const initialTimes=markers(root).map(el=>messageMinute(el.getAttribute('aria-label'))).filter(t=>t!==null);
  const scopeCeiling=Number.isFinite(recycle?.scopeCeiling) ? recycle.scopeCeiling :
    (!resumeMarker && initialTimes.length ? Math.max(...initialTimes) : null);
  let deleted=recycle?.deleted||0, submitted=recycle?.submitted||0, skipped=recycle?.skipped||0;
  let segmentDeleted=0, refreshAt=refreshInterval, refreshNote="";
  if(resumeMarker) {
    if(!root.contains(resumeMarker) || (!deletedBoundary && !mine(resumeMarker))) throw Error('Saved message is no longer available.');
    for(const marker of markers(root)) {
      if(scopeCeiling===null && resumeShouldMarkSeen(resumeMarker,marker,deletedBoundary))
        seen.set(marker,marker.getAttribute('aria-label'));
    }
  }
  let oldestReached = oldestDate(leadingRows(root,3));
  const started = recycle?.started || sessionStart || Date.now();
  const clock = () => globalThis.performance?.now() ?? Date.now();
  const profileStart = clock();
  const timings = new Map(Object.entries(recycle?.timings || {}));
  const measured=key=>timings.get(key)||0;
  const submitPhase='Submit and wait for Messenger update';
  let lifetime=null;
  const responseTimes=[];
  const recent=[Date.now()];
  const pacing=adaptivePace({},!one);
  let retryMs=recycle?.retryMs||0;
  let retryCount=recycle?.retryCount||0;
  const reloadMs=(recycle?.reloadMs||0)+(recycle?.reloadAt ? Math.max(0,Date.now()-recycle.reloadAt) : 0);
  function firstWait() {
    // Only shorten the first attempt after observing a series of quick
    // responses. Stay conservative if even one recent response was slow.
    if(one || document.hidden || responseTimes.length<8) return 3600;
    return Math.min(3600,Math.max(1600,Math.max(...responseTimes)*2+400));
  }
  let activePhase = 'Other work';
  let phaseStarted = profileStart;
  function phase(next) {
    const now = clock();
    timings.set(activePhase, (timings.get(activePhase) || 0) + now - phaseStarted);
    activePhase = next;
    phaseStarted = now;
  }
  function benchmarkResult(result) {
    phase('Other work');
    const allPhases=[...timings];
    if(reloadMs) allPhases.push(['Reload and search',reloadMs]);
    const elapsed=allPhases.reduce((total,[,ms])=>total+ms,0);
    const lines = allPhases.sort((a,b)=>b[1]-a[1]).map(([name,ms]) =>
      name + ' · ' + (ms/1000).toFixed(2) + 's · ' + Math.round(100*ms/(elapsed || 1)) + '%');
    const mode = fast ? 'Fast' : 'Normal';
    return result + '\n\nDeletion timing · ' + mode + ' · ' + (elapsed/1000).toFixed(2) + 's\n' + lines.join('\n');
  }
  // Keep the result visible after the run, including a manual stop or error.
  const finish = result => one ? result : benchmarkResult(result);
  const summary = () => {
    const elapsed = Date.now()-started;
    const live = deleted>=5 && elapsed>=1000;
    const rate = live ? deleted*3600000/elapsed : null;
    const progress = recycle ? '\nSince refresh: '+segmentDeleted+'/'+refreshAt+' · Resumes: '+(recycle.resumes || 0)+refreshNote : '';
    const overall=lifetime ? '\n'+lifetime.globalLine : '';
    const freshRate=segmentDeleted>=5 && Date.now()>recent[0] && clock()>profileStart
      ? '\nSince reload · '+Math.round(segmentDeleted*3600000/(clock()-profileStart)).toLocaleString('en-US')+'/h' : '';
    const pace=recent.length>=6 && recent.at(-1)>recent[0] ?
      '\nLast '+(recent.length-1)+' verified · '+Math.round((recent.length-1)*3600000/(recent.at(-1)-recent[0])).toLocaleString('en-US')+'/h' : '';
    const pacingInfo=one?'':'\nAdaptive pacing · '+(pacing.gap ? (pacing.gap/1000).toFixed(1)+'s minimum gap' : 'full speed');
    const delays='\n'+retryCount+' retries · '+Math.round(retryMs/1000)+'s retry waits · '+Math.round(reloadMs/1000)+'s reload/search';
    const secondsFor=key=>Math.round(measured(key)/1000)+'s';
    const timingLine=one?'':'\nSubmit waits '+secondsFor(submitPhase)+' · Pacing '+secondsFor('Adaptive pacing')+' · Cooldown '+secondsFor('Batch cooldown');
    const stats = 'Deleted this session: '+deleted+progress+(missing.length?'\n'+missing.length+' missing · saved for retry in Resume and history':'')+freshRate+(segmentDeleted>25?pace:'')+delays+timingLine+pacingInfo+overall+'\n'+(submitted-deleted)+' unverified · '+skipped+' skipped · '+loads+' older batches'+loadTime()+'\nOldest date reached: '+(oldestReached || 'unavailable');
    if(path!==location.pathname || !root.isConnected || conversation()!==root) return stats;
    index?.flush();
    const loaded = index ? index.active.size : markers(root).length;
    const saved = currentInventory(root);
    if(saved && loaded>saved.total) inventory=null;
    return stats+'\n'+countText(inventory ? inventory.total : loaded,inventory?'scanned history':'loaded only')+
      (inventory ? dateLine(inventory.earliest) : '')+(live?'\n'+Math.round(rate).toLocaleString('en-US')+'/hour this run':'');
  };
  function hasPending() {
    if(!index) return markers(root).some(pending);
    index.flush();
    for(const el of index.active.keys()) if(pending(el)) return true;
    return false;
  }
  // A search jump can mount rows newer than the checkpoint after the
  // initial snapshot. Recheck their timestamp even if the DOM node is new.
  const ceiling=resumeMarker && (scopeCeiling ?? messageMinute(resumeMarker.getAttribute('aria-label')));
  const pending = el => {
    const label=el.getAttribute('aria-label');
    if(seen.get(el)===label) return false;
    if(!ceiling) return true;
    const time=messageMinute(label);
    return time!==null && time<=ceiling;
  };
  const pendingBatch = () => {
    index?.flush();
    return index ? [...index.active.keys()].filter(pending)
      .sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1)
      : markers(root).filter(pending).reverse();
  };
  // Messenger can replace row nodes during a redraw without changing the
  // messages. Rebuild only after every pending label in the old snapshot is
  // still represented in the live list, including duplicate labels.
  async function reconcilePending(labels) {
    for(let attempt=0;attempt<9;attempt++) {
      check();
      const live=new Map();
      for(const row of pendingBatch()) {
        const label=row.getAttribute('aria-label');
        live.set(label,(live.get(label)||0)+1);
      }
      let complete=true;
      for(const label of labels) {
        const n=live.get(label)||0;
        if(!n) {complete=false;break;}
        live.set(label,n-1);
      }
      if(complete) return true;
      if(attempt<8) await pause(150);
    }
    return false;
  }
  async function recoverUnloadedPending(labels) {
    // A search jump can unload a pending row entirely. Search for the newest
    // missing identifiable row, then require the entire old snapshot to be
    // present again before resuming; a nearby boundary alone is not enough.
    if(!recycle?.senderName || !labels.length) return false;
    const live=new Map();
    for(const row of pendingBatch()) {
      const label=row.getAttribute('aria-label');
      live.set(label,(live.get(label)||0)+1);
    }
    const missing=[];
    for(const label of labels) {
      const n=live.get(label)||0;
      if(n) live.set(label,n-1);
      else missing.push(label);
    }
    const candidates=missing.map(fullLabel=>{
      const target=resumeTarget({getAttribute:()=>fullLabel});
      if(!target) return null;
      target.day=oldestDate([{getAttribute:()=>fullLabel}]);
      return target.day ? target : null;
    }).filter(Boolean).slice(0,3);
    for(const target of candidates) {
      check();
      report(summary()+'\nA pending message was unloaded; searching for it before continuing…');
      try {
        await findResumeMessage({url:location.href,title,target,senderName:recycle.senderName});
      } catch(error) {
        check();
        continue;
      }
      check();
      if(conversation()!==root || !root.isConnected) return false;
      if(verifyResumeMarker(root,target) && await reconcilePending(labels)) return true;
    }
    return false;
  }
  const chatId = path.match(/\/t\/([^/]+)\/?$/)?.[1];
  const storage = chatId && !one ? chrome.storage?.local : null;
  const checkpointKey = 'resume:' + chatId;
  let currentMarker = null;
  const retryKey='stmMissing:'+chatId;
  const canonicalLabel=value=>normalizeResumeText(value).replace(/^Enter,\s*/i,'');
  let missing=[];
  let requiredPending=!!requiredCheckpoint;
  // Never treat a navigation hit as a removal. Save the original label
  // separately before either surrounding row can be unsent.
  async function deferAnchoredCheckpoint(labels) {
    if(!storage || !requiredPending || !anchoredCheckpointFallback(root,requiredCheckpoint) ||
       messageMinute(requiredCheckpoint.fullLabel)===null || verifyResumeMarker(root,requiredCheckpoint)) return false;
    if(await remountRequiredCheckpoint(labels)) return true;
    await pause(300);
    if(!await reconcilePending(labels)) throw Error('Pending messages changed during checkpoint recovery.');
    if(verifyResumeMarker(root,requiredCheckpoint)) return true;
    if(!anchoredCheckpointFallback(root,requiredCheckpoint)) return false;
    const key=canonicalLabel(requiredCheckpoint.fullLabel);
    if(!missing.some(item=>canonicalLabel(item.fullLabel)===key)) {
      const time=key.split(': ')[0].replace(/^Message sent /i,'').replace(/ by You$/i,'');
      const updated=[...missing,{...requiredCheckpoint,time}];
      await storage.set({[retryKey]:updated});
      missing=updated;
    }
    check();
    if(!anchoredCheckpointFallback(root,requiredCheckpoint) || !await reconcilePending(labels))
      throw Error('The saved position changed while recording the missing message.');
    requiredPending=false;
    report(summary()+'\nSaved the missing message for retry. Continuing from verified neighbors.');
    return true;
  }
  let protectedPoint;
  async function remountRequiredCheckpoint(labels) {
    const area=scrollParent(root);
    if(!area || !area.clientHeight) return false;
    const initial=area.scrollTop;
    const reversed=getComputedStyle(area).flexDirection==='column-reverse';
    const extent=Math.max(0,area.scrollHeight-area.clientHeight);
    const lower=reversed?-extent:0, upper=reversed?0:extent;
    const step=Math.max(40,Math.floor(area.clientHeight*0.6));
    report(summary()+'\nReloading nearby chat rows to find the saved message…');
    for(const delta of [-step,step,-2*step,2*step]) {
      check();
      const position=Math.max(lower,Math.min(upper,initial+delta));
      if(Math.abs(area.scrollTop-position)<1) continue;
      area.scrollTop=position;
      await pause(250);
      if(verifyResumeMarker(root,requiredCheckpoint) && await reconcilePending(labels)) return true;
    }
    area.scrollTop=initial;
    return false;
  }
  function ownCheckpoint(marker) {
    if(!marker || !root.contains(marker) || !mine(marker)) return null;
    const [header,...body] = marker.getAttribute('aria-label').split(': ');
    const phrase=checkpointPhrase(body.join(': '));
    if(!phrase) return null;
    const time = header.replace(/^(?:Enter,\s*)?Message sent\s+/i,'').replace(/ by You$/i,'');
    return {...phrase,time,nearby:false,fullLabel:marker.getAttribute('aria-label')};
  }
  async function saveCheckpoint(marker,state,neighbors,force=false) {
    // Keep the unresolved checkpoint, even if newer messages are removed
    // or the run stops while Messenger still has not remounted it.
    if(!storage || requiredPending) return;
    const point=ownCheckpoint(marker);
    if(!point) return;
    try {
      // Manual stops and errors need nearby hints too: the saved message may
      // be unsent or disappear from Messenger search before the next run.
      if(!neighbors?.length) {
        const rows=all(root,messageSelector), at=rows.indexOf(marker);
        const outgoing=[];
        for(let distance=1;at>=0 && distance<=12 && outgoing.length<2;distance++) {
          for(const i of [at-distance,at+distance]) {
            const candidate=rows[i] && resumeTarget(rows[i]);
            if(candidate && candidate.phrase!==point.phrase && !outgoing.includes(candidate.phrase))
              outgoing.push(candidate.phrase);
            if(outgoing.length===2) break;
          }
        }
        neighbors=[...incomingResumeHints(root,marker),...outgoing];
      }
      const anchors=captureResumeAnchors(root,marker);
      const next={...point,state,...(neighbors?.length ? {neighbors} : {}),...(anchors ? {anchors} : {})};
      if(protectedPoint===undefined) protectedPoint=(await storage.get(checkpointKey))[checkpointKey] || null;
      if(!force && !checkpointAdvances(protectedPoint,next)) return;
      await storage.set({[checkpointKey]:next});
      protectedPoint=next;
    } catch {
      throw Error('Could not save your resume phrase. Check Brave extension storage.');
    }
  }
  function nextText(batch,from=0) {
    let fallback=null;
    for(let i=from;i<batch.length;i++) {
      if(fallback && i-from>=5) break;
      if(!pending(batch[i])) continue;
      const point=ownCheckpoint(batch[i]);
      if(!point) continue;
      if(point.words>=3) return batch[i];
      fallback ??= batch[i];
    }
    return fallback;
  }
  try {
    if(storage) {
      missing=(await storage.get(retryKey))?.[retryKey] || [];
      if(startFromHere && !resumeMarker && !requiredPending) {
        const saved=(await storage.get(checkpointKey))?.[checkpointKey];
        if(saved?.state==='Next message at automatic refresh' && saved.fullLabel &&
           anchoredCheckpointFallback(root,saved) && !verifyResumeMarker(root,saved)) {
          requiredCheckpoint=saved;
          requiredPending=true;
        }
      }
    }
    while(true) {
      check();
      const batch = pendingBatch();
      // Messenger may recycle a mounted node for a different message while
      // this snapshot is being processed. Keep the original label too.
      const batchLabels = batch.map(marker=>marker.getAttribute('aria-label'));
      if(requiredPending && await deferAnchoredCheckpoint(batchLabels)) continue;
      if(one && !batch.length) return 'No sent message detected.';
      let retries=0;
      for(let position=0;position<(one ? Math.min(1,batch.length) : batch.length);position++) {
        const marker=batch[position];
        check();
        if(!root.contains(marker) || marker.getAttribute('aria-label')!==batchLabels[position]) {
          if(await reconcilePending(batchLabels.slice(position)) || await recoverUnloadedPending(batchLabels.slice(position))) {
            report(summary()+'\nMessenger redrew messages; rebuilding the pending list…');
            break;
          }
          throw Error('A pending message moved or changed while processing. Reload the saved position and review newer messages before continuing.');
        }
        if(!root.contains(marker) || !mine(marker) || !pending(marker)) {
          if(retries) throw Error('Message moved during retry. Check the saved position.');
          continue;
        }
        if(requiredPending) {
          const currentTime=messageMinute(marker.getAttribute('aria-label'));
          const savedTime=messageMinute(requiredCheckpoint.fullLabel);
          // Do not advance past an omitted checkpoint merely because its
          // surrounding messages were enough to find the right position.
          if(currentTime===null || savedTime===null || currentTime<=savedTime) {
            if(!verifyResumeMarker(root,requiredCheckpoint)) {
              if(await remountRequiredCheckpoint(batchLabels.slice(position))) break;
              throw Error('The saved message is still missing from the loaded chat. Review this position before continuing so it is not skipped.');
            }
          }
        }
        // Process a weak checkpoint normally and try the next outgoing
        // message. Never jump past an unprocessed row to get a better phrase.
        const target=recycle && !requiredPending && segmentDeleted>=refreshAt && resumeTarget(marker);
        if(target && (segmentDeleted>=refreshAt+8 || /[\p{L}\p{M}]{5,}/u.test(checkpointPhrase(target.phrase)?.phrase||''))) {
          target.day=oldestDate([marker]);
          target.anchors=captureResumeAnchors(root,marker);
          // Encrypted search can omit the selected row while rendering its
          // neighbors. Use a nearby result to load the original outgoing row.
          const nearby=batch.slice(position+1,position+10).filter(pending)
            .map(resumeTarget).filter(t=>t && t.phrase!==target.phrase);
          nearby.sort((a,b)=>Math.min(65,b.phrase.length)-Math.min(65,a.phrase.length));
          target.neighbors=[...incomingResumeHints(root,marker),
            ...nearby.filter(t=>t.phrase.length>=12).slice(0,2).map(t=>t.phrase)];
          // Persist the point for this refresh even if an earlier run left an
          // older checkpoint. The popup must identify the target being searched.
          await saveCheckpoint(marker,'Next message at automatic refresh',target.neighbors,true);

          check();
          phase('Other work');
          const resume={...recycle,scopeCeiling,timings:Object.fromEntries(timings),url:location.href,title,target,started,deleted,submitted,skipped,
            retryMs,retryCount,reloadMs,reloadAt:Date.now(),resumes:(recycle.resumes||0)+1,conversationReloadRetries:0};
          let response;
          for(let attempt=0;attempt<3;attempt++) {
            if(attempt) await pause(500*attempt);
            check();
            if(location.href!==resume.url || !root.contains(marker) ||
               resumeTarget(marker)?.fullLabel!==target.fullLabel)
              throw Error('The chat or checkpoint changed before refresh.');
            try { response=await resumeRequest('STM_SAVE_RELOAD',{resume}); }
            catch(error) { response={ok:false,error:error.message}; }
            if(response?.ok || response?.changed) break;
          }
          if(response?.changed) throw Error(response.error);
          if(response?.ok) {
            if(stopped || location.href!==resume.url || conversation()!==root ||
               root.getAttribute('aria-label')!==title || !root.contains(marker) ||
               resumeTarget(marker)?.fullLabel!==target.fullLabel || (document.hidden && !backgroundRun)) {
              await resumeRequest('STM_CANCEL_RELOAD');
              check();
              throw Error('The checkpoint changed before refresh.');
            }
            report(summary()+'\nHard reloading this tab at the saved message…');
            await hardRefresh();
            return null;
          }
          // No confirmed save. Never reload without a checkpoint or leave
          // an uncertain continuation armed for a later manual reload.
          const cancelled=await resumeRequest('STM_CANCEL_RELOAD');
          check();
          if(!cancelled?.ok || location.href!==resume.url)
            throw Error('Could not clear the pending refresh. Check the saved position.');
          refreshAt=segmentDeleted+refreshInterval;
          refreshNote='\nContinuing without refresh. Save failed: '+(response?.error || 'No response');
        }
        const name = marker.getAttribute('aria-label');
        const deletedDay=oldestDate([{getAttribute:()=>name}]);
        currentMarker = marker;
        const gapLeft=pacing.remaining(clock());
        if(gapLeft>0) {
          phase('Adaptive pacing');
          report(summary());
          await pause(gapLeft);
          phase('Other work');
          if(!root.contains(marker) || marker.getAttribute('aria-label')!==name)
            throw Error('Message changed while pacing. Check the saved position.');
        }
        check();
        pacing.begin(clock());
        // Save ahead of the irreversible click so closing the tab mid-run
        // leaves a searchable outgoing message even after this one disappears.
        if(storage) {
          const upcoming=nextText(batch,position+1);
          await saveCheckpoint(upcoming || marker,upcoming ? 'Next searchable message' : 'Last attempted — may be unsent');
        }
        check();
        if (!root.contains(marker) || marker.getAttribute('aria-label')!==name)
          throw Error('Message changed before opening the menu.');
        async function retry(reason,from=clock(),alreadyWaited=false) {
          if(++retries>2) throw Error(reason+' Stopped after two retries at this message.');
          report(summary()+'\n'+reason+' Retrying '+retries+'/2…');
          if(!alreadyWaited) {
            phase('Retry backoff');
            await pause(450*retries);
            phase('Other work');
          }
          retryMs+=clock()-from;
          retryCount++;
          if(!root.contains(marker) || marker.getAttribute('aria-label')!==name)
            throw Error('Message changed while waiting to retry. Check the saved position.');
          position--;
        }
        if(position===0 || gapLeft>0 || retries) report(summary());
        phase('Scroll and open message menu');
        const menu = await menuFor(marker);
        phase('Other work');
        const action = menu && await poll(()=>visible(menu,buttons).find(el=>enabled(el) && unsend.test(label(el))),750);
        if (!action) {
          if(menu) escapeMenu();
          await retry(menuNote || 'Unsend action unavailable in this menu.');
          continue;
        }
        check();
        if(!root.contains(marker) || marker.getAttribute('aria-label')!==name) throw Error('Message changed.');
        phase('Open and verify confirmation dialog');
        clickElement(action);
        // Messenger may replace its opening dialog or its radio controls.
        // Re-read the live dialog on each check, even in fast mode.
        const dialogs = () => visible(document,'[role="dialog"],[role="alertdialog"]');
        let previous, stable=0, stableSince=0, selectedOnce=false, localDialog=null, localSince=0;
        const ready = await poll(()=>{
          const open = dialogs();
          const current = open.length===1 ? open[0] : null;
          if (!current?.isConnected) {
            previous=null;
            stable=0;
            localDialog=null;
            return null;
          }
          if(localOnlyDialog(current)) {
            previous=null;
            stable=0;
            if(localDialog!==current) {localDialog=current;localSince=Date.now();}
            // Wait briefly for any replacement dialog or additional radio options.
            if(Date.now()-localSince>=350) return {dialog:current,localOnly:true};
            return null;
          }
          localDialog=null;
          const options = all(current,radioSelector);
          const target = options.find(everyone);
          if(target && !selected(target) && !selectedOnce && target.getAttribute('aria-disabled')!=='true') {
            selectedOnce=true;
            target.click();
            return null;
          }
          const control = confirmButton(current);
          if(control!==previous) stableSince=Date.now();
          stable = control && control===previous ? stable+1 : 0;
          previous = control;
          return control && (stable >= (fast ? 4 : 2) || (stable>0 && Date.now()-stableSince>=200)) ? {dialog:current,button:control} : null;
        },6000);
        if(!ready) {
          const open = dialogs();
          if(open.length!==1) throw Error('Expected one confirmation dialog. Found '+open.length+'.');
          const opts = all(open[0],radioSelector);
          const states = opts.map(el=>(selected(el)?'selected ':'')+(everyone(el)?'everyone':optionText(el)?'other':'unlabelled'));
          const remove = visible(open[0],buttons).some(el=>enabled(el)&&unsend.test(label(el)));
          throw Error('Cannot verify unsend. Options: '+states.join(', ')+'. Remove button: '+(remove?'available':'missing')+'.');
        }
        if(ready.localOnly) {
          check();
          const dialog=ready.dialog;
          if(dialogs().length!==1 || dialogs()[0]!==dialog || !localOnlyDialog(dialog))
            throw Error('Local-only dialog changed. Review it before continuing.');
          const cancel=cancelRemovalButton(dialog);
          if(!cancel) throw Error('Cannot safely close the local-only dialog. Cancel it manually.');
          clickElement(cancel);
          const closed=await poll(()=>dialogs().length===0,4000);
          if(!closed) throw Error('Local-only dialog did not close. Cancel it manually.');
          check();
          seen.set(marker,name);
          retries=0;
          skipped++;
          await saveCheckpoint(marker,'Skipped — removal for you only');
          currentMarker=null;
          phase('Other work');
          report(summary()+'\nSkipped: removal for you only.');
          if(one) return summary()+'\nSkipped: removal for you only. No deletion.';
          continue;
        }
        const {dialog,button} = ready;
        check();
        if (!root.contains(marker) || marker.getAttribute('aria-label')!==name || !dialog.contains(button))
          throw Error('Message changed before confirmation.');
        const disappeared = indexedRemoval(root,marker,name,index);
        if (one && submitted) throw Error('Single-message limit reached.');
        if (!dialog.isConnected || confirmButton(dialog)!==button) throw Error('Confirmation changed.');
        const sentAt=clock();
        submitted++;
        phase(submitPhase);
        clickElement(button);
        // Avoid rebuilding the panel and forcing layout during every fast
        // submit. Show the pending state if Messenger takes more than 1s.
        let pendingShown=!fast;
        if(pendingShown) report(summary()+'\nVerifying removal…');
        if(!fast) {
          phase('Fixed post-submit wait');
          await pause(1500);
          phase(submitPhase);
        }
        const openDialogs = () => visible(document,'[role="dialog"],[role="alertdialog"]');
        let settled=0, firstSeen=0;
        const confirmRemoval = ()=> {
          const open = openDialogs();
          // Portals may be remounted during redraw. Never click a
          // replacement dialog. Require every dialog to close first.
          if(open.length || !disappeared()) {
            settled=0;
            return false;
          }
          // Check again after Messenger has had time to redraw. A brief
          // disappearance during a row replacement is not a confirmed removal.
          if(!settled) firstSeen=Date.now();
          return !fast || ++settled>=3 || Date.now()-firstSeen>=50;
        };
        const timeout=fast ? (retries ? 3600 : firstWait()) : 2000;
        const budgetStart=clock();
        let verified=await poll(()=>{
          // The deadline applies only when the exact original row remains
          // and the dialog has already closed. Allow slow dialogs and
          // partially settled removals their full verification window.
          if(confirmRemoval()) return true;
          if(!pendingShown && clock()-sentAt>=1000) {
            pendingShown=true;
            report(summary()+'\nVerifying removal…');
          }
          if(timeout<3600 && fast && clock()-budgetStart>=timeout &&
              !settled && !openDialogs().length && root.contains(marker) &&
              marker.getAttribute('aria-label')===name) return 'recheck';
          return false;
        },fast ? 3600 : 2000);
        if(!verified && openDialogs().length) {
          report(summary()+'\nWaiting for Messenger to close the dialog…');
          verified=await poll(confirmRemoval,5000);
          if(!verified && openDialogs().length && backgroundRun && document.hidden) {
            await waitForTab('Messenger paused the confirmation');
            verified=await poll(confirmRemoval,3000);
          }
        }
        let waited=false;
        if(!one && retries<2 && (!verified || verified==='recheck') && !openDialogs().length) {
          // Continue checking throughout the backoff. A late success counts
          // once, and never opens a second menu for the removed message.
          waited=true;
          verified=await poll(confirmRemoval,450*(retries+1));
          if(!verified && (confirmRemoval() || settled))
            verified=await poll(confirmRemoval,200);
        }
        if(verified==='recheck') verified=false;
        check();
        if(openDialogs().length) throw Error('Review the Messenger dialog before continuing.');
        // Attribute failed submissions separately. Retry waits also include
        // missing menus, so the retry counter is not another additive phase.
        if(!verified && fast) activePhase='Unconfirmed submission waits';
        phase('Other work');
        if(!verified && !one) {
          if(!root.contains(marker) || marker.getAttribute('aria-label')!==name)
            throw Error('Removal unverified and message moved. Check the saved position.');
          pacing.retry();
          await retry('Messenger did not confirm removal.',sentAt,waited);
          continue;
        }
        if(verified) pacing.success(retries>0);
        retries=0;
        if (verified) {
          if(requiredPending && normalizeResumeText(name).replace(/^Enter,\s*/i,'')===normalizeResumeText(requiredCheckpoint.fullLabel).replace(/^Enter,\s*/i,''))
            requiredPending=false;
          deleted++;
          segmentDeleted++;
          if(missing.length) {
            const remaining=missing.filter(item=>canonicalLabel(item.fullLabel)!==canonicalLabel(name));
            if(remaining.length!==missing.length) {
              await storage.set({[retryKey]:remaining});
              missing=remaining;
            }
          }
          recent.push(Date.now());
          if(recent.length>26) recent.shift();
          responseTimes.push(clock()-sentAt);
          if(responseTimes.length>20) responseTimes.shift();
          if(chatId && chrome.storage?.local) {
            const now=Date.now();
            const result=await chrome.runtime.sendMessage({action:'STM_VERIFIED',owner:ownerToken,chatId,started,elapsed:Math.max(0,Math.floor(now-started)),deleted,deletedDay});
            if(!result?.ok) throw Error('Removal verified but progress was not saved. '+(result?.error||''));
            lifetime=progressEstimate(result.data);
          }
          const saved = currentInventory(root);
          if(saved) saved.total = Math.max(0,saved.total-1);
        }
        currentMarker = null;
        if(one) return summary();
        if(stopAtLimit && segmentDeleted>=manualStopLimit) {
          const next=nextText(pendingBatch());
          await saveCheckpoint(next,'Next message after batch limit');
          return finish(summary()+'\nStopped after 100 verified deletions. Start again manually to continue.');
        }
        report(summary());
        // Scrolling to a message can mount additional, newer rows while this
        // batch is being processed. Rebuild from the live index before
        // choosing another message or a refresh checkpoint.
        if(verified) {
          const moved=batch.slice(position+1).some((row,i)=>
            !root.contains(row) || row.getAttribute('aria-label')!==batchLabels[position+1+i]);
          if(moved) {
            if(!await reconcilePending(batchLabels.slice(position+1)) && !await recoverUnloadedPending(batchLabels.slice(position+1)))
              throw Error('A pending message moved or changed while processing. Reload the saved position and review newer messages before continuing.');
            report(summary()+'\nMessenger redrew messages; rebuilding the pending list…');
          }
          break;
        }
      }
      check();
      if(one) return summary();
      if(hasPending()) continue;
      report(summary()+'\nChecking older messages…');
      // The removal cooldown limits the next deletion, not history reads.
      // Let Messenger fetch the next page while the cooldown is running.
      const cooldown = batch.length ? delay*1000 : 0;
      const start = Date.now();
      let fetched = false;
      if (!hasPending()) {
        phase('Load older history and retries');
        fetched = await loadOlder();
        phase('Other work');
      }
      if(fetched) {
        loads++;
        oldestReached = oldestDate(leadingRows(root,3),oldestReached);
      }
      const remaining = cooldown - (Date.now()-start);
      if(remaining>0) {
        phase('Batch cooldown');
        await pause(remaining);
        phase('Other work');
      }
      check();
      if(fetched) continue;
      if(!hasPending()) {
        if(requiredPending)
          throw Error('The saved message is still missing from the loaded chat. Review this position before continuing so it is not skipped.');
        const remaining = markers(root).reverse().find(el=>pending(el) && ownCheckpoint(el));
        if(remaining) await saveCheckpoint(remaining,'Still present after the run');

        return finish(summary()+'\nNo further history loaded.');
      }
    }
  } catch(error) {
    if(storage && path===location.pathname && root.isConnected && conversation()===root) {
      const inFlight = currentMarker && root.contains(currentMarker) && mine(currentMarker);
      const next = inFlight && ownCheckpoint(currentMarker) ? currentMarker : nextText(pendingBatch());
      await saveCheckpoint(next,next===currentMarker ? 'Last attempted — check whether it remains' : 'Next message').catch(()=>{});
    }
    return finish(summary()+'\n'+error.message);
  } finally {
    index?.close();
  }
}
// Keep the furthest point reached when Messenger remounts newer rows.
function messageMinute(label) {
  const stamp=Date.parse(normalizeResumeText(label).split(': ')[0].replace(/^(?:Enter,\s*)?Message sent\s+/i,'').replace(/ by .+$/i,''));
  return Number.isFinite(stamp) && stamp>=Date.UTC(2004,0) ? stamp : null;
}
function resumeShouldMarkSeen(boundary,marker,deletedBoundary) {
  if(deletedBoundary || !(boundary.compareDocumentPosition(marker)&Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  // Messenger timestamps have minute precision. A later row in the same
  // minute may not have been processed before the refresh; include it.
  const at=messageMinute(boundary.getAttribute('aria-label'));
  const other=messageMinute(marker.getAttribute('aria-label'));
  return at===null || other===null || at!==other;
}
function checkpointAdvances(previous,next) {
  if(!previous?.time) return true;
  const stamp=p=>Date.parse(normalizeResumeText(p.time));
  const a=stamp(previous),b=stamp(next);
  if(!Number.isFinite(a) || a<Date.UTC(2004,0)) return true;
  if(!Number.isFinite(b) || b>a) return false;
  return b<a || !next.state.startsWith('Last attempted') || previous.state?.startsWith('Last attempted');
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.action==='SAVE_LOADED') {
    const id=location.pathname.match(/\/t\/(\d+)\/?$/)?.[1];
    const root=conversation();
    if(running || !id || location.href!==msg.url || !root || document.hidden)
      return reply({status:'Open an idle conversation first.'});
    const marker=markers(root).reverse().find(el=>resumeTarget(el) && oldestDate([el]));
    const target=marker && resumeTarget(marker);
    if(!target || verifyResumeMarker(root,target)!==marker)
      return reply({status:'No unique outgoing text here. Load the section you want first.'});
    const time=target.fullLabel.split(': ')[0].replace(/^(?:Enter,\s*)?Message sent\s+/i,'').replace(/ by You$/i,'');
    const point={...checkpointPhrase(target.phrase),time,fullLabel:target.fullLabel,nearby:false,state:'Verified in loaded chat'};
    chrome.storage.local.set({['resume:'+id]:point}).then(()=>reply({status:'Saved '+time+'. No deletions.'}),
      e=>reply({status:'Could not save position. '+e.message}));
    return true;
  }
  if(msg.action==='RUN_STATUS') return reply({running,runNumber,title:runTitle,status:statusText+'\n'+(document.hidden?'Window background':'Window visible')});
  if(msg.action==='STOP') {
    if(msg.runNumber!==undefined && msg.runNumber!==runNumber) return reply({status:'Run changed.'});
    requestStop();
    return reply({status:running ? 'Stopping…' : 'No run active.'});
  }
  const preview = msg.action==='PREVIEW';
  const benchmark = msg.action==='BENCHMARK';
  const jump=msg.action==='JUMP_DATE' || msg.action==='QUICK_DATE';
  if(jump && (!/^\d{4}-\d{2}-\d{2}$/.test(msg.jumpDate) || !Number.isFinite(Date.parse(msg.jumpDate)) ||
      new Date(msg.jumpDate).toISOString().slice(0,10)!==msg.jumpDate)) return reply({status:'Choose a valid date.'});
  const locate=msg.action==='LOCATE_MISSING' || msg.action==='LOCATE_SAVED' || msg.action==='RELOAD_LOCATE';
  const scan = locate || jump || benchmark || msg.action==='SCAN';
  const one = msg.action==='ONE';
  const countOnly = msg.action==='COUNT';
  if((countOnly || preview || scan || one || msg.action==='REMOVE') && !running) {
    const root = conversation();
    if(document.hidden || msg.url!==location.href || !/\/t\/[^/]+\/?$/.test(location.pathname) || !root)
      return reply({status:'Open a conversation and refresh this tab.'});
    if(!document.documentElement.lang.startsWith('en'))
      return reply({status:'Set Messenger to English first.'});
    const senderName=normalizeResumeText(msg.senderName);
    if(msg.action==='REMOVE' && msg.autoRefresh===true && !senderName)
      return reply({status:'Enter your exact Messenger search-result sender name before enabling automatic resume.'});
    const title = root.getAttribute('aria-label') || document.title;
    const allowBackground = msg.background===true && !preview;
    const startFromHere = msg.startFromHere===true && (countOnly || msg.action==='REMOVE');
    let warning = allowBackground ? '\nThis run will continue when you switch tabs.' : '';
    if(msg.action==='REMOVE' && msg.autoRefresh===true)
      warning += '\nThe extension will bypass the cache, reload and resume in this chat after 50 verified deletions, at the next searchable message. If the message is missing between verified neighbors, it stays on the retry list while deletion continues. Search uses '+senderName+'.';
    if(msg.action==='REMOVE' && msg.stopAtLimit===true) warning += '\nThis run will stop after 100 verified deletions.';
    if (startFromHere) warning += '\nStarting with the messages currently loaded, then continuing into older history.';
    if(!countOnly && !preview && !scan && !confirm(one ? title+warning+'\n\nPermanently unsend only your latest detected sent message for everyone? This cannot be undone.' : title+warning+'\n\nAutomatically scroll through older history and permanently unsend your messages for everyone in this conversation? This cannot be undone.')) return reply({status:'Cancelled.'});
    if(root!==conversation() || msg.url!==location.href) return reply({status:'Chat changed. Try again.'});
    const settings={
      missingLabel:msg.action==='LOCATE_MISSING' ? msg.missingLabel : null,hardLocate:msg.action==='RELOAD_LOCATE',locate,quickDate:msg.action==='QUICK_DATE',jumpDate:jump?msg.jumpDate:null,senderName,preview,delay:Math.min(300,Math.max(1,Number(msg.delay)||5)),scan,one,
      fast:msg.fast===true,countOnly,benchmark,startFromHere,
      skipMedia:msg.skipMedia===true && !preview,allowBackground,stopAtLimit:msg.action==='REMOVE' && msg.stopAtLimit===true
    };
    if(msg.action==='REMOVE' && msg.autoRefresh===true) settings.recycle={...settings};
    executeRun(settings,{root,title,url:msg.url});
  }
  if(msg.action==='STATUS' && !running && statusText.startsWith('Automatic resume stopped'))
    return reply({status:statusText});
  if(msg.action==='STATUS' && !running && conversation() && /\/t\/[^/]+\/?$/.test(location.pathname)) {
    const root=conversation(), saved=currentInventory(root);
    if(!root.querySelector(messageSelector)) return reply({status:'No messages loaded yet.'});
    const loaded=markers(root).length;
    if(saved && loaded>saved.total) inventory=null;
    const info=inventory ? countText(inventory.total,'scanned history') :
      (loaded ? countText(loaded,'loaded only') : '0 loaded · Chat total unknown');
    return reply({status:info+dateLine(inventory ? inventory.earliest : oldestDate(all(root,messageSelector)))});
  }
  reply({status:statusText || 'Ready. Preview opens one menu without removing anything.'});
});

async function retryConversationReload(error,resume) {
  if(!resume || !error.conversationLoadTimeout || stopped || location.href!==resume.url ||
     (resume.conversationReloadRetries||0)>=2) return false;
  const retry={...resume,conversationReloadRetries:(resume.conversationReloadRetries||0)+1};
  report('Messenger did not load the conversation. Retrying refresh '+retry.conversationReloadRetries+'/2…');
  const saved=await resumeRequest('STM_SAVE_RELOAD',{resume:retry});
  if(!saved?.ok || stopped || location.href!==resume.url) {
    await resumeRequest('STM_CANCEL_RELOAD').catch(()=>{});
    throw Error(saved?.error || 'Could not safely retry the conversation refresh.');
  }
  await hardRefresh();
  return true;
}

async function executeRun(settings, context, resume=null) {
  const {preview,delay,scan,one,fast,countOnly,benchmark,startFromHere,skipMedia,allowBackground}=settings;
  document.addEventListener('keydown',onEscape,true);
  backgroundRun=allowBackground;
  runTitle=context.title;
  runNumber++;
  running=true;
  stopped=false;
  sessionStart=preview || scan || countOnly || benchmark ? null : resume?.started || Math.floor(Date.now());
  const clockTimer=sessionStart===null ? null : setInterval(()=>report(statusText),1000);
  report(resume ? 'Finding the saved message after refresh…' :
    countOnly ? 'Counting your messages…' : preview ? 'Checking menu…' :
    scan ? 'Starting scroll test…' : 'Deleted this session: 0');
  let text,token;
  try {
    if(sessionStart!==null) {
      token=crypto.randomUUID();
      ownerToken=token;
      const claim=await resumeRequest('STM_CLAIM',{url:context.url,token});
      if(!claim?.ok) throw Error(claim?.error || 'Could not reserve this chat.');
      if(stopped || location.href!==context.url) throw Error('Stopped before starting.');
    }
    if(settings.locate) {
      // Read-only, including on failure. Never enter the removal loop.
      const id=new URL(context.url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
      if(!id) throw Error('Open the original chat first.');
      const key='resume:'+id;
      const retryKey='stmMissing:'+id;
      const saved=settings.missingLabel ?
        ((await chrome.storage.local.get(retryKey))[retryKey] || []).find(item=>item.fullLabel===settings.missingLabel) :
        (await chrome.storage.local.get(key))[key];
      if(!saved?.time || saved.nearby || !saved.phrase) throw Error('No saved outgoing checkpoint.');
      if(settings.hardLocate && !resume) {
        if(stopped || location.href!==context.url || conversation()!==context.root) throw Error('Lookup cancelled.');
        const checkpoint={locate:true,scan:true,senderName:settings.senderName,url:context.url,title:context.title};
        const result=await resumeRequest('STM_SAVE_RELOAD',{resume:checkpoint});
        if(!result?.ok || stopped) {
          await resumeRequest('STM_CANCEL_RELOAD');
          throw Error('Could not prepare read-only reload.');
        }
        report('Hard reloading this tab · No deletions');
        await hardRefresh();
        text=null;
        return;
      }
      const fullLabel=saved.fullLabel || 'Message sent '+saved.time+' by You: '+saved.phrase;
      const target={fullLabel,day:oldestDate([{getAttribute:()=>fullLabel}]),phrase:fullLabel.split(': ').slice(1).join(': '),neighbors:saved.neighbors||[],anchors:saved.anchors};
      const landing=await findResumeMessage({...context,target,senderName:settings.senderName});
      const current=conversation();
      if(stopped || location.href!==context.url || !current || current.getAttribute('aria-label')!==context.title)
        throw Error('Lookup stopped or conversation changed.');
      const found=landing.deletedBoundary ? deletedCheckpointFallback(current,target)?.marker : landing.overlapBoundary ? bracketedCheckpointFallback(current,target)?.marker : landing.anchorBoundary ? anchoredCheckpointFallback(current,target)?.marker : verifyResumeMarker(current,target);
      if(!found) throw Error('Could not verify the saved message.');
      found.scrollIntoView({block:'center',behavior:'instant'});
      text=landing.requireCheckpoint ? 'Found nearby history, but the saved search hit is not loaded in the chat. The run must verify it before continuing past it.\nNo deletions.' : landing.anchorBoundary ? 'Saved message missing between verified neighbors. Start from here will retry it and keep it listed if still missing.\nNo deletions.' : landing.overlapBoundary ? 'Found nearby history after the saved time. Resume will overlap the saved position.\nNo deletions. Messenger may not load every message.' : landing.deletedBoundary ? 'Found a deleted-message boundary at the saved time · '+saved.time+'\nNo deletions. Resume includes all outgoing messages from that minute.' :
        'Found your exact message · '+saved.time+'\nNo deletions. Start from here includes nearby newer messages.';
      return;
    }
    let marker=null, landing=null;
    if(resume) {
      landing=await findResumeMessage(resume);
      if(stopped) throw Error('Stopped by you.');
    }
    if(skipMedia) await setMedia(true);
    if(stopped || location.href!==context.url || (!resume && context.root!==conversation()) ||
        (document.hidden && !backgroundRun))
      throw Error('Stopped before starting.');
    if(resume) {
      const root=conversation();
      if(!root || root.getAttribute('aria-label')!==resume.title) throw Error('Conversation changed before handoff.');
      // Reacquire from the live DOM. Do not compare stale node identity.
      const current=landing.deletedBoundary ? deletedCheckpointFallback(root,resume.target) : landing.overlapBoundary ? bracketedCheckpointFallback(root,resume.target) : landing.anchorBoundary ? anchoredCheckpointFallback(root,resume.target) : resumeLanding(root,resume.target,landing.before);
      if(!current) throw Error('Search position was lost before handoff.');
      marker=current.marker;
      report('Starting deletion loop · '+current.mode+'\nDeleted this session: '+(resume.deleted||0));
    }
    text=await run(preview,delay,scan,one,fast,countOnly,benchmark,
      !!resume || startFromHere,settings.recycle ?? resume,marker,settings.stopAtLimit,settings.jumpDate,settings.quickDate,!!(landing?.deletedBoundary || landing?.overlapBoundary || landing?.anchorBoundary),(landing?.anchorBoundary || landing?.requireCheckpoint) ? resume.target : null);
  } catch(error) {
    try {
      if(await retryConversationReload(error,resume)) text=null;
      else text=resume ? 'Automatic resume stopped. '+error.message+' Use the saved resume point to continue manually.' : error.message;
    } catch(retryError) {
      text='Automatic resume stopped. '+retryError.message+' Use the saved resume point to continue manually.';
    }
  } finally {
    if(clockTimer!==null) clearInterval(clockTimer);
    if(text!==null) {
      // Include time spent loading, retrying or searching after the final
      // verification. No idle gap between separately started runs is charged.
      if(sessionStart!==null && chrome.storage?.local) {
        const chatId=new URL(context.url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
        if(chatId) {
          const done=await chrome.runtime.sendMessage({action:'STM_FINISH_TIME',owner:ownerToken,chatId,
            started:sessionStart,elapsed:Math.max(0,Math.floor(Date.now()-sessionStart))}).catch(()=>null);
          if(done?.ok && done.data && text?.includes('All chats ·')) {
            const estimate=progressEstimate(done.data);
            text=text.replace(/All chats · [^\n]*/,estimate.globalLine);
          }
        }
      }
      if(sessionStart!==null && chrome.storage?.local && !scan && !preview && !countOnly) {
        const id=new URL(context.url).pathname.match(/\/t\/(\d+)\/?$/)?.[1];
        const reason=String(text||'Run ended').split('\n\nDeletion timing')[0].trim().split('\n').at(-1).slice(0,300);
        if(id) await chrome.storage.local.set({['stmLastRun:'+id]:{at:Date.now(),reason}}).catch(()=>{});
      }
      if(skipMedia || mediaBlocked) {
        try { await setMedia(false); }
        catch { text+='\nRefresh this tab to restore media loading.'; }
      }
      if(token) await resumeRequest('STM_RELEASE',{url:context.url,token}).catch(()=>{});
      document.removeEventListener('keydown',onEscape,true);
      ownerToken=null;
      running=false;
      backgroundRun=false;
      runTitle='';
      report(text);
    }
    sessionStart=null;
  }
}

if (/\/t\/[^/]+\/?$/.test(location.pathname)) {
  resumeRequest('STM_TAKE_RELOAD').then(({resume}={})=>{
    if(resume && !running && resume.url===location.href) {
      executeRun(resume,{title:resume.title,url:resume.url},resume);
    }
  }).catch(()=>{});
}
