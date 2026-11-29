import {createHash} from 'node:crypto';
import {BoundedCache} from '../lib/boundedCache';
import {runMaintenanceOnce} from '../lib/maintenanceBudget';
import {findActivityLinkProperty,evaluateActivityLink,saveActivityLinkToNotion} from './activityLinkService';
import type {CalendarSettings} from './notionCalendar';

export const AUTO_LINK_BATCH = 6;
const checked = new BoundedCache<boolean>(4000,256000,30*60*1000,()=>64);
/** Automatic reads must never enqueue an unbounded migration of URL properties. */
export async function maintainActivityLinks(settings:CalendarSettings,pages:any[]) {
  const source=createHash('sha256').update(settings.notionToken+':'+(settings.notionDataSourceId||'')+':'+(process.env.ANFETA_PUBLIC_URL||'')).digest('hex');
  return runMaintenanceOnce('activity-links:'+source,async()=>{
    const signal=AbortSignal.timeout(10000);
    let attempted=0;
    for(const page of pages){
      if(signal.aborted||attempted>=AUTO_LINK_BATCH)break;
      if(!page?.id||page.archived||page.in_trash)continue;
      const key=source+':'+page.id.replace(/-/g,'').toLowerCase();
      if(checked.get(key))continue;
      const match=findActivityLinkProperty(page.properties);
      if(!match?.isValid)continue;
      const evaluation=evaluateActivityLink(page.id,page.properties[match.name]?.url);
      if(evaluation.status==='exact'||evaluation.status==='foreign'){checked.set(key,true);continue;}
      if(evaluation.status!=='empty'&&evaluation.status!=='needs_repair')continue;
      attempted++;
      const result=await saveActivityLinkToNotion({...settings,notionSignal:signal},page.id,{targetPropName:match.name,existingProperties:page.properties});
      if(result.success)checked.set(key,true);
      else break; // Do not flood the queue when Notion is unavailable.
    }
  },5*60*1000);
}
