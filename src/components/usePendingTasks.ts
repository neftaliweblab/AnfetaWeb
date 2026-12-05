"use client";
import {useEffect,useRef,useState,useCallback} from 'react';
import {applyPendingJournal,applyPendingOperation,type PendingOperation} from '@/lib/pendingOperations';
import {buildAttendedStatePatch,isFtfPendingBlock,normalizeRecurringPendingTasks} from '@/lib/pendingRecurrence';
import {mexicoDate} from '@/services/calendarPresentation';
import type {PendingTaskItem} from '@/types/anfeta';

const sanitizeTask = (t: any): PendingTaskItem => ({
  id: typeof t?.id === 'string' && t.id ? t.id : crypto.randomUUID(),
  title: typeof t?.title === 'string' ? t.title : (typeof t?.query === 'string' ? t.query : ''),
  query: typeof t?.query === 'string' ? t.query : (typeof t?.title === 'string' ? t.title : ''),
  scheduledDate: typeof t?.scheduledDate === 'string' ? t.scheduledDate : '',
  description: typeof t?.description === 'string' ? t.description : undefined,
  note: typeof t?.note === 'string' && t.note.trim() ? t.note : undefined,
  url: typeof t?.url === 'string' && t.url.trim() ? t.url : undefined,
  pageId: typeof t?.pageId === 'string' && t.pageId.trim() ? t.pageId.trim() : undefined,
  isCompleted: Boolean(t?.isCompleted),
  isArchived: Boolean(t?.isArchived),
  isAttended: Boolean(t?.isAttended),
  isRecurringDaily: Boolean(t?.isRecurringDaily),
  isFtfBlock: Boolean(t?.isFtfBlock),
  lastCompletedDate: typeof t?.lastCompletedDate === 'string' && t.lastCompletedDate.trim() ? t.lastCompletedDate.trim() : undefined,
  completedAt: typeof t?.completedAt === 'string' && t.completedAt.trim() ? t.completedAt.trim() : undefined,
  recurrenceCompletions: Array.isArray(t?.recurrenceCompletions)
    ? t.recurrenceCompletions.filter((e: any) => e && typeof e.date === 'string' && typeof e.completedAt === 'string').slice(-30)
    : undefined,
  isStarred: Boolean(t?.isStarred),
  isPostMidnight: Boolean(t?.isPostMidnight),
  isReviewNotice: Boolean(t?.isReviewNotice),
  needsReview: Boolean(t?.needsReview),
  isVideoTask: Boolean(t?.isVideoTask),
  reviewPageId: typeof t?.reviewPageId === 'string' && t.reviewPageId.trim() ? t.reviewPageId.trim() : undefined,
  reviewSentBy: typeof t?.reviewSentBy === 'string' && t.reviewSentBy.trim() ? t.reviewSentBy.trim() : undefined,
  assignedTo: typeof t?.assignedTo === 'string' ? t.assignedTo : undefined,
  assignedBy: typeof t?.assignedBy === 'string' ? t.assignedBy : undefined,
  assignedAt: typeof t?.assignedAt === 'string' ? t.assignedAt : undefined,
  startTime: typeof t?.startTime === 'string' ? t.startTime : undefined,
  endTime: typeof t?.endTime === 'string' ? t.endTime : undefined,
  color: typeof t?.color === 'string' ? t.color : undefined,
  createdAt: typeof t?.createdAt === 'string' && t.createdAt ? t.createdAt : new Date().toISOString(),
  ...(t?.updatedAt && typeof t.updatedAt === 'string' ? { updatedAt: t.updatedAt } : {}),
});

const patchMatchesItem = (item: any, patch: Record<string, any>) =>
  Boolean(item) && Object.entries(patch).every(([key, value]) => {
    const actual = item[key];
    if (value === undefined || value === '') return actual === undefined || actual === null || actual === '';
    if (Array.isArray(value)) return JSON.stringify(actual || []) === JSON.stringify(value);
    if (typeof value === 'object' && value !== null) return JSON.stringify(actual || null) === JSON.stringify(value);
    return actual === value;
  });

export function usePendingTasks(user:string,authenticated:boolean){
  const [tasks,setTasks]=useState<PendingTaskItem[]>([]),[error,setError]=useState('');
  const current=useRef<PendingTaskItem[]>([]),enqueue=useRef<(op:PendingOperation)=>void>(()=>{});
  useEffect(()=>{
    let active=true,busy=false,holdAutoRetry=false;let journal:PendingOperation[]=[];let confirmedRevision=-1;
    const key='anfeta-pending-v2:'+user;
    current.current=[];setTasks([]);setError('');
    if(!authenticated||!user){enqueue.current=()=>{};return;}
    const publish=(items:PendingTaskItem[])=>{
      if(!active)return;
      const clean=normalizeRecurringPendingTasks(items.map(sanitizeTask),mexicoDate()).items;
      current.current=clean;
      setTasks(clean);
    };
    const persist=()=>{try{localStorage.setItem(key,JSON.stringify({items:current.current,confirmedRevision}));for(const op of journal)localStorage.setItem(key+':op:'+op.key,JSON.stringify(op));}catch{setError('No se pudo conservar la copia local de pendientes. Mantén abierta esta ventana hasta confirmar el guardado.');}};
    try{
      const saved=JSON.parse(localStorage.getItem(key)||'null');
      if(Number.isSafeInteger(saved?.confirmedRevision))confirmedRevision=saved.confirmedRevision;
      if(Array.isArray(saved?.journal))journal=saved.journal;
      for(let i=0;i<localStorage.length;i++){
        const name=localStorage.key(i);
        if(name?.startsWith(key+':op:')){
          const op=JSON.parse(localStorage.getItem(name)||'null');
          if(op?.key&&!journal.some(entry=>entry.key===op.key))journal.push(op);
        }
      }
      if(Array.isArray(saved?.items))publish(applyPendingJournal(saved.items,journal));
    }catch{}
    const read=async()=>{
      const r=await fetch('/api/data?type=pendientes',{cache:'no-store'}),data=await r.json();
      if(!r.ok||!Array.isArray(data.items)||!Number.isSafeInteger(data.revision))throw Error(data.error||'No se pudieron cargar los pendientes.');
      if(data.revision<confirmedRevision)throw Error('Llegó una copia anterior de los pendientes. Se conserva la versión más reciente.');
      confirmedRevision=data.revision;
      return data;
    };
    const sync=async()=>{
      if(busy||!active)return;busy=true;
      try{
        let remote=await read();if(!active)return;
        publish(applyPendingJournal(remote.items,journal));persist();
        while(journal.length&&active){
          const op=journal[0];let confirmed=false;
          for(let attempt=0;attempt<3&&!confirmed;attempt++){
            if(attempt)remote=await read();if(!active)return;
            const items=applyPendingOperation(remote.items,op).map(sanitizeTask);
            const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save-pendientes',payload:items,expectedRevision:remote.revision})}),data=await r.json();
            if(!active)return;
            if(!r.ok||!data.success){
              const status=Number(r.status)||0;
              if(status>=400&&status<500&&status!==409){holdAutoRetry=true;throw Error(data.error||'No se confirmó el guardado.');}
              if(/cambi|revision|conflict|guardando/i.test(data.error||'')&&attempt<2)continue;
              throw Error(data.error||'No se confirmó el guardado.');
            }
            if(!Array.isArray(data.items)||!Number.isSafeInteger(data.revision)||data.revision<=remote.revision)throw Error('El servidor no confirmó la versión guardada.');
            if(op.item&&!data.items.some((item:any)=>item.id===op.item.id))throw Error('El servidor no devolvió el pendiente guardado.');
            if(op.remove?.some(id=>data.items.some((item:any)=>item.id===id)))throw Error('El servidor no confirmó el borrado.');
            if(op.patch&&!data.items.some((item:any)=>item.id===op.id&&patchMatchesItem(item,op.patch)))throw Error('El servidor no confirmó la edición.');
            if(op.patches?.length&&!op.patches.every(entry=>data.items.some((item:any)=>item.id===entry.id&&patchMatchesItem(item,entry.patch))))throw Error('El servidor no confirmó los cambios en lote.');
            confirmedRevision=data.revision;remote={items:data.items,revision:data.revision};confirmed=true;holdAutoRetry=false;
            const touchedFtf = (op.id && data.items.some((it:any) => it.id === op.id && isFtfPendingBlock(it)))
              || (op.item && isFtfPendingBlock(op.item));
            if(touchedFtf) {
              try { window.dispatchEvent(new Event('anfeta_review_saved')); } catch {}
            }
          }
          if(!confirmed)throw Error('Los pendientes cambiaron en otra ventana. Vuelve a intentar.');
          try{localStorage.removeItem(key+':op:'+op.key);}catch{}
          journal=journal.filter(entry=>entry.key!==op.key);
          publish(applyPendingJournal(remote.items,journal));persist();
        }
        if(active)setError('');
      }catch(e){
        if(active){
          persist();
          setError((e instanceof Error?e.message:'Error de conexión.')+' Los cambios locales se conservan; pulsa Reintentar o vuelve a esta ventana.');
        }
      }
      finally{busy=false;}
    };
    enqueue.current=op=>{holdAutoRetry=false;journal.push(op);publish(applyPendingOperation(current.current,op));persist();void sync();};
    const autoRetry=()=>{if(holdAutoRetry)return;if(typeof document==='undefined'||!document.hidden)void sync();};
    const manualRetry=()=>{holdAutoRetry=false;if(typeof document==='undefined'||!document.hidden)void sync();};
    const timer=setInterval(autoRetry,45000);
    window.addEventListener('focus',autoRetry);
    window.addEventListener('online',autoRetry);
    window.addEventListener('anfeta_retry_pending',manualRetry);
    void sync();
    return()=>{
      active=false;
      enqueue.current=()=>{};
      clearInterval(timer);
      window.removeEventListener('focus',autoRetry);
      window.removeEventListener('online',autoRetry);
      window.removeEventListener('anfeta_retry_pending',manualRetry);
    };
  },[user,authenticated]);

  const send=useCallback((op:Omit<PendingOperation,'key'>)=>enqueue.current({...op,key:crypto.randomUUID()}),[]);
  return {
    pendingTasks:tasks,
    pendingError:error,
    handleAddPendingTask:useCallback((task:Omit<PendingTaskItem,'id'>)=>send({item:{...task,id:crypto.randomUUID(),createdAt:new Date().toISOString()}}),[send]),
    handleEditPendingTask:useCallback((id:string,patch:Partial<PendingTaskItem>)=>send({id,patch}),[send]),
    handleBatchEditPendingTasks:useCallback((patches:Array<{id:string;patch:Partial<PendingTaskItem>}>)=>{if(patches.length)send({patches});},[send]),
    handleTogglePendingTask:useCallback((id:string)=>{
      const task=current.current.find(t=>t.id===id);
      if(!task)return;
      const nextDone=!task.isCompleted;
      if(task.isRecurringDaily||task.isFtfBlock){
        send({id,patch:buildAttendedStatePatch(task,nextDone,new Date(),true)});
      }else{
        send({id,patch:{isCompleted:nextDone}});
      }
    },[send]),
    handleDeletePendingTask:useCallback((id:string)=>send({remove:[id]}),[send]),
    handleDeleteAllPendingTasks:useCallback(()=>send({remove:current.current.map(t=>t.id)}),[send]),
    handleReorderPendingTasks:useCallback((orderIds:string[])=>send({reorder:orderIds}),[send])
  };
}
