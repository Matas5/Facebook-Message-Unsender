const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
let now=0,index=0,chosen='';
const row=(day,id,own)=>({day,id,own,getAttribute:()=>id,scrollIntoView:()=>chosen=id});
const deleted=row('2022-03-15','deleted',false),bridge=row('2022-03-15','bridge',false),mine=row('2022-03-15','remaining',true),old=row('2022-03-14','older',true);
let pages=[[bridge,deleted],[mine,bridge],[old,mine]];
const root={isConnected:true},area={clientHeight:100,scrollHeight:300,_top:100,get scrollTop(){return this._top},set scrollTop(v){if(v<this._top)index=Math.min(index+1,pages.length-1);this._top=v}};
const c={Date:{now:()=>now},conversation:()=>root,all:()=>pages[index],messageSelector:'x',oldestDate:([r])=>r.day,resumeMarkerVisible:()=>true,mine:r=>r.own,scrollParent:()=>area,getComputedStyle:()=>({flexDirection:'column'}),report(){},wait:async ms=>{now+=ms}};
vm.runInNewContext(fs.readFileSync('date-jump.js','utf8'),c);
(async()=>{assert.equal((await c.findFirstRemaining('2022-03-15',()=>{})).label,'remaining');assert.equal(chosen,'remaining');index=0;area._top=100;now=0;pages=[[bridge],[old]];assert.equal(await c.findFirstRemaining('2022-03-15',()=>{}),null);console.log('Backward scan finds an outgoing item and stops on discontinuity');})();
