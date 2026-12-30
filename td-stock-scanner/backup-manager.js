(function(){
"use strict";
const DB_NAME="tdss-market-candles-v1";
const DB_STORE="daily";
const EXCLUDED_KEY=/(session|access.?token|refresh.?token|secret|authorization|auth.?code)/i;
function status(message,error){const node=document.getElementById("tdBackupStatus");if(node){node.textContent=message;node.style.color=error?"#ff8b8b":"";}}
function openDb(){return new Promise((resolve,reject)=>{if(!window.indexedDB)return resolve(null);const req=indexedDB.open(DB_NAME);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error("Local candle database open failed"));req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(DB_STORE))db.createObjectStore(DB_STORE,{keyPath:"symbol"});};});}
async function readCandleRows(){const db=await openDb();if(!db)return [];try{if(!db.objectStoreNames.contains(DB_STORE))return [];return await new Promise((resolve,reject)=>{const tx=db.transaction(DB_STORE,"readonly"),req=tx.objectStore(DB_STORE).getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error||new Error("Candle backup read failed"));});}finally{db.close();}}
async function writeCandleRows(rows){if(!Array.isArray(rows)||!rows.length)return 0;const db=await openDb();if(!db)return 0;try{if(!db.objectStoreNames.contains(DB_STORE))throw new Error("Candle cache store is unavailable");await new Promise((resolve,reject)=>{const tx=db.transaction(DB_STORE,"readwrite"),store=tx.objectStore(DB_STORE);rows.forEach(row=>{if(row&&row.symbol)store.put(row);});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error("Candle restore failed"));tx.onabort=()=>reject(tx.error||new Error("Candle restore was cancelled"));});return rows.length;}finally{db.close();}}
async function exportBackup(){
 status("Preparing complete app backup…");
 const local={};
 for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key||EXCLUDED_KEY.test(key))continue;try{local[key]=localStorage.getItem(key);}catch(e){}}
 const candles=await readCandleRows();
 const backup={format:"TD_STOCK_SCANNER_BACKUP",version:1,createdAt:new Date().toISOString(),appId:"com.td.stockscanner",localStorage:local,indexedDb:{[DB_NAME]:{[DB_STORE]:candles}},security:{brokerSessionsIncluded:false}};
 const blob=new Blob([JSON.stringify(backup)],{type:"application/json"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="TD-Stock-Scanner-Backup-"+new Date().toISOString().slice(0,10)+".json";
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
 status("Backup exported: "+Object.keys(local).length+" saved settings/data items and "+candles.length+" cached candle records. Broker sessions are excluded.");
}
async function restoreBackup(file){
 if(!file)throw new Error("Select a TD backup JSON file.");
 const backup=JSON.parse(await file.text());
 if(!backup||backup.format!=="TD_STOCK_SCANNER_BACKUP"||backup.version!==1||!backup.localStorage)throw new Error("This is not a supported TD Stock Scanner backup.");
 const entries=Object.entries(backup.localStorage);
 if(entries.length>20000)throw new Error("Backup contains too many entries.");
 if(!confirm("Restore this TD backup? Existing saved app data with matching keys will be replaced. Broker login sessions will not be restored."))return;
 let restored=0;
 for(const [key,value] of entries){if(EXCLUDED_KEY.test(key)||typeof value!=="string")continue;localStorage.setItem(key,value);restored++;}
 const rows=backup.indexedDb&&backup.indexedDb[DB_NAME]&&backup.indexedDb[DB_NAME][DB_STORE]||[];
 const candleCount=await writeCandleRows(rows);
 status("Restore complete: "+restored+" app data items and "+candleCount+" cached candle records restored. Please reconnect your broker.");
 alert("TD backup restored. App reload ho raha hai. Broker ko security ke liye dobara connect karna hoga.");
 location.reload();
}
document.addEventListener("click",event=>{
 if(event.target.closest("#tdExportFullBackup"))exportBackup().catch(e=>{status(e.message||"Backup export failed.",true);alert(e.message||"Backup export failed.");});
 if(event.target.closest("#tdChooseRestoreBackup"))document.getElementById("tdRestoreBackupFile")?.click();
});
document.addEventListener("change",event=>{
 if(event.target&&event.target.id==="tdRestoreBackupFile"&&event.target.files&&event.target.files[0]){
  restoreBackup(event.target.files[0]).catch(e=>{status(e.message||"Backup restore failed.",true);alert(e.message||"Backup restore failed.");});
  event.target.value="";
 }
});
})();