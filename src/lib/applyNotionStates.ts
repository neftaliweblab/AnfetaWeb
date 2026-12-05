import {replaceNotionContentProperty} from './notionContentProperty';
import {staleActivity} from './activityRevision';
import {pageIdentity} from './deletedPages';
import {workflowState} from '../services/activityWorkflow';
import {normalizePerson} from '../services/identityNormalizer';
import {fixedReviewColumnPerson} from './retainedReviewFlow';
export function applyNotionStates<T extends Record<string,any>>(rows:T[],states:any[]):T[]{
 const byId=new Map(states.map(state=>[pageIdentity(state.id),state]));let changed=false;
 const next=rows.flatMap(row=>{
  const state=byId.get(pageIdentity(row));if(!state||state.unverified)return [row];if(state.deleted){changed=true;return [];}
  if(row.isHandoffMirror)return [row];
  if(staleActivity(state,row))return [row];
  const flow=state.calendarActivity?.reviewFlow||state.reviewFlow;
  if(row.isReviewMirror&&((state.updateStatus&&workflowState(state.updateStatus,state.name)==='completed')||flow?.State==='returned'||flow?.LeaveVisualCopy===false)){changed=true;return [];}
  const calendar=!!row.pageId;
  const effectiveFlow=flow||row.reviewFlow;
  const incomingTitle=state.name===undefined?row.title:(row.isReviewMirror?'[COPIA REVISIÓN] '+state.name:state.name);
  const incomingStatus=state.updateStatus===undefined?row.status:state.updateStatus;
  const resolvedPerson=row.isReviewMirror?undefined:(state.assignedPerson!==undefined||effectiveFlow?fixedReviewColumnPerson(state.assignedPerson??row.person,incomingStatus||'',incomingTitle||'',effectiveFlow,false):undefined);
  const searchBaseMatch=!calendar&&typeof row.name==='string'?row.name.match(/^\[[^\]]+\]\s*/):null;
  const searchIncomingName=!calendar&&typeof state.name==='string'&&state.name.trim()
   ?(searchBaseMatch&&!/^\[[^\]]+\]\s*/.test(state.name.trim())?searchBaseMatch[0]+state.name.trim():state.name.trim())
   :undefined;
  const searchStatus=typeof state.updateStatus==='string'&&state.updateStatus.trim()?state.updateStatus:undefined;
  const searchScheduledDate=typeof state.scheduledDate==='string'&&state.scheduledDate.trim()?state.scheduledDate:undefined;
  const searchScheduledEnd=typeof state.scheduledEnd==='string'&&state.scheduledEnd.trim()?state.scheduledEnd:undefined;
  const searchPerson=typeof state.assignedPerson==='string'&&state.assignedPerson.trim()?state.assignedPerson:undefined;
  const values:Record<string,unknown>=calendar?{title:state.name===undefined?undefined:row.isReviewMirror?'[COPIA REVISIÓN] '+state.name:state.name,person:resolvedPerson,status:state.updateStatus,start:state.scheduledDate,end:state.scheduledEnd,ftfVerified:state.ftfVerified,ftfAvailable:state.ftfAvailable,reviewFlow:flow,serverModified:state.serverModified}:{name:searchIncomingName,assignedPerson:searchPerson,updateStatus:searchStatus,statusLabel:searchStatus,status:searchStatus,serverModified:state.serverModified,modifiedLocalDate:state.serverModified?String(state.serverModified).slice(0,10):undefined,scheduledDate:searchScheduledDate,scheduledEnd:searchScheduledEnd,ftfVerified:state.ftfVerified,ftfAvailable:state.ftfAvailable};
  if(!calendar&&searchIncomingName&&searchIncomingName!==row.name){
   values.searchText=[row.contentSnippet,row.description,searchIncomingName,searchPerson??row.assignedPerson,row.domainChip,state.aiContent??row.aiContent].filter(Boolean).join(' ');
  }
  if (typeof state.aiContent === 'string') Object.assign(values, replaceNotionContentProperty(row, state.aiContent));
  // Sparse events must never erase fields omitted by the publisher.
  const update=Object.fromEntries(Object.entries(values).filter(([,value])=>value!==undefined));
  if(calendar&&(!state.scheduledDate||String(state.scheduledDate).length===10)){delete update.start;delete update.end;}
  if(Object.entries(update).every(([key,value])=>row[key]===value))return [row];changed=true;return [{...row,...update}];
 });
 for(const state of states){const a=state.calendarActivity;if(state.deleted||state.unverified||!a?.pageId||!a.title||!a.start||next.some(row=>pageIdentity(row)===pageIdentity(a)))continue;
   next.push({id:a.pageId,externalId:a.pageId,name:a.title,path:a.pageUrl||'',folder:'',extension:'',sizeBytes:0,modifiedLocalDate:String(a.serverModified||'').slice(0,10),serverModified:a.serverModified,source:'Notion',sourceName:'Revisiones',type:'PAGE',externalUrl:a.pageUrl,target:a.pageUrl,assignedPerson:a.person,scheduledDate:a.start,updateStatus:a.status,statusLabel:a.status,domainChip:a.domain,aiContent:state.aiContent ?? a.aiContent,contentPropertyObserved:typeof state.aiContent==='string'} as unknown as T);changed=true;
 }
 return changed?next:rows;
}
