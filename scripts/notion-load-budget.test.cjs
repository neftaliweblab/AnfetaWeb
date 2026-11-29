const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),ts=require(path.join(root,'node_modules/typescript')),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,parent,...rest){return resolve.call(this,name.startsWith('@/')?path.join(root,'src',name.slice(2)):name,parent,...rest);};
for(const ext of ['.ts','.tsx'])Module._extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText,f);
const mutations=require('../src/services/notionMutations.ts'),actualRequest=mutations.notionRequest;
(async()=>{
  let calls=0,release;
  mutations.notionRequest=async()=>{calls++;return new Promise(resolve=>{release=resolve;});};
  const {searchNotionPages}=require('../src/services/searchIndexSync.ts');
  const settings={notionToken:'coalesce-test'};
  const first=searchNotionPages(settings,true),second=searchNotionPages(settings,true);
  assert.equal(calls,1,'Concurrent force refreshes must share their upstream request');
  release({results:[{id:'one',object:'page'}],has_more:false});
  assert.deepEqual(await first,await second);
  await searchNotionPages(settings,true);assert.equal(calls,1,'Repeated manual clicks reuse the recent successful read');

  let upstreamAborted=false;
  mutations.notionRequest=async input=>new Promise((_,reject)=>input.notionSignal.addEventListener('abort',()=>{upstreamAborted=true;reject(input.notionSignal.reason);},{once:true}));
  const cancellation=new AbortController();
  const cancelled=searchNotionPages({notionToken:'abort-read',notionSignal:cancellation.signal},true);
  cancellation.abort();await assert.rejects(cancelled);assert.equal(upstreamAborted,true);

  upstreamAborted=false;
  const nativeTimeout=global.setTimeout;
  global.setTimeout=(callback,ms,...args)=>nativeTimeout(callback,ms>=15000?5:ms,...args);
  try{await assert.rejects(()=>searchNotionPages({notionToken:'deadline-cancels-network'},true),/canceló la consulta/);assert.equal(upstreamAborted,true,'Deadline must cancel the underlying Notion request');}
  finally{global.setTimeout=nativeTimeout;}

  mutations.notionRequest=actualRequest;
  let fetches=0;
  global.fetch=async()=>{fetches++;return new Response('{}',{status:200});};
  const paced={notionToken:'pace-cancellation-test'};
  await actualRequest(paced,'users/me');
  const queuedAbort=new AbortController();
  const queued=actualRequest({...paced,notionSignal:queuedAbort.signal},'users/me');
  queuedAbort.abort();await assert.rejects(queued);
  await actualRequest(paced,'users/me');assert.equal(fetches,2,'An aborted queued request must never reach Notion');

  const links=require('../src/services/activityLinkService.ts');
  let writes=0,concurrent=0,maxConcurrent=0,unblock;
  links.saveActivityLinkToNotion=async()=>{writes++;concurrent++;maxConcurrent=Math.max(maxConcurrent,concurrent);if(writes===1)await new Promise(resolve=>{unblock=resolve;});concurrent--;return {success:true};};
  const {maintainActivityLinks,AUTO_LINK_BATCH}=require('../src/services/activityLinkMaintenance.ts');
  const pages=Array.from({length:1000},(_,i)=>({id:(i+1).toString(16).padStart(32,'0'),properties:{'Abrir en ANFETA':{type:'url',url:null}}}));
  const run=maintainActivityLinks({notionToken:'bounded-links'},pages);
  assert.equal(await maintainActivityLinks({notionToken:'bounded-links'},pages),false,'Calendar and index must share one automatic maintenance budget');
  unblock();await run;
  assert.equal(writes,AUTO_LINK_BATCH);assert.equal(maxConcurrent,1);
  assert.equal(await maintainActivityLinks({notionToken:'bounded-links'},pages),false);
  assert.equal(writes,AUTO_LINK_BATCH,'Polling must not restart an automatic URL migration');
  let failedWrites=0;
  links.saveActivityLinkToNotion=async()=>{failedWrites++;return {success:false};};
  await maintainActivityLinks({notionToken:'failing-links'},pages);assert.equal(failedWrites,1,'Stop immediately after a failed link repair');
  let protectedWrites=0;
  links.saveActivityLinkToNotion=async()=>{protectedWrites++;return {success:true};};
  await maintainActivityLinks({notionToken:'protected-links'},[
    {...pages[0],archived:true},
    {...pages[1],in_trash:true},
    {...pages[2],properties:{'Abrir en ANFETA':{type:'url',url:'https://app.notion.com/external'}}},
  ]);assert.equal(protectedWrites,0);
  console.log('OK Notion load budget: coalesced manual sync, short reuse, real cancellation, aborted queue exclusion, bounded sequential link repairs, shared cooldown, failed-repair stop, archived/foreign protection.');
})().catch(error=>{console.error(error);process.exitCode=1;});
