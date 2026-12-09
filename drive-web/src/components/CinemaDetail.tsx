"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {usePlayerWindow} from "./usePlayerWindow";
import {useCinemaProgress,type CinemaMark} from "@/lib/cinema-progress";
import {formatDuration} from "@/lib/format";
import {CinemaSeasonSave} from "./CinemaSeasonSave";
import {CinemaTVSeries} from "./CinemaTVSeries";
import {CreateJamButton} from "./JamActions";
import {addon,api,apiUrl,enc,universal,accepts,playable,type Saved,type Meta,type Episode,type Stream,type Manifest,type ImportStatus} from "@/lib/cinema";
import css from "./Cinema.module.css";

const msg=(e:unknown)=>e instanceof Error?e.message:"Não foi possível abrir a fonte.";
const episodeLabel=(e:Episode)=>"T"+(e.season??0)+" · E"+(e.episode??e.number??0)+" "+(e.title||e.name||"");
const mb=(n:number)=>Math.round(n/1048576)+" MB";

export function CinemaDetail({meta,catalog,source,manage,close}:{meta:Meta;catalog?:Saved;source?:Saved;manage:()=>void;close:()=>void}){
  const [episodes,setEpisodes]=useState<Episode[]>([]),[episode,setEpisode]=useState<Episode|null>(null);
  const [streams,setStreams]=useState<Stream[]>([]),[index,setIndex]=useState(0),[id,setId]=useState("");
  const [error,setError]=useState(""),[note,setNote]=useState(""),[watch,setWatch]=useState(false),[job,setJob]=useState<ImportStatus>({status:"idle"});
  const video=useRef<HTMLVideoElement>(null),frame=useRef<HTMLDivElement>(null),windowMode=usePlayerWindow(frame);
  const namespace=catalog?.id??"cinemeta";
  const [marks,setMarks]=useState<CinemaMark[]>([]);
  const mark=marks.find(m=>m.video_id===episode?.id);
  useCinemaProgress(video,watch?id:"",false,meta.id,namespace,source?.id??"",(position,duration,finished)=>{
    if(episode)setMarks(old=>[{video_id:episode.id,position,duration,finished:+finished,updated_at:Date.now()},...old.filter(m=>m.video_id!==episode.id)]);
  });
  useEffect(()=>{
    const abort=new AbortController();
    const history=api<CinemaMark[]>("/history?"+new URLSearchParams({title:meta.id,kind:meta.type,catalog:namespace}));
    if(meta.type==="movie"){
      setEpisode({id:meta.id,title:meta.name});
      history.then(rows=>{if(!abort.signal.aborted)setMarks(rows);}).catch(()=>{});
      return ()=>abort.abort();
    }
    setNote("Carregando episódios…");
    Promise.all([addon<{meta:Meta}>(catalog?.url??universal,"meta/series/"+enc(meta.id),abort.signal),history.catch(()=>[] as CinemaMark[])]).then(([{meta:full},rows])=>{
      if(abort.signal.aborted)return;
      const list=(full?.videos??[]).filter(v=>typeof v.id==="string").sort((a,b)=>(a.season??0)-(b.season??0)||(a.episode??a.number??0)-(b.episode??b.number??0));
      setMarks(rows);
      const last=rows.find(m=>list.some(ep=>ep.id===m.video_id));
      const at=last?list.findIndex(e=>e.id===last.video_id):-1;
      const next=last?.finished?list.slice(at+1).find(e=>!rows.some(m=>m.video_id===e.id&&m.finished)):null;
      setEpisodes(list);setEpisode(next??list[Math.max(at,0)]??null);setNote(list.length?"":"O catálogo não listou episódios desta série.");
    }).catch(e=>{if(!abort.signal.aborted){setError(msg(e));setNote("");}});
    return()=>abort.abort();
  },[meta,catalog]);
  useEffect(()=>{
    if(!episode||!source)return;
    const abort=new AbortController();
    setNote("Procurando fontes de vídeo…");setError("");setStreams([]);setIndex(0);setId("");setWatch(false);setJob({status:"idle"});
    (async()=>{
      const man=await addon<Manifest>(source.url,"",abort.signal);
      if(!accepts(man,meta.type,episode.id))throw new Error("O addon não atende este tipo de título ou identificador.");
      const result=await addon<{streams:Stream[]}>(source.url,"stream/"+meta.type+"/"+enc(episode.id),abort.signal);
      if(abort.signal.aborted)return;
      const list=(result.streams??[]).filter(playable);
      setStreams(list);setNote(list.length?"":result.streams?.length?"Esta fonte não oferece um arquivo de vídeo ou torrent compatível.":"O addon não tem vídeo para este título ou episódio.");
    })().catch(e=>{if(!abort.signal.aborted){setError(msg(e));setNote("");}});
    return()=>abort.abort();
  },[episode,source,meta.type]);
  const stream=streams[index];
  useEffect(()=>{
    if(!episode||!stream)return;
    let active=true;
    setId("");setError("");setWatch(false);setJob({status:"idle"});
    api<{id:string}>("/items","POST",{stream,kind:meta.type,title:meta.name,video_id:episode.id,namespace:/^tt\d+(?::|$)/.test(episode.id)?"imdb":catalog?.id,
      season:episode.season,episode:episode.episode??episode.number,episode_title:episode.title??episode.name}).then(async item=>{
      if(!active)return;
      const status=await api<ImportStatus>("/items/"+item.id+"/import");
      if(active){setId(item.id);setJob(status);}
    }).catch(e=>{if(active)setError(msg(e));});
    return()=>{active=false;};
  },[stream,episode,meta,catalog]);
  useEffect(()=>{
    if(job.status!=="downloading"||!id)return;
    let active=true,timer:ReturnType<typeof setTimeout>;
    async function poll(){
      try{const state=await api<ImportStatus>("/items/"+id+"/import");if(active){setJob(state);if(state.status==="idle")setError("O download foi interrompido. Você pode tentar novamente.");}}
      catch{if(active)setError("Aguardando reconexão para consultar o download.");}
      if(active)timer=setTimeout(poll,1200);
    }
    timer=setTimeout(poll,700);return()=>{active=false;clearTimeout(timer);};
  },[job.status,id]);
  const current=useRef(id);current.current=id;
  async function save(){
    setError("");
    try{const next=await api<ImportStatus>("/items/"+id+"/import","POST");if(current.current===id)setJob(next);}
    catch(e){if(current.current===id)setError(msg(e));}
  }
  async function videoError(){
    const request=new AbortController();
    try{
      const response=await fetch(apiUrl("/items/"+id+"/video"),{headers:{Range:"bytes=0-1"},signal:request.signal});
      if(current.current!==id)return;
      const reason=!response.ok?(await response.json().catch(()=>({}))).error:null;
      setError(reason||"O navegador não conseguiu reproduzir este formato. Escolha outra versão do vídeo.");
    }catch{if(current.current===id)setError("Não foi possível conectar à fonte.");}finally{request.abort();}
  }
  return <><header className={css.header}><h2>{meta.name}</h2><button className="btn" onClick={close}>Fechar título</button></header>
    {episodes.length>0&&<label>Episódio<select value={episode?.id} onChange={e=>{setId("");setStreams([]);setEpisode(episodes.find(v=>v.id===e.target.value)!);}}>{episodes.map(v=><option key={v.id} value={v.id}>{episodeLabel(v)}{marks.find(m=>m.video_id===v.id)?.finished?" · Assistido":marks.some(m=>m.video_id===v.id)?" · Em andamento":""}</option>)}</select></label>}
    {!source&&<button className="btn" onClick={manage}>Adicionar fonte de vídeo</button>}
    {note&&<p role="status">{note}</p>}
    {streams.length>0&&<label>Versão do vídeo<select value={index} onChange={e=>{setId("");setIndex(+e.target.value);}}>{streams.map((s,i)=><option key={i} value={i}>{s.name||"Versão "+(i+1)} · {s.infoHash||s.url?.startsWith("magnet:")?"Torrent":"Link direto"} {s.title||s.description||""}</option>)}</select></label>}
    {id&&<div className={css.actions}>
      <button className="btn btn-primary" onClick={()=>{setError("");setWatch(true);void video.current?.play().catch(()=>{});}}>{mark?.finished?"Assistir novamente":mark&&mark.position>0?"Continuar de "+formatDuration(mark.position):"Assistir agora"}</button>
      <CreateJamButton fileId="" cinemaId={id} position={()=>video.current?.currentTime??0} label="Criar Jam" className="btn"/>
      <button className="btn" disabled={job.status==="downloading"||job.status==="done"} onClick={()=>void save()}>{job.status==="done"?"Salvo no Drive":job.status==="downloading"?"Baixando…":"Salvar no Drive"}</button>
    </div>}
    {watch&&id&&<div ref={frame} className={css.player} data-player-window={windowMode.expanded}><video ref={video} key={id} src={apiUrl("/items/"+id+"/video")} controls autoPlay playsInline onError={()=>void videoError()}/>
      <button className="btn" onClick={windowMode.toggle}>{windowMode.expanded?"Sair do modo janela":"Tela cheia na janela"}</button></div>}
    {job.status==="downloading"&&<p role="status">Salvando no Drive · {mb(job.bytes??0)}{job.total?" de "+mb(job.total):""}</p>}
    {job.status==="done"&&<p role="status">Disponível em {meta.type==="movie"?"Filmes":"Séries"}. <Link href="/drive?v=media">Abrir coleção</Link></p>}
    {episodes.length>0&&source&&<CinemaSeasonSave episodes={episodes} meta={meta} source={source} catalog={catalog} version={stream?.name}/>}
    {episodes.length>0&&source&&<CinemaTVSeries meta={meta} episodes={episodes} catalog={catalog} source={source} version={stream?.name}/>}
    {(error||job.error)&&<p role="alert">{error||job.error}</p>}
  </>;
}
