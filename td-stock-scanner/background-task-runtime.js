/* TD durable background scan task registry.
 * Small task metadata is stored in origin-scoped localStorage so the Android
 * foreground WebView can recover work after the visible WebView is paused.
 * Scanner engines must checkpoint their own progress through this API.
 */
(function(root){
 "use strict";
 const KEY="tdss_background_scan_tasks_v1";
 const LEASE_MS=45000;
 const now=()=>Date.now();
 const safeParse=value=>{try{return JSON.parse(value)||{};}catch(_){return {};}};
 function read(){try{const value=safeParse(root.localStorage.getItem(KEY));if(!value||typeof value!=="object"||Array.isArray(value))return {version:1,tasks:{}};return {version:1,tasks:value.tasks&&typeof value.tasks==="object"&&!Array.isArray(value.tasks)?value.tasks:{}};}catch(_){return {version:1,tasks:{}};}}
 function write(db){
  const storage=root.localStorage;
  const persist=()=>{try{storage.setItem(KEY,JSON.stringify(db));return true;}catch(error){return false;}};
  if(persist())return true;
  // Large Upstox instrument/candle caches can leave localStorage close to its
  // quota. Completed task records are disposable; remove the oldest terminal
  // records and retry before failing a new scan.
  const terminal=Object.values(db.tasks||{}).filter(task=>task&&task.state!=="running")
   .sort((a,b)=>(a.updatedAt||0)-(b.updatedAt||0));
  for(const task of terminal){
   delete db.tasks[task.id];
   if(persist())return true;
  }
  // Reclaim only rebuildable scanner caches when the WebView quota is full.
  // Upstox daily candles are authoritative in IndexedDB; intraday history is
  // fetched again on demand. A completed positional checkpoint is also
  // disposable because the published result is stored separately.
  try{
   const disposable=[];
   for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(key&&(key.startsWith("tdss_52week_candles_upstox_v1_")||key.startsWith("tdss_intraday_history_v1_")||key.startsWith("tdss_opening_history_")||key.startsWith("tdss_opening_trend_")||key==="tdss_52week_shortlist_500_v1"||key==="tdss_market_scan_v1"))disposable.push(key);
   }
   for(const key of disposable)storage.removeItem(key);
   const positionalKey="tdss_positional_fyers_checkpoint_v2";
   const positional= safeParse(storage.getItem(positionalKey));
   if(positional&&positional.status==="complete")storage.removeItem(positionalKey);
  }catch(_){}
  if(persist())return true;
  return false;
 }
 function cleanId(value){return String(value||"").replace(/[^a-z0-9_-]/gi,"").slice(0,64);}
 function get(id){const db=read();return db.tasks[cleanId(id)]||null;}
 function list(){const db=read();return Object.values(db.tasks).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));}
 function save(task){const db=read();db.version=1;db.tasks[task.id]=task;return write(db);}
 function begin(id,provider,payload){
  id=cleanId(id);if(!id)throw new Error("A scanner task id is required.");
  const previous=get(id);
  const task={id,provider:String(provider||"FYERS").toUpperCase(),payload:payload||{},checkpoint:previous&&previous.state==="running"?previous.checkpoint:null,state:"running",owner:"foreground",leaseUntil:now()+LEASE_MS,createdAt:previous&&previous.createdAt||now(),updatedAt:now(),error:null};
  if(!save(task))throw new Error("Could not persist background scan task.");
  return task;
 }
 function checkpoint(id,patch){
  const task=get(id);if(!task)return null;
  task.checkpoint=Object.assign({},task.checkpoint||{},patch||{});
  task.updatedAt=now();task.leaseUntil=now()+LEASE_MS;save(task);return task;
 }
 function claim(id,owner){
  const task=get(id);if(!task||task.state!=="running")return null;
  if(task.owner&&task.owner!==owner&&Number(task.leaseUntil)>now())return null;
  task.owner=String(owner||"background");task.leaseUntil=now()+LEASE_MS;task.updatedAt=now();save(task);return task;
 }
 function heartbeat(id,owner){
  const task=get(id);if(!task||task.state!=="running"||task.owner!==owner)return false;
  task.leaseUntil=now()+LEASE_MS;task.updatedAt=now();return save(task);
 }
 function finish(id,state,error){
  const task=get(id);if(!task)return null;
  task.state=state==="failed"?"failed":"complete";task.error=error?String(error.message||error):null;task.leaseUntil=0;task.updatedAt=now();save(task);return task;
 }
 function release(id,owner){
  const task=get(id);if(!task||task.owner!==owner)return false;
  task.owner=null;task.leaseUntil=0;task.updatedAt=now();return save(task);
 }
 function pending(){return list().filter(task=>task.state==="running"&&(!task.leaseUntil||task.leaseUntil<=now()));}
 root.TDBackgroundTasks=Object.freeze({begin,get,list,checkpoint,claim,heartbeat,finish,release,pending,leaseMs:LEASE_MS});
})(typeof window!=="undefined"?window:globalThis);
