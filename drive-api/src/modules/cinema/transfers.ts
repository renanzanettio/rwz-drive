import {db} from "../../db";
import {uuid} from "../../utils/uuid";
import {HttpError} from "../../middlewares/errorHandler";
import {filePath} from "../../services/storage.service";
import {displayName,itemFor,waitForImport,status} from "./cinema.service";
import {rmSync} from "node:fs";

type Job={id:string;owner_id:string;kind:string;target:string;source_id:string;title:string;state:string;error:string;updated:number};
const running=new Map<string,AbortController>();
const reports=new Map<string,{bytes:number;total:number|null}>();
function setState(id:string,state:string,error=""){db.prepare("UPDATE transfer_jobs SET state=?,error=?,updated=? WHERE id=?").run(state,error,Date.now(),id);}
export function enqueueVideo(owner:string,id:string,seriesId?:unknown){
  const item=itemFor(owner,id);
  const existing=db.prepare("SELECT id,state FROM transfer_jobs WHERE owner_id=? AND kind='cinema' AND target='drive' AND source_id=?").get(owner,id);
  const busy=existing && ["running","queued"].includes(String(existing.state));
  if(!busy && !(existing?.state==="done" && status(item).status==="done")){
    const [namespace,,video]=JSON.parse(item.media_key);
    const series=typeof seriesId==="string"&&seriesId.length<=300?seriesId:(/^tt[0-9]+:/.test(video)?video.split(":")[0]:null);
    const grouped=item.kind==="series";
    const key=grouped?JSON.stringify(series?[namespace,series]:["title",item.title]):null;
    db.prepare(`INSERT INTO transfer_jobs(id,owner_id,kind,target,source_id,title,updated,series_key,series_name,season_number,episode_number)
      VALUES(?,?,'cinema','drive',?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET state='queued',error='',updated=excluded.updated,series_key=excluded.series_key,
        series_name=excluded.series_name,season_number=excluded.season_number,episode_number=excluded.episode_number`)
      .run(existing?.id??uuid(),owner,id,displayName(item),Date.now(),key,grouped?item.title:null,grouped?item.season:null,grouped?item.episode:null);
    kick();
  }
  const state=status(item);
  return state.status==="idle"||state.status==="error"?{status:"downloading",bytes:0,total:null}:state;
}
export function singleStatus(owner:string,id:string){
  const state=status(itemFor(owner,id));
  if(state.status==="done")return state;
  const row=db.prepare("SELECT state,error FROM transfer_jobs WHERE owner_id=? AND source_id=? AND kind='cinema'").get(owner,id);
  if(row?.state==="queued")return {status:"downloading",bytes:0,total:null};
  if(row?.state==="cancelled")return {status:"idle"};
  if(row?.state==="error")return {status:"error",error:row.error};
  return state;
}
let working=false;
async function drain(){
  for(;;){
    const job=db.prepare("SELECT * FROM transfer_jobs WHERE kind='cinema' AND state='queued' ORDER BY updated,rowid LIMIT 1").get() as unknown as Job|undefined;
    if(!job)return;
    setState(job.id,"running");
    const controller=new AbortController();running.set(job.id,controller);
    try{await waitForImport(itemFor(job.owner_id,job.source_id),controller.signal,state=>reports.set(job.id,state));setState(job.id,"done");}
    catch(e){if(controller.signal.aborted)setState(job.id,"cancelled");else setState(job.id,"error",e instanceof HttpError?e.message:"Transferência interrompida. Tente novamente.");}
    finally{reports.delete(job.id);running.delete(job.id);}
  }
}
function kick(){if(working)return;working=true;void drain().catch(console.error).finally(()=>{working=false;if(db.prepare("SELECT 1 FROM transfer_jobs WHERE kind='cinema' AND state='queued' LIMIT 1").get())setTimeout(kick,100).unref();});}
export function resumeTransfers(){db.exec("UPDATE transfer_jobs SET state='queued' WHERE kind='cinema' AND state='running'");kick();}
export function clearExpiredAudio(){
  const rows=db.prepare("SELECT id,owner_id FROM transfer_jobs WHERE target='cache' AND state='done' AND updated<?").all(Date.now()-86400000);
  for(const r of rows){rmSync(filePath(String(r.owner_id),String(r.id)),{force:true});db.prepare("DELETE FROM transfer_jobs WHERE id=?").run(r.id);}
}
export function listTransfers(owner:string){
  const jobs=db.prepare("SELECT id,title,state,error,updated,series_key,series_name,season_number,episode_number FROM transfer_jobs WHERE kind='cinema' AND owner_id=? ORDER BY updated DESC").all(owner)
    .map(j=>({...j,...reports.get(String(j.id))}));
  const seasons=db.prepare("SELECT batch,video_id,metadata,state,error FROM cinema_season_queue WHERE owner_id=? ORDER BY rowid DESC").all(owner).map(r=>{
    const m=JSON.parse(String(r.metadata));
    const [catalog,series]=JSON.parse(String(r.batch));
    return {batch:r.batch,video_id:r.video_id,title:m.episode_title||"Episódio "+m.episode,series_key:JSON.stringify([catalog,series]),
      series_name:m.title,season_number:m.season,episode_number:m.episode,state:r.state,error:r.error};
  });
  return {jobs,seasons};
}
export function editTransfer(owner:string,id:string,action:unknown){
  const job=db.prepare("SELECT * FROM transfer_jobs WHERE kind='cinema' AND owner_id=? AND id=?").get(owner,id) as unknown as Job|undefined;
  if(!job)throw new HttpError(404,"Download inexistente.");
  if(action==="cancel"&&["queued","running"].includes(job.state)){
    const controller=running.get(id);if(controller)controller.abort();else setState(id,"cancelled");
  }else if(action==="retry"&&["error","cancelled"].includes(job.state)){setState(id,"queued");kick();}
  else if(action==="remove"&&job.state!=="running"){
    if(job.target==="cache")rmSync(filePath(owner,id),{force:true});
    db.prepare("DELETE FROM transfer_jobs WHERE id=?").run(id);
  }else throw new HttpError(409,"O estado do download mudou. Atualize a lista.");
}
