const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
let now=0,index=0,scrolled='',mode='continuous';
const label=(day,id)=>({day,getAttribute:()=>id,scrollIntoView:()=>{scrolled=id}});
const a=label('2022-01-01','morning'),b=label('2022-01-01','noon'),c=label('2022-01-01','evening'),d=label('2022-01-02','next day');
let pages=[[a,b],[b,c],[c,d]];
const root={isConnected:true},area={clientHeight:100,scrollHeight:300,_top:0,get scrollTop(){return this._top},set scrollTop(value){this._top=value;if(value>0)index=Math.min(index+1,pages.length-1)}};
const context={Date:{now:()=>now},conversation:()=>root,all:()=>pages[index],messageSelector:'x',oldestDate:([row])=>row.day,resumeMarkerVisible:()=>true,scrollParent:()=>area,getComputedStyle:()=>({flexDirection:'column'}),report(){},wait:async ms=>{now+=ms}};
vm.runInNewContext(fs.readFileSync('date-jump.js','utf8'),context);
(async()=>{
 assert.equal(await context.positionAtDayEnd('2022-01-01',()=>{}),true);assert.equal(scrolled,'evening');
 pages=[[a],[d]];index=0;area._top=0;now=0;assert.equal(await context.positionAtDayEnd('2022-01-01',()=>{}),false);
 pages=[[a]];index=0;area._top=0;now=0;assert.equal(await context.positionAtDayEnd('2022-01-01',()=>{}),false);
 console.log('Overlapping viewport, missing history and disconnected newer segment passed');
})();
