// Local, opt-in booking draft. Files are Blobs in IndexedDB, not base64 localStorage.
export const REQUEST_MEDIA_BUCKET = "service-request-media";
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MEDIA_EXTENSIONS: Record<string,string> = {
 "image/jpeg":"jpg","image/png":"png","image/webp":"webp",
 "audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a","audio/mpeg":"mp3","audio/wav":"wav","audio/aac":"aac","audio/x-m4a":"m4a"
};
export interface DraftAttachment {
 id:string; kind:"photo"|"audio"; mime:string; blob:Blob;
}
export interface RequestDraft<T = unknown> {
 ownerId:string; draftId:string; provider:T; equipmentId:string | null;
 description:string; preferred:string; preferredIso?:string|null; manual:boolean; address:string;
 gps:{lat:number;lng:number}|null; attachments:DraftAttachment[];
 consent:boolean; pending:boolean; updatedAt:number;
}
export const newDraftId = () => crypto.randomUUID();
export const normalizedMime = (type:string) => type.toLowerCase().split(";")[0];
export function toAttachment(blob: Blob, kind:DraftAttachment["kind"]):DraftAttachment{
 const mime=normalizedMime(blob.type);
 if(!MEDIA_EXTENSIONS[mime]||!mime.startsWith(kind==="photo"?"image/":"audio/")) throw new Error("Unsupported file format");
 if(!blob.size||blob.size>MAX_ATTACHMENT_BYTES) throw new Error("File must be up to 5 MiB");
 return {id:newDraftId(),kind,mime,blob};
}
export function objectPath(draft:Pick<RequestDraft,"ownerId"|"draftId">, a:DraftAttachment){
 const ext=MEDIA_EXTENSIONS[a.mime];
 if(!ext)throw new Error("Unsupported file format");
 return `${draft.ownerId}/${draft.draftId}/${a.id}.${ext}`;
}
const DB="prolocal-booking-drafts-v1", STORE="drafts";
const TTL=7*24*60*60*1000;
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==="undefined"){reject(new Error("Offline draft storage unavailable"));return;}
  const r=indexedDB.open(DB,1);
  r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"ownerId"});};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error||new Error("Opening draft storage failed"));
 });
}
async function transaction<T>(mode:IDBTransactionMode, run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
 const db=await openDb();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=db.transaction(STORE,mode);let req:IDBRequest<T>;
  tx.oncomplete=()=>resolve(req.result);
  tx.onerror=()=>reject(tx.error||new Error("Draft storage failed"));
  tx.onabort=()=>reject(tx.error||new Error("Draft storage failed"));
  req=run(tx.objectStore(STORE));
 });}finally{db.close();}
}
export async function readRequestDraft<T>(ownerId:string):Promise<RequestDraft<T>|null>{
 const draft=await transaction("readonly",s=>s.get(ownerId)) as RequestDraft<T>|undefined;
 if(!draft||draft.ownerId!==ownerId)return null;
 // A pending retry key is retained until the result is resolved; never silently
 // create a second request on expiry. Ordinary unsent drafts expire in 7 days.
 if(!draft.pending&&Date.now()-draft.updatedAt>TTL){await removeRequestDraft(ownerId,draft.draftId);return null;}
 return draft;
}
// An IndexedDB read/write lock prevents another tab overwriting an ambiguous
// submission with a different draft. Removing a pending submission requires its
// matching ID and actual confirmation from the server.
async function mutate(ownerId:string, update:(old:RequestDraft|undefined,store:IDBObjectStore)=>void):Promise<void>{
 const db=await openDb();
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(STORE,"readwrite"), store=tx.objectStore(STORE);let reason:unknown;
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(reason||tx.error||new Error("Draft storage failed"));
  tx.onabort=()=>reject(reason||tx.error||new Error("Draft storage failed"));
  const get=store.get(ownerId);
  get.onsuccess=()=>{try{update(get.result as RequestDraft|undefined,store);}catch(e){reason=e;tx.abort();}};
 });}finally{db.close();}
}
export async function writeRequestDraft(draft:RequestDraft):Promise<void>{
 await mutate(draft.ownerId,(old,store)=>{
  if(old&&old.draftId!==draft.draftId)throw new Error("Another draft is already saved");
  store.put({...draft,updatedAt:Date.now()});
 });
}
export async function removeRequestDraft(ownerId:string,draftId:string,confirmed=false):Promise<void>{
 await mutate(ownerId,(old,store)=>{
  if(!old)return;if(old.draftId!==draftId)throw new Error("Another draft is already saved");
  if(old.pending&&!confirmed)throw new Error("Request confirmation is pending");
  store.delete(ownerId);
 });
}
