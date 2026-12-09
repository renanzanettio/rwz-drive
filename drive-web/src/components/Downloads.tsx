"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/cinema";
import { getImpersonation } from "@/lib/impersonation";
import { DownloadIcon, TvIcon } from "./icons";
import css from "./Cinema.module.css";

type Entry = {
  id?:string; batch?:string; video_id?:string; title:string; state:string; error:string;
  series_name?:string; series_key?:string; season_number?:number; episode_number?:number; bytes?:number; total?:number;
};
const labels:Record<string,string>={queued:"Na fila",running:"Baixando",done:"Concluído",error:"Falhou",cancelled:"Cancelado"};
const keyOf=(row:Entry)=>row.id??JSON.stringify([row.batch,row.video_id]);

export function Downloads(){
  const [rows,setRows]=useState<Entry[]>([]),[error,setError]=useState(""),[loading,setLoading]=useState(true);
  const [revision,refresh]=useState(0),[actionError,setActionError]=useState("");
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>;
    async function load(){
      try{
        const data=await api<{jobs:Entry[];seasons:Entry[]}>("/downloads");
        if(active){setRows([...data.jobs,...data.seasons]);setError("");}
      }catch(e){if(active)setError(e instanceof Error?e.message:"Falha ao consultar downloads.");}
      finally{if(active){setLoading(false);timer=setTimeout(load,2000);}}
    }
    void load();return()=>{active=false;clearTimeout(timer);};
  },[revision]);
  async function act(row:Entry,action:string){
    setActionError("");
    try{await api(row.batch?"/downloads/season":"/downloads/"+row.id,"POST",{batch:row.batch,video_id:row.video_id,action});refresh(v=>v+1);}
    catch(e){setActionError(e instanceof Error?e.message:"Falha ao alterar download.");}
  }
  function entry(row:Entry){
    const active=row.state==="running"||row.state==="queued";
    const code=row.series_name?"T"+row.season_number+" · E"+row.episode_number:"";
    return <article key={keyOf(row)} className={css.transfer}>
      <div>{code&&<small>{code}</small>}<strong>{row.title}</strong>
      <span data-state={row.state}>{labels[row.state]??row.state}{row.bytes?" · "+Math.ceil(row.bytes/1048576)+" MB":""}</span>
      {row.error&&<p>{row.error}</p>}
      {row.state==="running"&&!!row.total&&<progress aria-label="Progresso" value={row.bytes??0} max={row.total}/>}</div>
      <div className={css.actions}>{active?<button className="btn" onClick={()=>void act(row,"cancel")}>Cancelar</button>:<>
        {row.state!=="done"&&<button className="btn" onClick={()=>void act(row,"retry")}>Tentar novamente</button>}
        <button className="btn" onClick={()=>void act(row,"remove")}>Remover da lista</button></>}</div>
    </article>;
  }
  const groups=new Map<string,Entry[]>();
  for(const row of rows){
    const key=row.series_key||keyOf(row);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(row);
  }
  return <section className={css.page}><header className={css.header}><h1>Downloads</h1>
    {!getImpersonation()&&<a className="btn" href="/offline.html"><DownloadIcon size={16}/>Neste aparelho</a>}</header>
    <h2 className={css.sectionTitle}>Transferências para o Drive</h2>
    {(error||actionError)&&<p role="alert">{error||actionError}</p>}
    {loading?<p role="status">Carregando downloads…</p>:!rows.length&&!error&&<p className={css.empty}>Nenhuma transferência para o Drive.</p>}
    <div className={css.downloadList}>{Array.from(groups,([key,items])=>{
      const first=items[0];
      if(!first.series_key)return entry(first);
      const done=items.filter(r=>r.state==="done").length;
      const running=items.filter(r=>r.state==="running").length;
      const failed=items.filter(r=>r.state==="error").length;
      return <details key={key} className={css.seriesGroup}><summary><TvIcon size={21}/>
        <span><strong>{first.series_name}</strong><small>{done} de {items.length} concluídos{running?" · baixando":""}{failed?" · "+failed+" com falha":""}</small></span></summary>
        <div>{items.sort((a,b)=>(a.season_number??0)-(b.season_number??0)||(a.episode_number??0)-(b.episode_number??0)).map(entry)}</div>
      </details>;
    })}</div></section>;
}
