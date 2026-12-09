"use client";
import { DriveViewLink } from "./DriveViewLink";
import {useEffect,useRef,useState} from "react";
import {addon,api,apiUrl,enc,playable,type Episode,type Meta,type Saved,type Stream} from "@/lib/cinema";
import {tvApi} from "@/lib/api-client";
import {measureDuration} from "@/lib/video-duration";
import css from "./Cinema.module.css";

export function CinemaTVSeries({meta,episodes,source,catalog,version}:{meta:Meta;episodes:Episode[];source:Saved;catalog?:Saved;version?:string}){
  const [season,setSeason]=useState("all"),[busy,setBusy]=useState(false),[status,setStatus]=useState("");
  const [missing,setMissing]=useState<string[]>([]),[ready,setReady]=useState(false);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function prepare(){
    if(active.current)return;
    const controller=new AbortController(),signal=controller.signal;active.current=controller;
    setBusy(true);setReady(false);setMissing([]);setStatus("Consultando os episódios preparados…");
    const list=[...new Map(episodes.filter(ep=>season==="all"||String(ep.season??0)===season).map(ep=>[ep.id,ep])).values()];
    try{
      const show=await tvApi.prepareShow({series_id:meta.id,name:meta.name,catalog_id:catalog?.id??"cinemeta",provider_id:source.id});
      const known=new Set(show.prepared),pending=list.filter(ep=>!known.has(ep.id));
      let index=0,done=list.length-pending.length,added=done;
      const failures:string[]=[];
      async function worker(){
        while(!signal.aborted&&index<pending.length){
          const ep=pending[index++];
          const code="T"+(ep.season??0)+" · E"+(ep.episode??ep.number??0);
          try{
            const data=await addon<{streams:Stream[]}>(source.url,"stream/series/"+enc(ep.id),signal);
            const choices=(data.streams??[]).filter(playable);
            if(!choices.length)throw new Error("Sem fonte disponível.");
            const ordered=[...choices.filter(s=>s.name===version),...choices.filter(s=>s.name!==version)];
            let last:unknown;
            for(const stream of ordered){
              if(signal.aborted)return;
              try{
                const item=await api<{id:string}>("/items","POST",{kind:"series",title:meta.name,namespace:catalog?.id??"imdb",
                  video_id:ep.id,season:ep.season,episode:ep.episode??ep.number,episode_title:ep.title??ep.name,stream});
                const duration=await measureDuration(apiUrl("/items/"+item.id+"/video"),signal,60000);
                if(signal.aborted)return;
                await tvApi.addEpisode(show.id,{video_id:ep.id,item_id:item.id,duration_seconds:duration,version_name:stream.name});
                added++;last=null;break;
              }catch(err){last=err;}
            }
            if(last)throw last;
          }catch(err){failures.push(code+" · "+(err instanceof Error?err.message:"Fonte indisponível."));}
          if(!signal.aborted)setStatus("Verificando episódios: "+(++done)+" de "+list.length);
        }
      }
      await Promise.all(Array.from({length:Math.min(3,pending.length)},worker));
      if(signal.aborted)return;
      setMissing(failures);setReady(added>0);
      setStatus(added+" de "+list.length+" episódios disponíveis para a grade.");
    }catch(err){if(!signal.aborted)setStatus(err instanceof Error?err.message:"Falha ao preparar a série.");}
    finally{if(active.current===controller){active.current=null;if(!signal.aborted)setBusy(false);}}
  }
  function cancel(){active.current?.abort();active.current=null;setBusy(false);setStatus("Preparação interrompida. Os episódios já preparados ficam disponíveis no Modo TV.");setReady(true);}
  return <details className={css.tvSeries}><summary>Programação do Modo TV</summary><div>
    <label>Episódios para a grade<select disabled={busy} value={season} onChange={e=>{setSeason(e.target.value);setStatus("");setReady(false);setMissing([]);}}>
      <option value="all">Todas as temporadas</option>{[...new Set(episodes.map(e=>e.season??0))].map(s=><option key={s} value={s}>{s===0?"Especiais":"Temporada "+s}</option>)}</select></label>
    <div className={css.actions}><button className="btn" disabled={busy} onClick={()=>void prepare()}>Disponibilizar no Modo TV</button>
    {busy&&<button className="btn" onClick={cancel}>Parar preparação</button>}
    {ready&&<DriveViewLink view="tv">Abrir Modo TV</DriveViewLink>}</div>
    {status&&<p role="status">{status}</p>}
    {missing.length>0&&<details><summary>{missing.length===1?"1 episódio indisponível":missing.length+" episódios indisponíveis"}</summary><ul>{missing.map((m,i)=><li key={i}>{m}</li>)}</ul></details>}
  </div></details>;
}
