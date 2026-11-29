import * as asyncHooks from 'node:async_hooks';
import {createHash,randomUUID} from 'node:crypto';
import {supabaseConfigured,supabaseAdmin} from './supabaseServer';
export const operationKey=(...parts:string[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
async function rpc(name:string,args:any){const query=supabaseAdmin().rpc(name,args);const result=await (typeof query.abortSignal==='function'?query.abortSignal(AbortSignal.timeout(8000)):query);if(result.error)throw new Error('No se pudo coordinar el cambio. Aplica la migración 14 de operaciones y revisa Supabase.');return result.data;}
// A checklist save may call the normal activity mutation while holding this
// exact lease. Reuse it only in that awaited call chain, never across requests.
const heldActivityLeases=typeof asyncHooks?.AsyncLocalStorage==='function'
 ?new asyncHooks.AsyncLocalStorage<Map<string,{active:boolean}>>()
 :null;
export interface ActivityLeaseOptions {
 waitMs?: number;
 signal?: AbortSignal;
 busyMessage?: string;
 busyCode?: string;
}
async function waitBackoff(ms:number,signal?:AbortSignal){
 if(!signal)return new Promise<void>(resolve=>setTimeout(resolve,ms));
 if(signal.aborted)throw signal.reason;
 return new Promise<void>((resolve,reject)=>{
  const onAbort=()=>{clearTimeout(timer);signal.removeEventListener('abort',onAbort);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},ms);
  signal.addEventListener('abort',onAbort,{once:true});
 });
}
export async function withActivityLease<T>(key:string,run:()=>Promise<T>,options?:ActivityLeaseOptions):Promise<T>{
 if(!supabaseConfigured())return run();
 const parent=heldActivityLeases?.getStore();
 if(parent?.get(key)?.active)return run();
 const token=randomUUID();
 const waitMs=Math.max(0,Number(options?.waitMs)||0);
 const deadline=waitMs>0?Date.now()+waitMs:0;
 let attempt=0;
 let acquired=await rpc('claim_activity_lease',{p_key:key,p_token:token});
 while(!acquired && deadline>Date.now()){
  options?.signal?.throwIfAborted();
  const remaining=deadline-Date.now();
  if(remaining<=0)break;
  const delay=Math.min(remaining,Math.min(1200,250+attempt*250)+Math.floor(Math.random()*120));
  attempt++;
  await waitBackoff(delay,options?.signal);
  options?.signal?.throwIfAborted();
  acquired=await rpc('claim_activity_lease',{p_key:key,p_token:token});
 }
 if(!acquired){
  const err:any=new Error(options?.busyMessage||'La actividad se está guardando en otro dispositivo. Actualiza antes de intentar de nuevo.');
  err.code=options?.busyCode||'ACTIVITY_BUSY';
  throw err;
 }
 if(!heldActivityLeases){
  try{return await run();}
  finally{await rpc('release_activity_lease',{p_key:key,p_token:token}).catch(()=>{});}
 }
 const lease={active:true},scope=new Map(parent);scope.set(key,lease);
 try{return await heldActivityLeases.run(scope,run);}
 finally{lease.active=false;await rpc('release_activity_lease',{p_key:key,p_token:token}).catch(()=>{});}
}
// A result whose acknowledgement was lost is deliberately not replayed automatically.
export async function durableStep<T>(key:string,run:()=>Promise<T>):Promise<T>{if(!supabaseConfigured())throw new Error('Configura Supabase y aplica la migración 14 para recuperar operaciones.');const token=randomUUID(),claim=await rpc('claim_delivery',{p_key:key,p_token:token});if(claim.state==='done')return claim.result as T;if(claim.state!=='claimed')throw new Error('Esta operación está en curso o su resultado no está confirmado. Revisa el destino antes de repetirla.');try{const result=await run();await rpc('finish_delivery',{p_key:key,p_token:token,p_result:result});return result;}catch(error){await rpc('uncertain_delivery',{p_key:key,p_token:token}).catch(()=>{});throw error;}}
