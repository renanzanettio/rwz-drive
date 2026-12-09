import {db,runInTransaction} from "../../db";
import {HttpError} from "../../middlewares/errorHandler";
import {itemFor,waitForImport,storeResolvedItem} from "./cinema.service";
import {resolveEpisode} from "./source";

interface Entry {owner_id:string;batch:string;video_id:string;provider_id:string;metadata:string;version:string}
export function seasonKey(catalog:string,series:string,season:number) {
  return JSON.stringify([/^tt\d+$/.test(series)?"imdb":catalog,series,season]);
}
export function seasonState(owner:string,batch:string) {
  const rows=db.prepare("SELECT video_id,state,error FROM cinema_season_queue WHERE owner_id=? AND batch=? ORDER BY rowid").all(owner,batch);
  const ready=rows.filter(row=>row.state==="done").length;
  const failures=rows.filter(row=>row.state==="error"||row.state==="cancelled").map(row=>({id:row.video_id,error:row.error}));
  return {total:rows.length,ready,pending:rows.length-ready-failures.length,failures};
}
export function enqueueSeason(owner:string,b:any) {
  if(typeof b.title!=="string"||!b.title.trim()||typeof b.series_id!=="string"||!b.series_id||b.series_id.length>300||
    typeof b.catalog_id!=="string"||b.catalog_id.length>300||!Number.isInteger(b.season)||b.season<0||b.season>99999||
    !Array.isArray(b.episodes)||!b.episodes.length||b.episodes.length>5000)throw new HttpError(400,"Selecione uma temporada válida.");
  if(typeof b.provider_id!=="string"||!db.prepare("SELECT 1 FROM cinema_manifests WHERE owner_id=? AND id=?").get(owner,b.provider_id))throw new HttpError(404,"Fonte não encontrada.");
  const batch=seasonKey(b.catalog_id,b.series_id,b.season);
  runInTransaction(()=>{
    const put=db.prepare(`INSERT INTO cinema_season_queue(owner_id,batch,video_id,provider_id,metadata,version,state) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(owner_id,batch,video_id) DO UPDATE SET state=excluded.state,error='',provider_id=excluded.provider_id,
      metadata=excluded.metadata,version=excluded.version WHERE cinema_season_queue.state IN ('done','error','cancelled')`);
    for(const ep of b.episodes){
      if(!ep||typeof ep.id!=="string"||!ep.id||ep.id.length>300||!Number.isInteger(ep.number)||ep.number<0||ep.number>99999)throw new HttpError(400,"Episódio inválido.");
      const namespace=/^tt\d+(?::|$)/.test(ep.id)?"imdb":b.catalog_id==="cinemeta"?"":b.catalog_id;
      const meta={kind:"series",namespace,video_id:ep.id,title:b.title.slice(0,120),season:b.season,episode:ep.number,episode_title:String(ep.title??"").slice(0,100)};
      const file=db.prepare(`SELECT 1 FROM cinema_imports i JOIN files f ON f.id=i.file_id WHERE i.owner_id=? AND i.media_key=? AND f.deleted_at IS NULL`).get(owner,JSON.stringify([namespace,"series",ep.id]));
      put.run(owner,batch,ep.id,b.provider_id,JSON.stringify(meta),String(b.version??"").slice(0,150),file?"done":"queued");
    }
  });
  kick();return seasonState(owner,batch);
}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
let working=false;
const running=new Map<string,AbortController>();
async function processQueue() {
  const set=db.prepare("UPDATE cinema_season_queue SET state=?,error=? WHERE owner_id=? AND batch=? AND video_id=?");
  for(;;){
    const row=db.prepare("SELECT * FROM cinema_season_queue WHERE state='queued' ORDER BY rowid LIMIT 1").get() as unknown as Entry|undefined;
    if(!row)return;
    const key=[row.owner_id,row.batch,row.video_id];
    set.run("running","",...key);
    const controller=new AbortController();running.set(JSON.stringify(key),controller);
    try{
      const meta=JSON.parse(row.metadata);
      const mediaKey=JSON.stringify([meta.namespace,"series",row.video_id]);
      const existing=db.prepare(`SELECT 1 FROM cinema_imports i JOIN files f ON f.id=i.file_id
        WHERE i.owner_id=? AND i.media_key=? AND f.deleted_at IS NULL`).get(row.owner_id,mediaKey);
      if(existing){set.run("done","",...key);continue;}
      const provider=db.prepare("SELECT url FROM cinema_manifests WHERE id=? AND owner_id=?").get(row.provider_id,row.owner_id);
      if(!provider)throw new HttpError(404,"O manifest foi removido.");
      const source=await resolveEpisode(String(provider.url),row.video_id,row.version,AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]));
      const stored=storeResolvedItem(row.owner_id,meta,source);
      const item=itemFor(row.owner_id,String(stored.id));
      await waitForImport(item,controller.signal);
      set.run("done","",...key);
    }catch(e){
      if(controller.signal.aborted)set.run("cancelled","Cancelado",...key);
      else if(e instanceof HttpError&&e.status===429){set.run("queued","",...key);await sleep(2000);}
      else set.run("error",e instanceof HttpError?e.message:"Não foi possível obter o episódio pelo addon.",...key);
    }finally{running.delete(JSON.stringify(key));}
  }
}
function kick(){if(working)return;working=true;void processQueue().catch(()=>{}).finally(()=>{working=false;if(db.prepare("SELECT 1 FROM cinema_season_queue WHERE state='queued' LIMIT 1").get())setTimeout(kick,500).unref();});}
export function resumeSeasons(){db.exec("UPDATE cinema_season_queue SET state='queued' WHERE state='running'");kick();}

export function editSeasonEntry(owner:string,b:any){
  if(typeof b.batch!=="string"||typeof b.video_id!=="string")throw new HttpError(400,"Episódio inválido.");
  const args=[owner,b.batch,b.video_id];
  if(b.action==="cancel"){
    const controller=running.get(JSON.stringify(args));
    if(controller)controller.abort();
    else db.prepare("UPDATE cinema_season_queue SET state='cancelled',error='Cancelado' WHERE owner_id=? AND batch=? AND video_id=? AND state='queued'").run(...args);
  }else if(b.action==="retry"){
    db.prepare("UPDATE cinema_season_queue SET state='queued',error='' WHERE owner_id=? AND batch=? AND video_id=? AND state IN ('error','cancelled')").run(...args);kick();
  }else if(b.action==="remove"){
    const result=db.prepare("DELETE FROM cinema_season_queue WHERE owner_id=? AND batch=? AND video_id=? AND state<>'running'").run(...args);
    if(!result.changes)throw new HttpError(409,"O download já está em andamento.");
  }else throw new HttpError(400,"Ação inválida.");
}
