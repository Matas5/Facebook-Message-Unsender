const assert=require('node:assert/strict'),vm=require('vm'),fs=require('fs');
const ctx={Blob,TextDecoder};
vm.runInNewContext(['folders.js','export.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n'),ctx);
const dir=(name,...batches)=>({name,isDirectory:true,createReader(){return {readEntries:ok=>ok(batches.shift()||[])}}});
const file=name=>({name,isFile:true,file:ok=>ok({text:async()=>JSON.stringify({messages:[{sender_name:'Example'}]})})});
const part=(name,i)=>dir(name,[dir('your_facebook_activity',[dir('messages',[dir('thread_42',[file('photo.jpg')],[file('message_'+i+'.json')])])])]);
(async()=>{
 const groups=await Promise.all([part('first',1),part('second',2),dir('media',[file('video.mp4')])].map(ctx.readFolder));
 const files=groups.flatMap(g=>g.files);
 assert.equal(files.length,2);
 const index=await ctx.buildIndex(files,new Set(['example']),()=>{});
 assert.equal(index.total,2);assert.equal(index.items.length,1);
 assert.throws(()=>ctx.selectParts([...files,files[0]]),/Duplicate/);
 console.log('Nested folders, multiple batches, split chats and duplicate detection passed');
})();
