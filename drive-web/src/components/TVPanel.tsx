"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, mediaApi, tvApi, type MediaCatalog, type TVChannel, type TVProgram } from "@/lib/api-client";
import { DriveViewLink } from "./DriveViewLink";
import { measureDuration } from "@/lib/video-duration";
import { type OnlineShow, filesApi } from "@/lib/api-client";
import { formatDuration } from "@/lib/format";
import { Mascot, Loading } from "./Logo";
import { MenuDotsIcon } from "./icons";
import { Sheet, ActionMenu, PanelHeader } from "./Sheet";
import { CreateJamButton } from "./JamActions";
import { usePlayerWindow } from "./usePlayerWindow";
import {TVSource} from "./TVSource";
import { VideoPlayer } from "./VideoPlayer";
import { ConfirmModal } from "./Modals";
import dialogs from "./MediaDialogs.module.css";
import styles from "./TVPanel.module.css";

function ChannelEditor({ catalog, online, channel, nextNumber, onSaved, onCancel }: {
  catalog: MediaCatalog; online:OnlineShow[]; channel: TVChannel | null; nextNumber: number;
  onSaved: () => void; onCancel: () => void;
}) {
  const [name, setName] = useState(channel?.name ?? "");
  const [number, setNumber] = useState(channel?.number ?? nextNumber);
  const [mode, setMode] = useState<"shuffle" | "ordered">(channel?.mode ?? "shuffle");
  const [selected, setSelected] = useState<string[]>(channel?.selected_title_ids ?? []);
  const [busy, setBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [query,setQuery]=useState("");
  const [measured,setMeasured]=useState({done:0,total:0});
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const prepared = useRef(new Set<string>());
  const active = useRef(true);
  const shows = catalog.titles.filter((title) => title.kind === "series");
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; abortRef.current?.abort(); };
  }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    try {
      const items = shows.filter((show) => selected.includes(show.id)).flatMap((show) =>
        show.seasons.flatMap((season) => season.episodes));
      const unique = [...new Map(items.map((episode) => [episode.id, episode])).values()];
      if (!unique.length && !online.some(show=>selected.includes(show.id))) throw new Error("Selecione pelo menos uma série com episódios.");
      const missing = unique.filter(episode => !episode.duration_seconds && !prepared.current.has(episode.id));
      let cursor = 0;
      let completed = 0;
      let failure: Error | undefined;
      setMeasured({done:0,total:missing.length});
      if (missing.length) setProgress("Lendo a duração de "+missing.length+" episódios…");
      async function prepare() {
        while (!controller.signal.aborted && cursor < missing.length) {
          const episode = missing[cursor++];
          try {
            const duration = await measureDuration(filesApi.streamUrl(episode.id), controller.signal);
            if (controller.signal.aborted) return;
            await mediaApi.updateVideo(episode.id,{duration_seconds:duration});
            prepared.current.add(episode.id);
            if (controller.signal.aborted || !active.current) return;
            completed++;
            setMeasured({done:completed,total:missing.length});
            setProgress("Preparando "+completed+"/"+missing.length+" · "+episode.title);
          } catch (error) {
            if (!controller.signal.aborted) {
              failure = new Error(episode.title+" — "+(error instanceof Error?error.message:"Falha ao ler duração."));
              controller.abort();
            }
          }
        }
      }
      await Promise.all(Array.from({length:Math.min(3,missing.length)},prepare));
      if (failure) throw failure;
      if (controller.signal.aborted) throw new Error("Preparação cancelada.");
      setCommitting(true);
      setProgress("Salvando programação…");
      const body = { name, number, mode, selected_title_ids: selected, expected_updated_at: channel?.updated_at };
      if (channel) await tvApi.update(channel.id, body); else await tvApi.create(body);
      if (active.current) onSaved();
    } catch (err) { if (active.current) setError(err instanceof Error ? err.message : "Não foi possível salvar o canal."); }
    finally { if (active.current) { setBusy(false); setCommitting(false); setProgress(""); } }
  }
  const shown=shows.filter(show=>show.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")));
  const shownOnline=online.filter(show=>show.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")));
  const totalEpisodes=online.filter(show=>selected.includes(show.id)).reduce((n,s)=>n+s.episodes,0)+shows.filter(show=>selected.includes(show.id)).reduce((sum,show)=>sum+show.seasons.reduce((n,season)=>n+season.episodes.length,0),0);
  return <Sheet title={channel?"Editar canal":"Criar canal"} onClose={()=>{if(!busy)onCancel();}}>
    <form className={dialogs.form} data-channel-editor onSubmit={save}>
      {error && <p className={dialogs.error} role="alert">{error}</p>}
      <label>Nome do canal<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} disabled={busy} /></label>
      <label>Número<input type="number" min={1} max={999} required value={number}
        onChange={(event) => setNumber(Number(event.target.value))} disabled={busy} /></label>
      <fieldset className={styles.order}><legend>Ordem dos episódios</legend>{(["shuffle","ordered"] as const).map(v=><button type="button" key={v} className="chip" aria-pressed={mode===v} disabled={busy} onClick={()=>setMode(v)}>{v==="shuffle"?"Episódios embaralhados, alternando as séries":"Episódios em ordem, alternando as séries"}</button>)}</fieldset>
      <label>Buscar série<input value={query} disabled={busy} onChange={e=>setQuery(e.target.value)}/></label>
      <div className={styles.actions}><button type="button" className="btn" disabled={busy} onClick={()=>setSelected([...new Set([...selected,...shown.map(s=>s.id),...shownOnline.map(s=>s.id)])])}>Selecionar tudo</button><button type="button" className="btn" disabled={busy} onClick={()=>setSelected([])}>Limpar</button></div>
      <p>{selected.length} séries · {totalEpisodes} episódios</p>
      <div className={styles.showList}>{shown.map(show=><label key={show.id}>
        {show.cover_file_id?<img src={filesApi.streamUrl(show.cover_file_id)} loading="lazy" alt=""/>:<Mascot glyph="tv" size={48}/>}
        <span>{show.name}<small>{show.seasons.reduce((sum,season)=>sum+season.episodes.length,0)} episódios</small></span>
        <input type="checkbox" disabled={busy} checked={selected.includes(show.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,show.id]:ids.filter(id=>id!==show.id))}/>
      </label>)}</div>
      {online.length>0&&<div className={styles.showList}>{shownOnline.map(show=><label key={show.id}><Mascot glyph="tv" size={48}/>
        <span>{show.name}<small>Online · {show.provider} · {show.episodes} episódios</small></span>
        <input type="checkbox" disabled={busy} checked={selected.includes(show.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,show.id]:ids.filter(id=>id!==show.id))}/>
      </label>)}</div>}
      {!busy&&<DriveViewLink view="online">Buscar séries e desenhos em Assistir online</DriveViewLink>}
      {!online.length && !shows.length && <p className={dialogs.hint}>Adicione séries à coleção para montar um canal.</p>}
      <p className={dialogs.hint}>O canal repete a programação e continua avançando quando você sai. Salvar gera uma programação nova a partir de agora.</p>
      {progress && <progress aria-label="Preparação do canal" value={measured.done} max={measured.total||1}/>}
      {progress && <p className={dialogs.hint} role="status">{progress}</p>}
      <div className={dialogs.actions}>
        {busy ? <button type="button" className="btn" disabled={committing} onClick={() => abortRef.current?.abort()}>Cancelar preparação</button>
          : <button type="button" className="btn" onClick={onCancel}>Cancelar</button>}
        <button type="submit" className="btn btn-primary" disabled={busy || !selected.length}>{busy ? "Preparando…" : "Salvar e iniciar programação"}</button>
      </div>
    </form>
  </Sheet>;
}

const clockFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const clock = (time: number) => clockFormat.format(time);

function ChannelTime({channel, receivedAt, progress = false}: {channel: TVChannel; receivedAt: number; progress?: boolean}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const serverTime = channel.server_now + Math.max(0, now - receivedAt);
  if (progress && channel.current) return <progress aria-label="Progresso do programa" max={channel.current.duration_ms} value={Math.max(0, serverTime - channel.current.start_at)}/>;
  return <span className={styles.airClock}>{clock(serverTime)}</span>;
}

function ScheduleItem({program,now,width}: {program:TVProgram;now:boolean;width:number}) {
  return <span className={styles.program} data-current={now} style={{width}}><small>{clock(program.start_at)}–{clock(program.end_at)}</small><strong>{program.show}</strong><small>{program.title}</small></span>;
}

function Guide({channels,tune}:{channels:TVChannel[];tune:(id:string)=>void}){
  const programs=channels.flatMap(c=>[...(c.current?[c.current]:[]),...c.next]);
  if(!programs.length)return <p>Sem programação disponível.</p>;
  const hour=3600000;
  const origin=Math.floor(Math.min(...programs.map(p=>p.start_at))/hour)*hour;
  const end=Math.max(...programs.map(p=>p.end_at));
  const pxPerMs=Math.max(200/hour,96/Math.max(1,Math.min(...programs.map(p=>p.duration_ms))));
  const hours=Array.from({length:Math.ceil((end-origin)/hour)},(_,i)=>origin+i*hour);
  return <div className={styles.guideScroll}><div style={{width:116+(end-origin)*pxPerMs}}>
    <div className={styles.guideLine}><b className={styles.guideName}>Canal</b>{hours.map(time=><span className={styles.hour} key={time} style={{width:hour*pxPerMs}}>{clock(time)}</span>)}</div>
    {channels.map(c=>{
      const items=[...(c.current?[c.current]:[]),...c.next];
      return <button className={styles.guideLine} key={c.id} onClick={()=>tune(c.id)}><b className={styles.guideName}>{String(c.number).padStart(2,"0")} · {c.name}</b>
        {items.length>0 && <span style={{flex:"0 0 "+(items[0].start_at-origin)*pxPerMs+"px"}}/>}
        {items.map(p=><ScheduleItem key={p.start_at} program={p} now={p===c.current} width={p.duration_ms*pxPerMs}/>)}{!items.length && "Sem programação"}</button>;
    })}</div></div>;
}

export function TVPanel() {
  const [menu,setMenu]=useState<"screen"|"channel"|"guide"|null>(null);
  const [ident,setIdent]=useState<string|null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const windowMode = usePlayerWindow(stageRef);
  const identTimer=useRef<number>();
  const gesture=useRef<{x:number;y:number}|null>(null);
  const [channels, setChannels] = useState<TVChannel[]>([]);
  const [online,setOnline]=useState<OnlineShow[]>([]);
  const [catalog, setCatalog] = useState<MediaCatalog | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tuned, setTuned] = useState<{ channel: TVChannel; receivedAt: number } | null>(null);
  const [editing, setEditing] = useState<TVChannel | "new" | null>(null);
  const [deleting, setDeleting] = useState<TVChannel | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const panelRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const refreshRef = useRef<() => void>(() => {});
  const tickRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function load() {
    setError("");
    try {
      const [list, data, onlineShows] = await Promise.all([tvApi.list(), mediaApi.catalog(),tvApi.onlineShows()]);
      if (!mounted.current) return;
      setChannels(list.channels);
      setCatalog(data);setOnline(onlineShows);
      setSelectedId((previous) => list.channels.some((channel) => channel.id === previous) ? previous : list.channels[0]?.id ?? null);
    } catch (err) { if (mounted.current) setError(err instanceof ApiError ? err.message : "Não foi possível abrir os canais."); }
    finally { if (mounted.current) setLoading(false); }
  }
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    const interval = setInterval(() => {
      tvApi.list().then((data) => {
        if (!active) return;
        setChannels(data.channels);
        setSelectedId((previous) => data.channels.some((item) => item.id === previous) ? previous : data.channels[0]?.id ?? null);
      }).catch(() => {});
    }, 15000);
    return () => { active = false; clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (!selectedId) { setTuned(null); return; }
    let active = true;
    let request = 0;
    async function refresh() {
      const index = ++request;
      try {
        const channel = await tvApi.get(selectedId!);
        if (!active || index !== request) return;
        setTuned({ channel, receivedAt: Date.now() });
        setChannels((items) => items.map((item) => item.id === channel.id ? channel : item));
        setError("");
        if (tickRef.current) clearTimeout(tickRef.current);
        if (channel.current) tickRef.current = setTimeout(() => void refresh(),
          Math.max(150, Math.min(60000,channel.current.end_at - channel.server_now + 100)));
      } catch (err) { if (active) setError(err instanceof ApiError ? err.message : "Conexão com o canal interrompida."); }
    }
    refreshRef.current = () => { void refresh(); };
    void refresh();
    const interval = setInterval(() => void refresh(), 15000);
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      clearInterval(interval);
      if (tickRef.current) clearTimeout(tickRef.current);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [selectedId]);
  function identify(id:string){
    setIdent(id);clearTimeout(identTimer.current);
    identTimer.current=window.setTimeout(()=>setIdent(null),4000);
  }
  function tune(id:string){setMenu(null);if(id!==selectedId){setSelectedId(id);identify(id);}}
  function step(dir:number){if(channels.length)tune(channels[(channels.findIndex(c=>c.id===selectedId)+dir+channels.length)%channels.length].id);}
  useEffect(()=>{
    return()=>clearTimeout(identTimer.current);
  },[]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (menu || editing || deleting || (event.target as HTMLElement)?.closest("input,select,textarea,[contenteditable]")) return;
      if (!["ArrowUp","ArrowDown"].includes(event.key) || !channels.length) return;
      event.preventDefault();
      const current = channels.findIndex((channel) => channel.id === selectedId);
      const next = (current + (event.key === "ArrowUp" ? -1 : 1) + channels.length) % channels.length;
      tune(channels[next].id);
    };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [channels, selectedId, editing, deleting,menu]);

  const channel = tuned?.channel.id === selectedId ? tuned.channel : null;
  const current = channel?.current;
  const [sourceRevision,setSourceRevision]=useState(0);
  const nextNumber = Math.min(999, Math.max(0, ...channels.map((item) => item.number)) + 1);
  async function fullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else if(panelRef.current?.requestFullscreen) await panelRef.current.requestFullscreen(); else {const video=panelRef.current?.querySelector("video") as (HTMLVideoElement & {webkitEnterFullscreen?:()=>void})|null;if(video?.webkitEnterFullscreen)video.webkitEnterFullscreen();else setError("Tela cheia indisponível neste navegador.");} }
    catch { setError("Tela cheia indisponível neste navegador."); }
  }
  return <div ref={panelRef} className={styles.panel}>
    <PanelHeader title="Modo TV" className={styles.heading}><div className={styles.actions}>
      {channels.length>0 && <button className="btn" onClick={()=>setMenu("guide")}>Guia</button>}
      <div className={styles.anchor}><button className="btn-icon" aria-label="Opções do Modo TV" aria-expanded={menu==="screen"} onClick={()=>setMenu(menu==="screen"?null:"screen")}><MenuDotsIcon/></button>
      {menu==="screen" && <ActionMenu title="Modo TV" onClose={()=>setMenu(null)}><button disabled={!catalog} onClick={()=>{setMenu(null);setEditing("new");}}>Criar canal</button><button onClick={()=>{setMenu(null);void load();}}>Atualizar guia</button></ActionMenu>}</div>
    </div></PanelHeader>
    {error && <p role="alert" className={styles.error}><Mascot glyph="alert" size={40}/>{error}</p>}
    {loading && <Loading label="Carregando canais"/>}
    {!loading && !channels.length && <div className={styles.empty}><Mascot glyph="tv" size={96}/><h2>Monte sua própria grade</h2><p>Escolha as séries e a ordem dos episódios do seu canal.</p><button className="btn btn-primary" disabled={!catalog} onClick={()=>setEditing("new")}>Criar meu primeiro canal</button></div>}
    {!!channels.length && <div className={styles.layout}>
      <div ref={stageRef} data-player-window={windowMode.expanded} className={styles.stage} onTouchStart={e=>{
        if((e.target as Element).closest("input, [role=dialog], button:not([aria-label='Mostrar controles de reprodução'])"))return;
        gesture.current={x:e.touches[0].clientX,y:e.touches[0].clientY};
      }} onTouchCancel={()=>{gesture.current=null;}} onTouchEnd={e=>{if(!gesture.current)return;const p=e.changedTouches[0],dy=p.clientY-gesture.current.y,dx=p.clientX-gesture.current.x;gesture.current=null;if(Math.abs(dy)>=60&&Math.abs(dy)>Math.abs(dx))step(dy<0?1:-1);}}>
      {channel && current && tuned ? <VideoPlayer windowMode={windowMode} key={channel.id+":"+current.start_at+":"+current.file_id+":"+sourceRevision}
        fileId={current.file_id} title={current.title} showName={channel.name} episodeLabel={current.title} className={styles.video}
        live={{external:current.external,channelId:channel.id,position:current.offset_seconds??0,receivedAt:tuned.receivedAt}} onEnded={()=>refreshRef.current()}
        onFullscreen={fullscreen} onSurfaceTap={()=>{if(document.fullscreenElement)identify(channel.id);}}
        extraControls={<><button aria-label="Canal anterior" onClick={()=>step(-1)}>CH−</button><button aria-label="Próximo canal" onClick={()=>step(1)}>CH+</button></>}
        overlay={<><ChannelTime channel={channel} receivedAt={tuned.receivedAt}/>
        {ident===channel.id && <button className={styles.ident} onClick={()=>setIdent(null)}><b>{String(channel.number).padStart(2,"0")}</b><strong>{channel.name}</strong><span>Agora · {current.show} · {current.title}</span>{channel.next[0] && <span>A seguir · {channel.next[0].show} · {channel.next[0].title}</span>}</button>}</>}/>
        : channel ? <div className={styles.snow}><Mascot glyph="alert" size={72}/><h2>Canal sem programação</h2><button className="btn" onClick={()=>setEditing(channel)}>Editar canal</button></div>
        : <Loading label="Sintonizando canal"/>}
      </div>
      <aside className={styles.channels} aria-label="Canais">{channels.map(item=><button key={item.id} aria-pressed={item.id===selectedId} onClick={()=>tune(item.id)}><b className={styles.channelNumber}>{String(item.number).padStart(2,"0")}</b>
        <span><strong>{item.name}</strong><small>Agora · {item.current?.show??"Sem programação"}</small>{item.current && <progress aria-label="Progresso da programação" max={item.current.duration_ms} value={item.server_now-item.current.start_at}/>}</span></button>)}</aside>
      {channel && <section className={styles.now}><div className={styles.nowHeader}><div><small>Agora</small><h2>{current?.show??channel.name}</h2></div>
        <div className={styles.actions}>{current && <CreateJamButton fileId={current.file_id} channelId={channel.id} className="btn" label="Jam do canal"/>}<div className={styles.anchor}><button className="btn-icon" aria-label="Opções do canal" aria-expanded={menu==="channel"} onClick={()=>setMenu(menu==="channel"?null:"channel")}><MenuDotsIcon/></button>
          {menu==="channel" && <ActionMenu title={channel.name} onClose={()=>setMenu(null)}><button onClick={()=>{setMenu(null);setEditing(channel);}}>Editar ou reprogramar</button><button className="btn-danger" onClick={()=>{setMenu(null);setDeleting(channel);}}>Excluir canal</button></ActionMenu>}</div></div></div>
        {current?.external&&<TVSource key={current.file_id} item={current.file_id} changed={()=>setSourceRevision(v=>v+1)}/>}
        {current && <><p>{current.title}</p><small>{clock(current.start_at)}–{clock(current.end_at)} · {formatDuration(current.duration_ms/1000)}</small>{tuned && <ChannelTime channel={channel} receivedAt={tuned.receivedAt} progress/>}</>}
        {channel.next[0] && <p>A seguir: {channel.next[0].show} · {clock(channel.next[0].start_at)}</p>}</section>}
    </div>}
    {menu==="guide" && <Sheet title="Guia de canais" onClose={()=>setMenu(null)}><Guide channels={channels} tune={tune}/></Sheet>}
    {editing && catalog && <ChannelEditor online={online} channel={editing === "new" ? null : editing} catalog={catalog} nextNumber={nextNumber}
      onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); refreshRef.current(); }} />}
    {deleting && <ConfirmModal title={"Excluir canal " + deleting.name + "?"}
      description="A programação deste canal será removida. Os vídeos continuam no seu Drive."
      danger confirmLabel="Excluir canal" onCancel={() => setDeleting(null)} onConfirm={async () => {
        try { await tvApi.remove(deleting.id); setDeleting(null); await load(); }
        catch (err) { setError(err instanceof ApiError ? err.message : "Não foi possível excluir o canal."); setDeleting(null); }
      }} />}
  </div>;
}
