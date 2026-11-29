const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert/strict'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,parent,...rest){if(name.startsWith('@/'))name=path.join(root,'src',name.slice(2));return resolve.call(this,name,parent,...rest);};
Module._extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
const load=Module._load;
Module._load=function(name,parent,...rest){if(name==='./reliableOperations'&&parent.filename.endsWith('notionMutations.ts'))return {operationKey:(...p)=>p.join(':'),withActivityLease:async(_,fn)=>fn()};return load.call(this,name,parent,...rest);};
const {calendarConflict,nextFreeCalendarSlot,nearbyFreeCalendarSlots}=require(root+'/src/services/calendarConflicts.ts');
const id='11111111-1111-1111-1111-111111111111',other='22222222-2222-2222-2222-222222222222';
const at=time=>'2026-10-14T'+time+':00-06:00';
const moving={pageId:id,person:'Neftali',title:'Trabajo',start:at('10:00'),end:at('11:00')};
const occupied={...moving,pageId:other,title:'Ocupada',start:at('10:30'),end:at('12:00')};
assert.equal(calendarConflict([occupied],moving),occupied);
for(const title of ['[RESPUESTA] Actividad lista para revisión','[respuesta] Mensaje temporal','Grabación 2026-10-22 09:00','Video [GRABACIÓN]']){
 assert.equal(calendarConflict([{...occupied,title}],moving),undefined,title+' must not block work');
 assert.equal(calendarConflict([occupied],{...moving,title}),undefined,title+' may overlap');
}
assert.equal(calendarConflict([{...occupied,title:'Respuesta al cliente'}],moving).pageId,other,'Plain work titles stay protected');
assert.equal(calendarConflict([{...occupied,title:'Preparar grabación de tutorial'}],moving).pageId,other,'A task about recording is still actual work');
assert.equal(calendarConflict([{...occupied,person:'John'}],moving),undefined);
assert.equal(calendarConflict([{...occupied,isReviewMirror:true}],moving),undefined);
assert.equal(calendarConflict([{...occupied,start:at('11:00')}],moving),undefined);
assert.equal(calendarConflict([{...occupied,pageId:id.replace(/-/g,'')}],moving),undefined);
assert.deepEqual(nextFreeCalendarSlot([occupied],moving),{start:at('12:00'),end:at('13:00')});
assert.equal(nextFreeCalendarSlot([{...occupied,end:at('22:00')}],moving),null);
assert.deepEqual(nearbyFreeCalendarSlots([occupied],moving),[{start:at('09:30'),end:at('10:30')},{start:at('12:00'),end:at('13:00')}]);
assert.deepEqual(nearbyFreeCalendarSlots([{...occupied,start:at('10:00'),end:at('22:00')}],moving),[{start:at('09:00'),end:at('10:00')}]);
assert.deepEqual(nearbyFreeCalendarSlots([{...occupied,start:at('08:00'),end:at('22:00')}],moving),[]);
assert.deepEqual(nearbyFreeCalendarSlots([{...occupied,start:'2026-10-15T08:00:00-06:00',end:'2026-10-15T22:00:00-06:00'}],{...moving,start:'2026-10-15T10:00:00-06:00',end:'2026-10-15T12:00:00-06:00'}),[]);
assert.deepEqual(nearbyFreeCalendarSlots([{...occupied,start:at('08:00'),end:at('21:00')}],moving),[{start:at('21:00'),end:at('22:00')}]);
const {planDurationCascade}=require(root+'/src/services/calendarPlanner.ts');
const first={...moving,status:'Por hacer'},second={...occupied,status:'Por hacer',start:at('11:00'),end:at('12:00')},third={...second,pageId:'third',start:at('12:00'),end:at('13:00')};
const cascade=planDurationCascade([first,second,third],id,'Neftali',15);
assert.equal(planDurationCascade([first,{...second,title:'[RESPUESTA] Temporal',isLocked:true}],id,'Neftali',15).length,1);
assert.equal(planDurationCascade([{...first,title:'Video [GRABACIÓN]'},second],id,'Neftali',15).length,1,'Extending a recording must not move actual work');
assert.deepEqual(cascade.map(a=>a.pageId),['third',other,id]);assert.equal(cascade[0].end,at('13:15'));assert.equal(cascade[2].end,at('11:15'));
assert.equal(planDurationCascade([first,second],id,'Neftali',-15).length,1);
assert.throws(()=>planDurationCascade([first,{...second,isLocked:true}],id,'Neftali',15),/fija/);
assert.throws(()=>planDurationCascade([{...first,start:at('21:00'),end:at('22:00')}],id,'Neftali',15),/22:00/);
assert.throws(()=>planDurationCascade([{...first,end:at('10:15')}],id,'Neftali',-15),/mínima/);
const page=(pageId,start,end)=>({id:pageId,properties:{Name:{type:'title',title:[{plain_text:pageId===id?'Trabajo':'Ocupada'}]},'Assignee/Ejecutor Principal':{type:'people',people:[{name:'Neftali'}]},Estado:{type:'status',status:{name:'Por hacer'}},'Fecha POR Hacer':{type:'date',date:{start,end}}}});
 let writes=0,conflicts=true,secondMoveSlot=at('12:00');
 global.fetch=async(url,options={})=>{
  assert.ok(String(url).startsWith('https://api.notion.com/'));
  const target=String(url).split('/v1/')[1];
  let data;
  if(target==='pages/'+id&&(!options.method||options.method==='GET'))data=page(id,at('08:00'),at('09:00'));
  else if(target==='pages/'+other&&(!options.method||options.method==='GET'))data=page(other,at('14:00'),at('15:00'));
  else if(target.endsWith('/query'))data={results:conflicts?[page(other,at('10:30'),at('12:00'))]:writes>=2?[page(id,at('10:00'),at('11:00'))]:[],has_more:false};
  else if(target.startsWith('data_sources/'))data={properties:{'Fecha POR Hacer':{type:'date'}}};
  else if(target==='pages/'+id&&options.method==='PATCH'){writes++;data=page(id,at('10:00'),at('11:00'));}
  else if(target==='pages/'+other&&options.method==='PATCH'){writes++;data=page(other,secondMoveSlot,at('13:00'));}
  else if(target.startsWith('blocks/')&&(!options.method||options.method==='GET'))data={results:[]};
  else if(target.startsWith('blocks/')&&options.method==='PATCH')data={results:[]};
  else throw Error('Unexpected request '+target);
  return new Response(JSON.stringify(data),{status:200});
 };
 (async()=>{
  const {mutateActivity}=require(root+'/src/services/notionMutations.ts'),settings={notionToken:'TEST_CONFLICT_ONLY',currentUser:'Neftali'};
  const updates={start:at('10:00'),end:at('11:00'),expectedStart:at('08:00'),expectedEnd:at('09:00')};
  await assert.rejects(()=>mutateActivity(settings,'Neftali',id,updates),/empalma.*Ocupada/);assert.equal(writes,0);
  conflicts=false;await mutateActivity(settings,'Neftali',id,updates);assert.equal(writes,1);
  // Two concurrent moves serialize cleanly: second waits for first, re-checks conflicts, and succeeds on a free slot.
  const first=mutateActivity(settings,'Neftali',id,updates);
  const second=mutateActivity(settings,'Neftali',other,{start:at('12:00'),end:at('13:00'),expectedStart:at('14:00'),expectedEnd:at('15:00')});
  await Promise.all([first,second]);
  assert.equal(writes,3);
  // A concurrent move onto the same slot as the first is still protected by serialized conflict validation.
  const third=mutateActivity(settings,'Neftali',id,updates);
  await assert.rejects(()=>mutateActivity(settings,'Neftali',other,{start:at('10:00'),end:at('11:00'),expectedStart:at('14:00'),expectedEnd:at('15:00')}),/empalma/);
  await third;
 console.log('OK: empalmes reales, límites, personas, espejos, sugerencias, cero escrituras en conflicto, lectura fresca y coordinación de horarios. Notion simulado.');
})().catch(e=>{console.error(e);process.exitCode=1;});
