import { reconcile, type Draft, type Receipt } from "./core";
type Row = {
  id: string;
  title: string;
  cat?: string;
  kind?: string;
  status?: string;
  agent?: string;
  stage?: string;
  prio?: string;
  next?: string;
  done?: boolean;
  updatedAt?: number;
  approval?: boolean;
  approved?: boolean;
};
export type Snapshot = {
  version: 1;
  at: number;
  routes?: { music: "music" | null; film: "film" | null };
  projects: Row[];
  tasks: Row[];
  inbox: Row[];
  agents: {
    id: string;
    fa: string;
    en: string;
    role: string;
    portrait: string;
    status?: string;
  }[];
};
// Same-origin owner session. No tab polling and no secondary execution store.
export async function exchange(_session:string,draft?:Draft){
 const path='/api/v1/sara'
 async function call(data?:object,key?:string){
   const res=await fetch(path,{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
     headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:data?JSON.stringify(data):undefined})
   if(!res.ok)throw Error(String(res.status))
   return await res.json()
 }
 const state=await call()
 if(!draft)return {version:1,at:Date.now(),projects:state.projects,tasks:state.tasks,inbox:[],agents:[]}
 if(!draft.projectId||!state.projects.some((p:Row)=>p.id===draft.projectId))throw Error('409')
 const projectId=draft.projectId
 const conversation=await call({action:'thread',text:'Milad Command',projectId},'command-thread-'+projectId)
 const item=await call({projectId,threadId:conversation.threadId,route:'local',action:'task',text:draft.title,
  ...(draft.attachments.length?{attachments:draft.attachments}:{}),notes:draft.body,category:draft.kind,priority:draft.priority==='Normal'?'normal':draft.priority==='High'?'high':'urgent',
  dueDate:draft.dueAt?.slice(0,10)||null},'command-'+draft.operationId)
 const receipt:Receipt={operationId:draft.operationId,serverId:item.taskId,revision:String(item.receipt.revision)}
 if(reconcile(draft,receipt)!=='acknowledged')throw Error('409')
 return receipt
}
