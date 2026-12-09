"use client";
import {useEffect,useRef,useState} from "react";
import css from "./Cinema.module.css";
import {api,type Episode,type Meta,type Saved} from "@/lib/cinema";
interface Batch {total:number;ready:number;pending:number;failures:{id:string;error:string}[]}
export function CinemaSeasonSave({episodes,meta,source,catalog,version}:{episodes:Episode[];meta:Meta;source:Saved;catalog?:Saved;version?:string}){
  const seasons=[...new Set(episodes.map(e=>e.season??0))];
  const [season,setSeason]=useState(seasons[0]),[batch,setBatch]=useState<Batch|null>(null),[sending,setSending]=useState(false),[error,setError]=useState("");
  const namespace=catalog?.id??"cinemeta", generation=useRef(0);
  const path="/seasons?"+new URLSearchParams({catalog:namespace,series:meta.id,season:String(season)});
  const running=!!batch?.pending;
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>;
    async function poll(){
      const rev=generation.current;
      try{const state=await api<Batch>(path);if(active&&rev===generation.current){setBatch(state);setError("");}}
      catch(e){if(active)setError(e instanceof Error?e.message:"Falha ao consultar a temporada.");}
      if(active&&running)timer=setTimeout(poll,1200);
    }
    void poll();return()=>{active=false;clearTimeout(timer);};
  },[path,running]);
  async function save(){
    const revision=++generation.current;setSending(true);setError("");
    try{
      const state=await api<Batch>("/seasons","POST",{series_id:meta.id,title:meta.name,catalog_id:namespace,provider_id:source.id,season,version,
        episodes:episodes.filter(e=>(e.season??0)===season).map(e=>({id:e.id,number:e.episode??e.number??0,title:e.title??e.name}))});
      if(revision===generation.current)setBatch(state);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível iniciar a temporada.");}finally{setSending(false);}
  }
  return <details className={css.tvSeries}><summary>Salvar temporada no Drive</summary><div><label>Temporada para salvar<select disabled={sending} value={season} onChange={e=>{generation.current++;setBatch(null);setSeason(+e.target.value);}}>
    {seasons.map(n=><option key={n} value={n}>{n?"Temporada "+n:"Especiais"}</option>)}</select></label>
    <button className="btn" disabled={sending||running} onClick={()=>void save()}>{running?"Salvando temporada…":batch?.failures.length?"Tentar episódios pendentes":"Salvar temporada no Drive"}</button>
    {!!batch?.total&&<p role="status">{batch.ready} de {batch.total} salvos{running?" · O download continua se você fechar a página.":""}</p>}
    {!!batch?.failures.length&&<details><summary>Episódios que faltaram ({batch.failures.length})</summary><ul>{batch.failures.map(f=><li key={f.id}>{episodes.find(e=>e.id===f.id)?.title??f.id} · {f.error}</li>)}</ul></details>}
    {error&&<p role="alert">{error}</p>}</div></details>;
}
