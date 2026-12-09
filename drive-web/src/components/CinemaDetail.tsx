"use client";
import {useEffect,useRef,useState} from "react";
import {OfflineLink} from "./Offline";
import { DeviceVolume } from "./DeviceVolume";
import { DriveViewLink } from "./DriveViewLink";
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

export function CinemaDetail({meta,catalog,source,sources,changeSource,manage}:{meta:Meta;catalog?:Saved;source?:Saved;sources:Saved[];changeSource:(id:string)=>void;manage:()=>void}){
  const [episodes,setEpisodes]=useState<Episode[]>([]),[episode,setEpisode]=useState<Episode|null>(null);
  const [streams,setStreams]=useState<Stream[]>([]),[index,setIndex]=useState(0),[id,setId]=useState("");
  const [error,setError]=useState(""),[note,setNote]=useState(""),[watch,setWatch]=useState(false),[job,setJob]=useState<ImportStatus>({status:"idle"});
  const video=useRef<HTMLVideoElement>(null),frame=useRef<HTMLDivElement>(null),windowMode=usePlayerWindow(frame);
  const [info,setInfo]=useState(meta);
  const playWhenReady=useRef(false);
  const namespace=catalog?.id??"cinemeta";
  const [marks,setMarks]=useState<CinemaMark[]>([]);
  const mark=marks.find(m=>m.video_id===episode?.id);
  useCinemaProgress(video,watch?id:"",false,meta.id,namespace,source?.id??"",(position,duration,finished)=>{
    if(episode)setMarks(old=>[{video_id:episode.id,position,duration,finished:+finished,updated_at:Date.now()},...old.filter(m=>m.video_id!==episode.id)]);
  });
  useEffect(()=>{
    const abort=new AbortController();
    const history=api<CinemaMark[]>("/history?"+new URLSearchParams({title:meta.id,kind:meta.type,catalog:namespace}));
    const details=addon<{meta:Meta}>(catalog?.url??universal,"meta/"+meta.type+"/"+enc(meta.id),abort.signal);
    details.then(({meta:full})=>{if(full&&!abort.signal.aborted)setInfo({...meta,...full});}).catch(()=>{});
    if(meta.type==="movie"){
      setEpisode({id:meta.id,title:meta.name});
      history.then(rows=>{if(!abort.signal.aborted)setMarks(rows);}).catch(()=>{});
      return ()=>abort.abort();
    }
    setNote("Carregando episódios…");
    const cacheKey="rwz-episodes:"+JSON.stringify([localStorage.getItem("rwz-offline-owner"),namespace,meta.id]);
    async function episodesForTitle(){
      const path="meta/series/"+enc(meta.id);
      let list:Episode[]|undefined;
      try{list=(await details).meta?.videos;}
      catch(error){
        if(abort.signal.aborted)throw error;
        try{const cached=JSON.parse(localStorage.getItem(cacheKey)||"null");if(Array.isArray(cached)&&cached.length)return cached as Episode[];}catch{}
        if(!catalog||!/^tt\d+$/.test(meta.id))throw error;
        list=(await addon<{meta:Meta}>(universal,path,abort.signal)).meta?.videos;
      }
      if(list?.length)try{localStorage.setItem(cacheKey,JSON.stringify(list.map(({id,season,number,episode,name,title})=>({id,season,number,episode,name,title}))));}catch{}
      return list??[];
    }
    Promise.all([episodesForTitle(),history.catch(()=>[] as CinemaMark[])]).then(([videos,rows])=>{
      if(abort.signal.aborted)return;
      const list=videos.filter(v=>typeof v.id==="string").sort((a,b)=>(a.season??0)-(b.season??0)||(a.episode??a.number??0)-(b.episode??b.number??0));
      setMarks(rows);
      const last=rows.find(m=>list.some(ep=>ep.id===m.video_id));
      const at=last?list.findIndex(e=>e.id===last.video_id):-1;
      const next=last?.finished?list.slice(at+1).find(e=>!rows.some(m=>m.video_id===e.id&&m.finished)):null;
      setEpisodes(list);setEpisode(next??list[Math.max(at,0)]??null);setNote(list.length?"":"O catálogo não listou episódios desta série.");
    }).catch(e=>{if(!abort.signal.aborted){setError(msg(e));setNote("");}});
    return()=>abort.abort();
  },[meta,catalog]);
  useEffect(()=>{
    if(!episode||!source){setStreams([]);setId("");setWatch(false);setJob({status:"idle"});return;}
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
      if(active){setId(item.id);setJob(status);if(playWhenReady.current){playWhenReady.current=false;setWatch(true);}}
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
    try{const next=await api<ImportStatus>("/items/"+id+"/import","POST",{series_id:meta.id});if(current.current===id)setJob(next);}
    catch(e){if(current.current===id)setError(msg(e));}
  }
  async function fullscreen(){
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(frame.current?.requestFullscreen)await frame.current.requestFullscreen();
      else if(!windowMode.expanded)windowMode.toggle();
    }catch{setError("O navegador não liberou a tela cheia. Use Tela cheia na janela.");}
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
  const following=episode?episodes[episodes.findIndex(e=>e.id===episode.id)+1]:null;
  function nextEpisode(){
    if(!following)return;
    video.current?.dispatchEvent(new Event("rwz-finish"));playWhenReady.current=true;setId("");setStreams([]);setEpisode(following);
  }
  return <><div className={css.overview}>
    {info.poster&&/^https?:\/\//i.test(info.poster)&&<img src={info.poster} alt="" referrerPolicy="no-referrer"/>}
    <div><small>{[meta.type==="series"?"Série":"Filme",info.releaseInfo||info.year,info.runtime].filter(Boolean).join(" · ")}</small>
    <p>{info.description?.trim()||"Sinopse indisponível neste catálogo."}</p>
    {Array.isArray(info.genres)&&<div className={css.genres}>{info.genres.slice(0,4).map(genre=><span key={genre}>{genre}</span>)}</div>}</div>
    </div>
    {episodes.length>0&&<label>Episódio<select value={episode?.id} onChange={e=>{setId("");setStreams([]);setEpisode(episodes.find(v=>v.id===e.target.value)!);}}>{episodes.map(v=><option key={v.id} value={v.id}>{episodeLabel(v)}{marks.find(m=>m.video_id===v.id)?.finished?" · Assistido":marks.some(m=>m.video_id===v.id)?" · Em andamento":""}</option>)}</select></label>}
    {!!sources.length&&<label>Manifest deste vídeo<select value={source?.id} onChange={e=>{playWhenReady.current=watch||playWhenReady.current;video.current?.pause();changeSource(e.target.value);}}>{sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
    {!source&&<button className="btn" onClick={manage}>Adicionar fonte de vídeo</button>}
    {note&&<p role="status">{note}</p>}
    {streams.length>0&&<label>Versão do vídeo<select value={index} onChange={e=>{setId("");setIndex(+e.target.value);}}>{streams.map((s,i)=><option key={i} value={i}>{s.name||"Versão "+(i+1)} · {s.infoHash||s.url?.startsWith("magnet:")?"Torrent":"Link direto"} {s.title||s.description||""}</option>)}</select></label>}
    {id&&<div className={css.actions}>
      <button className="btn btn-primary" onClick={()=>{setError("");setWatch(true);void video.current?.play().catch(()=>{});}}>{mark?.finished?"Assistir novamente":mark&&mark.position>0?"Continuar de "+formatDuration(mark.position):"Assistir agora"}</button>
      <OfflineLink series={meta.type==="series"?{id:JSON.stringify([namespace,meta.id]),name:meta.name}:undefined} src={apiUrl("/items/"+id+"/video")} title={[meta.name,episode&&meta.type==="series"?episodeLabel(episode):""].filter(Boolean).join(" · ")} mediaKey={JSON.stringify([namespace,meta.type,episode?.id])}/>
      <CreateJamButton fileId="" cinemaId={id} position={()=>video.current?.currentTime??0} label="Criar Jam" className="btn"/>
      <button className="btn" disabled={job.status==="downloading"||job.status==="done"} onClick={()=>void save()}>{job.status==="done"?"Salvo no Drive":job.status==="downloading"?"Baixando…":"Salvar no Drive"}</button>
    </div>}
    {watch&&id&&<div ref={frame} className={css.player} data-player-window={windowMode.expanded}><video ref={video} key={id} src={apiUrl("/items/"+id+"/video")} controls controlsList="nofullscreen" autoPlay playsInline onError={()=>void videoError()}/>
      <div className={css.onlineVolume}><DeviceVolume key={id} media={video}/></div>
      <div className={css.displayModes}><button className="btn" onClick={windowMode.toggle}>{windowMode.expanded?"Sair do modo janela":"Tela cheia na janela"}</button><button className="btn" onClick={()=>void fullscreen()}>Tela cheia</button></div></div>}
    {watch&&following&&<button className="btn" onClick={nextEpisode}>Próximo episódio</button>}
    {job.status==="downloading"&&<p role="status">Salvando no Drive · {mb(job.bytes??0)}{job.total?" de "+mb(job.total):""}</p>}
    {job.status==="done"&&<p role="status">Disponível em {meta.type==="movie"?"Filmes":"Séries"}. <DriveViewLink view="media">Abrir coleção</DriveViewLink></p>}
    {episodes.length>0&&source&&<CinemaSeasonSave episodes={episodes} meta={meta} source={source} catalog={catalog} version={stream?.name}/>}
    {episodes.length>0&&source&&<CinemaTVSeries meta={meta} episodes={episodes} catalog={catalog} source={source} version={stream?.name}/>}
    {(error||job.error)&&<p role="alert">{error||job.error}</p>}
  </>;
}
