import {formatNotionSourceDisplayName} from './notionBaseCatalog';

/** Database metadata from the indexed row; never infer a database from task title words. */
export function searchDatabaseName(item:any){
 const source=String(item?.source??'').toLowerCase();
 if(source==='dropbox'||source==='1'||String(item?.sourceName||'').toLowerCase()==='dropbox')return '';
 return String(item?.sourceName||item?.externalSourceName||item?.ExternalSourceName||'').trim();
}
export function searchDatabaseOptions(items:readonly any[]){
 const names=new Map<string,string>();
 for(const item of items){const name=searchDatabaseName(item);if(name&&!names.has(name.toLocaleLowerCase('es')))names.set(name.toLocaleLowerCase('es'),name);}
 return [...names.values()].sort((a,b)=>formatNotionSourceDisplayName(a).localeCompare(formatNotionSourceDisplayName(b),'es')).map(name=>({value:'base:'+name,label:formatNotionSourceDisplayName(name)}));
}
export function matchesSearchDatabase(item:any,value:string){
 const target=value.slice(5).trim().toLocaleLowerCase('es');
 const raw=searchDatabaseName(item);
 return raw.toLocaleLowerCase('es')===target || formatNotionSourceDisplayName(raw).toLocaleLowerCase('es')===target;
}
