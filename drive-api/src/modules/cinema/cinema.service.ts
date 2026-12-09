import fs from "node:fs";
import fsp from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { fromFile } from "file-type";
import { db } from "../../db";
import { env } from "../../config/env";
import { uuid } from "../../utils/uuid";
import { HttpError } from "../../middlewares/errorHandler";
import { ensureUserDir,filePath,getQuotaBytes,getUsedBytes } from "../../services/storage.service";
import { finalizeUpload } from "../files/files.service";
import { ensureMediaFolders,getMediaCatalog } from "../media/media.service";
import { findOrCreateSubfolder } from "../folders/folders.service";
import type {Request,Response} from "express";
import { openVideo,parseSource,relayVideo,resolveEpisode } from "./source";

export interface CinemaItem {id:string;owner_id:string;media_key:string;source:string;title:string;kind:"movie"|"series";season:number;episode:number;episode_title:string}
function clean(value:unknown,limit:number) {
  return typeof value==="string"?value.replace(/[\\/:*?"<>|\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,limit):"";
}
export function itemFor(owner:string,id:string) {
  const row=db.prepare("SELECT * FROM cinema_items WHERE owner_id=? AND id=?").get(owner,id) as unknown as CinemaItem|undefined;
  if(!row)throw new HttpError(404,"Selecione a fonte de vídeo novamente.");
  return row;
}
export function registerItem(owner:string,body:any) {
  return storeResolvedItem(owner,body,JSON.stringify(parseSource(body.stream)));
}
export function storeResolvedItem(owner:string,body:any,rawSource:string) {
  const kind=body.kind, title=clean(body.title,120);
  if(!["movie","series"].includes(kind)||!title||typeof body.video_id!=="string"||!body.video_id||body.video_id.length>300)
    throw new HttpError(400,"Selecione um filme ou episódio.");
  for(const n of [body.season??0,body.episode??0])if(!Number.isInteger(n)||n<0||n>99999)throw new HttpError(400,"Número de episódio inválido.");
  const key=JSON.stringify([body.namespace||"",kind,body.video_id]);
  if(key.length>600)throw new HttpError(400,"Identificador inválido.");
  const row=db.prepare(`INSERT INTO cinema_items(id,owner_id,media_key,source,title,kind,season,episode,episode_title,used_at)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,media_key,source) DO UPDATE SET used_at=excluded.used_at RETURNING id`)
    .get(uuid(),owner,key,rawSource,title,kind,body.season??0,body.episode??0,clean(body.episode_title,75),Date.now())!;
  return {id:row.id};
}
export const displayName=(item:CinemaItem)=>item.kind==="movie"?item.title:
  item.title+" - S"+String(item.season).padStart(2,"0")+"E"+String(item.episode).padStart(2,"0")+(item.episode_title?" - "+item.episode_title:"");
type Job={status:"downloading"|"done"|"error";bytes:number;total:number|null;file_id?:string;error?:string};
const jobs=new Map<string,Job>();
function jobKey(item:CinemaItem){return JSON.stringify([item.owner_id,item.media_key]);}
export function status(item:CinemaItem):Job|{status:"idle"} {
  const file=db.prepare(`SELECT f.id FROM cinema_imports i JOIN files f ON f.id=i.file_id
    WHERE i.owner_id=? AND i.media_key=? AND f.deleted_at IS NULL`).get(item.owner_id,item.media_key);
  if(file)return {status:"done",file_id:String(file.id),bytes:0,total:null};
  return jobs.get(jobKey(item))??{status:"idle"};
}
function destination(item:CinemaItem) {
  ensureMediaFolders(item.owner_id);
  const roots=getMediaCatalog(item.owner_id).roots;
  if(item.kind==="movie")return roots.movies[0].id;
  const show=findOrCreateSubfolder(item.owner_id,roots.series[0].id,item.title);
  return findOrCreateSubfolder(item.owner_id,show,"Temporada "+item.season);
}
const reserved=new Map<string,number>();
async function download(item:CinemaItem,job:Job) {
  const owner=item.owner_id,id=uuid(),path=filePath(owner,id),abort=new AbortController();
  let committed=false,held=0;
  try {
    db.prepare("INSERT INTO cinema_pending VALUES(?,?,?)").run(id,owner,item.media_key);
    await ensureUserDir(owner);
    const source=await openVideo(item.source,abort.signal);
    if(source.statusCode!==200){source.destroy();throw new HttpError(502,"A fonte não entregou o arquivo completo.");}
    const length=Number(source.headers["content-length"]);
    job.total=Number.isSafeInteger(length)&&length>0?length:null;
    const capacity=()=>getQuotaBytes(owner)-getUsedBytes(owner)-(reserved.get(owner)??0);
    if(job.total && (job.total>env.uploadMaxFileSizeBytes || job.total>capacity())){source.destroy();throw new HttpError(413,"O vídeo excede o limite de arquivo ou a cota disponível.");}
    function reserve(bytes:number) {
      if(bytes>capacity())throw new HttpError(413,"Cota de armazenamento excedida.");
      held+=bytes;reserved.set(owner,(reserved.get(owner)??0)+bytes);
    }
    if(job.total)reserve(job.total);
    const meter=new Transform({transform(chunk,_encoding,cb){
      if(job.bytes+chunk.length>env.uploadMaxFileSizeBytes )return cb(new HttpError(413,"Espaço insuficiente ou limite de arquivo excedido."));
      const extra=job.bytes+chunk.length-held;
      if(extra>0){try{reserve(Math.max(extra,Math.min(1048576,capacity())));}catch(err){return cb(err as Error);}}
      job.bytes+=chunk.length;cb(null,chunk);
    }});
    await pipeline(source,meter,fs.createWriteStream(path,{flags:"wx"}));
    const media=await fromFile(path);
    if(!media?.mime.startsWith("video/"))throw new HttpError(415,"O conteúdo recebido não é um arquivo de vídeo reconhecido.");
    const file=await finalizeUpload({ownerId:owner,folderId:destination(item),originalName:displayName(item)+"."+media.ext,
      storageName:id,sizeBytes:job.bytes,declaredMimeType:media.mime});
    committed=true;
    db.prepare("INSERT INTO cinema_imports VALUES(?,?,?) ON CONFLICT(owner_id,media_key) DO UPDATE SET file_id=excluded.file_id").run(owner,item.media_key,file.id);
    job.status="done";job.file_id=file.id;
  } catch(err) {job.status="error";job.error=err instanceof HttpError?err.message:"Download interrompido. Tente novamente.";}
  finally {
    abort.abort();reserved.set(owner,(reserved.get(owner)??0)-held);
    if(!reserved.get(owner))reserved.delete(owner);
    if(!committed)await fsp.rm(path,{force:true});
    db.prepare("DELETE FROM cinema_pending WHERE id=?").run(id);
    const key=jobKey(item);
    if(job.status==="done")jobs.delete(key);
    else setTimeout(()=>{if(jobs.get(key)===job)jobs.delete(key);},3600000).unref();
  }
}
export function startImport(item:CinemaItem) {
  const previous=status(item);
  if(previous.status==="done"||previous.status==="downloading")return previous;
  const running=[...jobs.values()].filter(j=>j.status==="downloading");
  if(running.length>=8)throw new HttpError(429,"Há downloads em andamento. Tente novamente em instantes.");
  const job:Job={status:"downloading",bytes:0,total:null};
  jobs.set(jobKey(item),job);void download(item,job).catch(()=>{job.status="error";job.error="Falha ao concluir o download.";});
  return job;
}
export function recoverImports(){
  for(const row of db.prepare("SELECT * FROM cinema_pending").all()){
    if(db.prepare("SELECT 1 FROM files WHERE id=? AND owner_id=?").get(row.id,row.owner_id)){
      db.prepare("INSERT INTO cinema_imports VALUES(?,?,?) ON CONFLICT(owner_id,media_key) DO UPDATE SET file_id=excluded.file_id").run(row.owner_id,row.media_key,row.id);
    } else fs.rmSync(filePath(String(row.owner_id),String(row.id)),{force:true});
    db.prepare("DELETE FROM cinema_pending WHERE id=?").run(row.id);
  }
}
export function sweepCinema(){
  db.prepare(`DELETE FROM cinema_items WHERE used_at<? AND NOT EXISTS (SELECT 1 FROM tv_online_episodes WHERE item_id=cinema_items.id) AND NOT EXISTS
    (SELECT 1 FROM watch_jams WHERE cinema_id=cinema_items.id AND closed_at IS NULL AND expires_at>?)`).run(Date.now()-7*86400000,Date.now());
}

export async function relayItem(owner:string,id:string,req:Request,res:Response) {
  const item=itemFor(owner,id);
  try {await relayVideo(item.source,req,res);}
  catch(error){
    if(res.destroyed || res.headersSent || !("url" in JSON.parse(item.source)))throw error;
    const link=db.prepare(`SELECT e.video_id,e.version_name,m.url FROM tv_online_episodes e JOIN tv_online_shows s ON s.id=e.show_id
      JOIN cinema_manifests m ON m.id=s.provider_id WHERE e.item_id=? AND s.owner_id=?`).get(id,owner);
    if(!link)throw error;
    const abort=new AbortController(),stop=()=>abort.abort(),timer=setTimeout(stop,15000);
    res.once("close",stop);
    try{
      const fresh=await resolveEpisode(String(link.url),String(link.video_id),String(link.version_name),abort.signal);
      if(fresh===item.source)throw error;
      db.prepare("UPDATE cinema_items SET source=?,used_at=? WHERE id=? AND owner_id=?").run(fresh,Date.now(),id,owner);
      await relayVideo(fresh,req,res);
    }finally{clearTimeout(timer);res.off("close",stop);}
  }
}
