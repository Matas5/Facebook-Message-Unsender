// Exercise the real DOM, MutationObserver, timers and event handlers in an
// isolated browser. No extension installation, Messenger access or npm packages.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const execFile=require('node:util').promisify(require('node:child_process').execFile);
const browser=[
  process.env.CHROME_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find(file=>file && fs.existsSync(file));

async function exercise(runScenario) {
  const observations={};
  for(const name of [
    'standard','normal speed','menu redraw','dialog redraw','row redraw',
    'action label','no dialog once','whole list redraw','edited','local only',
    'stop','ambiguous menu','ambiguous dialog','endless redraw','lost progress reply',
    'single','single changed','single cancel','single unverified','slow response',
    'local redraw','stop on press','chat changed','changed on press','duplicate redraw',
    'background timer restart','nested action','redrawn edit','preview','batch limit','reload',
    'local warning','local for me'
  ]) {
    const data=observations[name]={submitted:0,verified:0,opened:0,selected:0,saves:0};
    try { await runScenario(name,data); }
    catch(error) { data.error=error.stack; }
  }
  document.body.textContent=JSON.stringify(observations);
}

async function scenario(name,data) {
  const location={pathname:'/t/42',href:'https://www.messenger.com/t/42'};
  let handleMessage,checkpoint;
  const confirm=text=>{
    data.prompt=text;
    return name!=='single cancel';
  };
  const chrome={
    storage:{local:{get:async()=>({}),set:async()=>{}}},
    runtime:{
      id:'test',onMessage:{addListener(fn){handleMessage=fn}},
      async sendMessage(msg) {
        if(msg.action==='STM_SAVE_RELOAD') checkpoint=structuredClone(msg.resume);
        if(msg.action==='STM_HARD_RELOAD') {
          data.reloadAt=checkpoint.deleted;
          setTimeout(()=>window.dispatchEvent(new Event('pagehide')),25);
        }
        if(msg.action==='STM_SEARCH_ENTER' || msg.action==='STM_DATE_LOOKUP') data.searched=true;
        if(msg.action==='STM_CLAIM' && name==='single changed')
          element(root,'div','new',{'aria-label':original+' new'});
        if(msg.action==='STM_WAIT') {
          if(!data.timerFailed) {
            data.timerFailed=true;
            throw Error('Background worker disconnected.');
          }
          await new Promise(resolve=>setTimeout(resolve,msg.ms));
          return true;
        }
        if(msg.action==='STM_VERIFIED') {
          data.saves++;
          data.verified=Math.max(data.verified,msg.deleted);
          if(name==='lost progress reply' && data.saves===1) throw Error('Channel closed');
          return {ok:true,data:{chats:{42:{count:data.verified}}}};
        }
        return {ok:true};
      }
    }
  };
  // CONTENT_SCRIPTS
  document.body.replaceChildren();
  const element=(parent,tag,text,attrs={})=>{
    const el=document.createElement(tag);
    el.textContent=text;
    for(const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
    parent.append(el);
    return el;
  };
  const root=element(document.body,'main','',{'aria-label':'Messages in conversation with Test'});
  const original='Message sent October 26, 2026, 12:45 PM by You: test message here';
  const incoming='Message sent October 26, 2026, 12:44 PM by Other: hello';
  element(root,'div','hello',{'aria-label':incoming});
  let marker;
  function mount(number='') {
    const row=element(root,'div','');
    const bubble=element(row,'div','test message here'+number,{'aria-label':original+number});
    marker=bubble;
    const more=element(row,'button','More',{'aria-haspopup':'menu',
      'aria-label':name==='action label'?'More for '+original:'More'});
    if(['row redraw','duplicate redraw'].includes(name) && !data.redrawn) {
      marker.scrollIntoView=()=>{
        data.redrawn=true;
        row.remove();
        mount();
        if(name==='duplicate redraw') mount();
      };
    }
    more.onclick=()=>{
      marker=bubble;
      data.opened++;
      const menu=element(document.body,'section','Loading',{role:'menu'});
      if(name==='ambiguous menu') element(document.body,'section','Other',{role:'menu'});
      if(name==='menu redraw' || name==='preview') setTimeout(()=> {
        menu.remove();
        fillMenu(element(document.body,'section','',{role:'menu'}));
      },75);
      else fillMenu(menu);
    };
  }
  function fillMenu(menu) {
    const parent=name==='nested action'?element(menu,'div','',{role:'menuitem'}):menu;
    element(parent,'button','Unsend message').onclick=()=>{
      menu.remove();
      if(name==='no dialog once' && data.opened===1) return;
      openDialog();
      if(name==='ambiguous dialog') element(document.body,'section','Other',{role:'alertdialog'});
    };
  }
  function openDialog() {
    const dialog=element(document.body,'section','',{role:'dialog'});
    element(dialog,'button','Cancel').onclick=()=>{
      dialog.remove();
      if(name==='local redraw' && data.opened<4) {
        marker.parentElement.remove();
        mount();
      }
    };
    if(name==='local warning' || name==='local for me') {
      element(dialog,'p',name==='local warning'?'Everyone else can still see this message.':'Delete for me. Everyone else keeps their copy.');
      element(dialog,'button','Delete').onclick=()=>{data.submitted++;data.local=true;dialog.remove();};
      return;
    }
    const local=element(dialog,'button','Remove for you',{role:'radio','aria-checked':'true'});
    if(!name.startsWith('local')) {
      const target=element(dialog,'button','Unsend for everyone',{role:'radio','aria-checked':'false'});
      target.onclick=()=>{
        data.selected++;
        if(name==='endless redraw' || (name==='dialog redraw' && data.selected===1)) {
          dialog.remove();
          openDialog();
          return;
        }
        local.setAttribute('aria-checked','false');
        target.setAttribute('aria-checked','true');
        if(name==='stop') requestStop();
        if(name==='chat changed') location.pathname='/t/43';
      };
    }
    const submit=element(dialog,'button','Unsend');
    submit.onpointerdown=()=>{
      if(name==='stop on press') requestStop();
      if(name==='changed on press') local.setAttribute('aria-checked','true');
    };
    submit.onclick=()=>{
      data.submitted++;
      data.local=local.getAttribute('aria-checked')==='true';
      dialog.remove();
      if(name==='single unverified') return;
      if(name==='slow response' && data.submitted===1) {
        setTimeout(()=>marker.setAttribute('aria-label',original.replace('test message here','Deleted message')),4600);
        return;
      }
      if(name==='redrawn edit') {
        const clone=marker.cloneNode(true);
        marker.replaceWith(clone);
        marker=clone;
      }
      marker.setAttribute('aria-label',original.replace('test message here',
        ['edited','redrawn edit'].includes(name)?'edited message':'You unsent a message'));
      if(name==='whole list redraw') root.replaceChildren(...[...root.children].map(el=>el.cloneNode(true)));
    };
  }
  if(name==='batch limit' || name==='reload') {
    const reload=name==='reload';
    for(let i=1;i<=(reload?54:104);i++) mount(' '+i);
    const config=reload ? {senderName:'Example User'} : null;
    running=true;
    data.result=await run(false,1,false,false,true,false,false,true,config,null,!reload);
    if(reload && checkpoint) {
      // Simulate reloading into a chat where the exact checkpoint is already
      // loaded, with no imported history or open search sidebar.
      for(const row of all(root,messageSelector)) if(!mine(row)) row.remove();
      const landing=await findResumeMessage(checkpoint);
      data.mode=landing.mode;
      data.result=await run(false,1,false,false,true,false,false,true,checkpoint,landing.marker);
    }
    data.remaining=markers(root).length;
    return;
  }
  if(name.startsWith('single')) element(root,'div','older',{'aria-label':original+' older'});
  mount();
  if(name==='preview') {
    data.result=await run(true,1);
    return;
  }
  if(name.startsWith('single')) {
    handleMessage({action:'ONE',url:location.href,fast:true,background:true},{},()=>{});
    for(let i=0;running && i<300;i++) await wait(100);
    if(running) throw Error('Single-message run never ended.');
    data.result=statusText;
    return;
  }
  if(name==='background timer restart') {
    backgroundRun=true;
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
  }
  running=true;
  data.result=await run(false,1,false,false,name!=='normal speed',false,false,true);
  if(name==='background timer restart') delete document.hidden;
}

test('unsend loop in a synthetic Chrome conversation',{skip:!browser && 'Set CHROME_BIN to a Chromium executable'},async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'stm-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const files=require('../manifest.json').content_scripts[0].js;
  const source=files.map(file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8')).join('\n');
  const page=path.join(dir,'test.html');
  const code='('+exercise+')('+scenario.toString().replace('// CONTENT_SCRIPTS',()=>source)+')';
  fs.writeFileSync(page,'<!doctype html><html lang="en"><meta charset="utf-8"><body><script>'+code+'</script></body></html>');
  const {stdout}=await execFile(browser,['--headless','--disable-background-networking','--no-first-run',
    '--disable-extensions','--disable-sync','--disable-component-update','--user-data-dir='+dir,
    '--virtual-time-budget=300000','--dump-dom',pathToFileURL(page).href],{windowsHide:true,timeout:30000});
  const json=stdout.match(/<body>(\{.*\})<\/body>/s)?.[1];
  assert.ok(json,'Browser fixture did not finish: '+stdout.slice(-500));
  const results=JSON.parse(json.replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&'));
  for(const [name,data] of Object.entries(results)) await t.test(name,()=>{
    assert.equal(data.error,undefined);
    if(name==='batch limit' || name==='reload') {
      const limit=name==='batch limit';
      assert.equal(data.submitted,limit?100:54,data.result);
      assert.equal(data.verified,data.submitted);
      assert.equal(data.remaining,limit?4:0);
      if(limit) assert.match(data.result,/Stopped after 100/);
      else {
        assert.equal(data.reloadAt,50);
        assert.equal(data.mode,'exact message');
        assert.ok(!data.searched);
      }
      return;
    }
    if(name==='preview') {
      assert.equal(data.opened,1);
      assert.equal(data.submitted,0);
      assert.match(data.result,/Unsend message.*No changes/);
      return;
    }
    const blocked=name.startsWith('local') || ['stop','ambiguous menu','ambiguous dialog','endless redraw',
      'single changed','single cancel','stop on press','chat changed',
      'changed on press','duplicate redraw'].includes(name);
    const unverified=['edited','redrawn edit','single unverified'].includes(name);
    assert.equal(data.submitted,blocked?0:1,data.result);
    assert.ok(!data.local,'Local removal must never be submitted');
    assert.equal(data.verified,blocked || unverified?0:1,data.result);
    if(name==='stop') assert.match(data.result,/Stopped by you/);
    if(name.startsWith('local')) {
      assert.equal(data.opened,1);
      assert.match(data.result,/1 skipped/);
    }
    if(name==='endless redraw') assert.ok(data.selected<=3);
    if(name==='lost progress reply') assert.equal(data.saves,2);
    if(name.startsWith('single')) {
      assert.match(data.prompt,/by You: test message here$/);
      if(name==='single') assert.match(data.result,/One removal verified/);
      if(name==='single changed') assert.match(data.result,/selected message changed/);
      if(name==='single unverified') assert.match(data.result,/Could not verify removal/);
    } else if(!blocked && !unverified) assert.match(data.result,/No further history loaded/);
  });
});
