import {db} from "../../db";
import {uuid} from "../../utils/uuid";
import {HttpError} from "../../middlewares/errorHandler";
import {itemFor} from "./cinema.service";

const titleKey=(catalog:string,kind:string,id:string)=>JSON.stringify([/^tt\d+$/.test(id)?"imdb":catalog,kind,id]);
export function history(owner:string,catalog:string,kind:string,id:string) {
  return db.prepare("SELECT video_id,position,duration,finished,updated_at FROM cinema_history WHERE owner_id=? AND title_key=? AND updated_at>0 ORDER BY updated_at DESC").all(owner,titleKey(catalog,kind,id));
}
export function recent(owner:string) {
  return db.prepare(`SELECT title,title_id,kind,catalog_id,provider_id,position,season,episode,finished FROM (
    SELECT *,row_number() OVER (PARTITION BY title_key ORDER BY updated_at DESC) AS rank
    FROM cinema_history WHERE owner_id=? AND updated_at>0
  ) WHERE rank=1 AND (finished=0 OR kind='series') ORDER BY updated_at DESC LIMIT 24`).all(owner);
}
export function begin(owner:string,id:string,body:any) {
  const item=itemFor(owner,id);
  const tv=db.prepare(`SELECT s.series_id title_id,s.catalog_id,s.provider_id,e.video_id FROM tv_online_episodes e
    JOIN tv_online_shows s ON s.id=e.show_id WHERE e.item_id=? AND s.owner_id=?`).get(id,owner);
  const catalog=String(tv?.catalog_id??body.catalog_id??"cinemeta"),title=String(tv?.title_id??body.title_id??""),
    provider=String(tv?.provider_id??body.provider_id??""), video=String(tv?.video_id??JSON.parse(item.media_key)[2]);
  if(!title||title.length>300||catalog.length>300||provider.length>100)throw new HttpError(400,"Título inválido.");
  const mediaKey=JSON.stringify([/^tt\d+(?::|$)/.test(video)?"imdb":catalog,item.kind,video]);
  const row=db.prepare(`INSERT INTO cinema_history(owner_id,media_key,title_key,title,kind,title_id,video_id,catalog_id,provider_id,season,episode,session)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,media_key) DO UPDATE SET session=excluded.session,sequence=0,
    catalog_id=excluded.catalog_id,provider_id=excluded.provider_id RETURNING session,position,duration,finished`)
    .get(owner,mediaKey,titleKey(catalog,item.kind,title),item.title,item.kind,title,video,catalog,provider,item.season,item.episode,uuid());
  return row;
}
export function writeCheckpoint(owner:string,body:any) {
  const {session,sequence,position,duration,finished}=body;
  if(typeof session!=="string"||!Number.isSafeInteger(sequence)||sequence<1||!Number.isFinite(position)||position<0||
    !Number.isFinite(duration)||duration<=0||duration>86400||typeof finished!=="boolean")throw new HttpError(400,"Ponto de reprodução inválido.");
  db.prepare(`UPDATE cinema_history SET sequence=?,position=?,duration=?,finished=?,updated_at=?
    WHERE owner_id=? AND session=? AND sequence<?`).run(sequence,Math.min(position,duration),duration,+finished,Date.now(),owner,session,sequence);
  return {ok:true};
}
