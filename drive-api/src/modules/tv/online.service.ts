import {resolveEpisode,openVideo} from "../cinema/source";
import {db,runInTransaction} from "../../db";
import {uuid} from "../../utils/uuid";
import {HttpError} from "../../middlewares/errorHandler";
import {itemFor} from "../cinema/cinema.service";

function field(value:unknown,max:number) {
  if(typeof value!=="string"||!value.trim()||value.length>max)throw new HttpError(400,"Identificador de série inválido.");
  return value.trim();
}
export function prepareShow(owner:string,body:any) {
  const series=field(body.series_id,300),catalog=field(body.catalog_id,300),provider=field(body.provider_id,100),name=field(body.name,200);
  if(!db.prepare("SELECT id FROM cinema_manifests WHERE owner_id=? AND id=?").get(owner,provider))throw new HttpError(404,"Fonte do Cinema não encontrada.");
  const row=db.prepare(`INSERT INTO tv_online_shows VALUES(?,?,?,?,?,?) ON CONFLICT(owner_id,provider_id,catalog_id,series_id) DO UPDATE SET name=excluded.name RETURNING id`)
    .get(uuid(),owner,provider,catalog,series,name)!;
  const episodes=db.prepare("SELECT video_id FROM tv_online_episodes WHERE show_id=?").all(row.id);
  return {id:row.id,prepared:episodes.map(e=>e.video_id)};
}
export function addEpisode(owner:string,showId:string,body:any) {
  const duration=body.duration_seconds;
  if(typeof duration!=="number"||!Number.isFinite(duration)||duration<=0||duration>86400)throw new HttpError(400,"Duração do episódio inválida.");
  const show=db.prepare("SELECT id FROM tv_online_shows WHERE id=? AND owner_id=?").get(showId,owner);
  if(!show)throw new HttpError(404,"Série não encontrada.");
  const item=itemFor(owner,field(body.item_id,100)),video=field(body.video_id,300);
  if(item.kind!=="series"||JSON.parse(item.media_key)[2]!==video)throw new HttpError(400,"Este vídeo não corresponde ao episódio.");
  return runInTransaction(()=>{
    const previous=db.prepare("SELECT item_id FROM tv_online_episodes WHERE show_id=? AND video_id=?").get(showId,video);
    const id=previous?.item_id??uuid();
    if(previous) {
      db.prepare("UPDATE cinema_items SET source=?,used_at=? WHERE id=?").run(item.source,Date.now(),id);
    } else {
      db.prepare(`INSERT INTO cinema_items(id,owner_id,media_key,source,title,kind,season,episode,episode_title,used_at)
        VALUES(?,?,?,?,?,'series',?,?,?,?)`).run(id,owner,JSON.stringify(["tv",showId,video]),item.source,item.title,item.season,item.episode,item.episode_title,Date.now());
    }
    db.prepare(`INSERT INTO tv_online_episodes VALUES(?,?,?,?,?) ON CONFLICT(show_id,video_id) DO UPDATE SET duration_ms=excluded.duration_ms,version_name=excluded.version_name`)
      .run(showId,video,id,String(body.version_name??"").slice(0,150),Math.max(1,Math.round(duration*1000)));
    return {ok:true};
  });
}
export function onlineShows(owner:string) {
  return db.prepare(`SELECT s.id,s.name,m.name provider,count(*) episodes FROM tv_online_shows s
    JOIN cinema_manifests m ON m.id=s.provider_id JOIN tv_online_episodes e ON e.show_id=s.id
    WHERE s.owner_id=? GROUP BY s.id ORDER BY s.name`).all(owner);
}
export function onlinePrograms(owner:string,show:string) {
  return db.prepare(`SELECT i.id file_id, i.episode_title, i.season,i.episode,s.name show,e.duration_ms
    FROM tv_online_shows s JOIN tv_online_episodes e ON e.show_id=s.id JOIN cinema_items i ON i.id=e.item_id
    WHERE s.owner_id=? AND s.id=? ORDER BY i.season,i.episode,e.video_id`).all(owner,show)
    .map(row=>({file_id:String(row.file_id),show:String(row.show),duration_ms:Number(row.duration_ms),external:true,
      title:"T"+row.season+" · E"+row.episode+(row.episode_title?" · "+row.episode_title:"")}));
}

export function playbackSource(owner:string,item:string){
  return db.prepare(`SELECT e.show_id,e.video_id,e.version_name,m.url,m.id provider,
    c.provider_id choice,r.source cached
    FROM tv_online_episodes e JOIN tv_online_shows s ON s.id=e.show_id
    LEFT JOIN tv_source_choices c ON c.show_id=s.id
    JOIN cinema_manifests m ON m.id=coalesce(c.provider_id,s.provider_id) AND m.owner_id=s.owner_id
    LEFT JOIN tv_resolved_sources r ON r.item_id=e.item_id AND r.provider_id=m.id
    WHERE e.item_id=? AND s.owner_id=?`).get(item,owner);
}
export async function changeSource(owner:string,item:string,provider:string){
  const from=playbackSource(owner,item);
  const manifest=db.prepare("SELECT url FROM cinema_manifests WHERE id=? AND owner_id=?").get(provider,owner);
  if(!from||!manifest)throw new HttpError(404,"Série ou manifest indisponível.");
  const source=await resolveEpisode(String(manifest.url),String(from.video_id),String(from.version_name),AbortSignal.timeout(20000));
  const probe=await openVideo(source,AbortSignal.timeout(15000),"bytes=0-1");
  probe.destroy();
  if(probe.statusCode!==200&&probe.statusCode!==206)throw new HttpError(502,"O novo manifest não entregou o episódio.");
  runInTransaction(()=>{
    db.prepare("INSERT OR REPLACE INTO tv_source_choices VALUES(?,?)").run(from.show_id,provider);
    db.prepare("INSERT OR REPLACE INTO tv_resolved_sources VALUES(?,?,?)").run(item,provider,source);
  });
}
