import {notionRequest} from './notionMutations';
import type {CalendarSettings} from './notionCalendar';
type Entry={expires:number;freshUntil:number;pending:boolean;promise:Promise<any[]>};
const cache=new Map<string,Entry>();
// Share manual clicks across users; cancel the actual Notion work at its deadline.
export async function searchNotionPages(settings:CalendarSettings,force=false,since?:string){
  const boundary=since?Date.parse(since)-120000:undefined,key=settings.notionToken+':'+(since||'full'),now=Date.now(),cached=cache.get(key);
  if(cached&&(cached.pending||(force?cached.freshUntil:cached.expires)>now))return cached.promise;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  const signal=AbortSignal.any([controller.signal,...(settings.notionSignal?[settings.notionSignal]:[])]);
  const entry:Entry={expires:0,freshUntil:0,pending:true,promise:Promise.resolve([])};
  entry.promise=(async()=>{
    let cursor:string|undefined;const cursors=new Set<string>(),result:any[]=[];let batches=0;
    do{
      signal.throwIfAborted();
      const data=await notionRequest({...settings,notionSignal:signal},'search','POST',{page_size:100,filter:{property:'object',value:'page'},sort:{direction:'descending',timestamp:'last_edited_time'},...(cursor?{start_cursor:cursor}:{})});
      const pages=data.results||[];
      result.push(...pages.filter((page:any)=>!page.archived&&!page.in_trash&&(boundary===undefined||!Number.isFinite(Date.parse(page.last_edited_time))||Date.parse(page.last_edited_time)>=boundary)));
      if(boundary!==undefined&&pages.length&&pages.every((page:any)=>Number.isFinite(Date.parse(page.last_edited_time))&&Date.parse(page.last_edited_time)<boundary))break;
      if(data.has_more&&(!data.next_cursor||cursors.has(data.next_cursor)))throw new Error('Índice de Notion incompleto: cursor no válido.');
      if(!since&&++batches>=3)break;
      cursor=data.has_more?data.next_cursor:undefined;if(cursor)cursors.add(cursor);
    }while(cursor);
    entry.expires=Date.now()+60000;entry.freshUntil=Date.now()+15000;return result;
  })().catch(error=>{if(cache.get(key)===entry)cache.delete(key);if(controller.signal.aborted)throw new Error('Notion no respondió a tiempo. Se canceló la consulta; la copia anterior se conserva. Intenta de nuevo en unos segundos.');throw error;}).finally(()=>{clearTimeout(timer);entry.pending=false;});
  if(cache.size>=64){const old=[...cache].find(([,value])=>!value.pending);if(old)cache.delete(old[0]);}
  if(cache.size<64)cache.set(key,entry);
  return entry.promise;
}
