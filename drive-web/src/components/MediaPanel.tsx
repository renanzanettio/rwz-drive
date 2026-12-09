"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, filesApi, mediaApi, type MediaCatalog, type MediaEpisode, type MediaTitle, type WatchProgress } from "@/lib/api-client";
import { writeDriveUrl, closeDriveLevel } from "@/lib/drive-history";
import { formatDuration } from "@/lib/format";
import { Sheet, ActionMenu, PanelHeader } from "./Sheet";
import { Mascot, Loading } from "./Logo";
import { FolderIcon, MenuDotsIcon, CheckIcon, StarIcon } from "./icons";
import { DrivePicker } from "./DrivePicker";
import { MediaEditor } from "./MediaEditor";
import dialogs from "./MediaDialogs.module.css";
import { usePlayerWindow } from "./usePlayerWindow";
import {OfflineLink} from "./Offline";
import { VideoPlayer } from "./VideoPlayer";
import { CreateJamButton, MyJamsButton } from "./JamActions";
import styles from "./MediaPanel.module.css";

const episodesOf = (title: MediaTitle) => title.seasons.flatMap((season) => season.episodes);
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const countLabel = (count: number, singular: string, plural: string) => count + " " + (count === 1 ? singular : plural);

function PlayIcon() {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="m8 5 12 7-12 7z" /></svg>;
}

function CoverFallback({ name }: {name:string}) {
  const hue=Array.from(name).reduce((hash,char)=>(hash*31+char.charCodeAt(0))>>>0,0)%360;
  return <div className={styles.coverFallback} style={{backgroundColor:"hsl("+hue+" 35% 22%)"}} aria-hidden="true"><b>{Array.from(name)[0]}</b><Mascot size={44}/></div>;
}

function episodeNumbers(title:MediaTitle,episode:MediaEpisode){
  if(title.kind!=="series")return;
  for(const [index,season] of title.seasons.entries()){
    const at=season.episodes.findIndex(e=>e.id===episode.id);
    if(at>=0)return {series:title.id,season:index+1,episode:at+1};
  }
}
function episodeCode(title:MediaTitle, episode:MediaEpisode) {
  const info=episodeNumbers(title,episode);
  return info?"T"+info.season+" E"+info.episode:"";
}

function Carousel({ title, wide=false, children }: {title:string;wide?:boolean;children:React.ReactNode}) {
  const rail=useRef<HTMLDivElement>(null);
  return <section className={styles.section}><div className={styles.sectionHeading}><h2>{title}</h2>
    <div className={styles.arrows}>{[-1,1].map(dir=><button key={dir} className="btn-icon" aria-label={(dir<0?"Voltar em ":"Avançar em ")+title} onClick={()=>rail.current?.scrollBy({left:dir*rail.current.clientWidth,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"})}>{dir<0?"‹":"›"}</button>)}</div></div>
    <div ref={rail} className={styles.rail} data-wide={wide}>{children}</div></section>;
}
function artwork(title: MediaTitle) {
  return title.cover_file_id
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={filesApi.streamUrl(title.cover_file_id)} alt="" loading="lazy" />
    : <CoverFallback name={title.name}/>;
}

function progressLabel(episode: MediaEpisode) {
  if (episode.watch_completed_at) return "Assistido";
  if (episode.watch_position_seconds) return "Continue em " + formatDuration(episode.watch_position_seconds);
  return "Ainda não assistido";
}

function ProgressBar({ episode }: { episode: MediaEpisode }) {
  if (!episode.watch_position_seconds || !episode.watch_duration_seconds || episode.watch_completed_at) return null;
  return <progress className={styles.progress} value={episode.watch_position_seconds}
    max={episode.watch_duration_seconds} aria-label="Progresso do vídeo" />;
}

function TitleCard({ title, selectTitle }: { title: MediaTitle; selectTitle: (title: MediaTitle) => void }) {
  const items = episodesOf(title);
  const watched = items.filter((episode) => episode.watch_completed_at).length;
  const inProgress=items.find(e=>e.watch_position_seconds && !e.watch_completed_at);
  return <button type="button" className={styles.titleCard} onClick={() => selectTitle(title)}>
    <div className={styles.poster} data-tone={title.kind}>
      {artwork(title)}
      {inProgress && <ProgressBar episode={inProgress}/>}
      {title.watchlist && <span className={styles.watchlistBadge}><StarIcon size={16}/></span>}
      {watched === items.length && <span className={styles.finishedBadge}><CheckIcon size={13}/> Assistido</span>}
    </div>
    <strong>{title.name}</strong>
    <span className={styles.cardMeta}>{title.kind === "series"
      ? countLabel(title.seasons.length, "temporada", "temporadas") + " · " + watched + "/" + items.length + " assistidos"
      : progressLabel(items[0])}</span>

  </button>;
}


export function MediaPanel({
  query,
  onOpenFolder,
  onOpenTV,
}: {
  query: string;
  onOpenFolder: (folderId: string) => void;
  onOpenTV: () => void;
}) {
  const [catalog, setCatalog] = useState<MediaCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "series" | "movie">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const playerFrame = useRef<HTMLDivElement>(null);
  const windowMode = usePlayerWindow(playerFrame);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [menu,setMenu]=useState<"home"|"title"|"organize"|"seasons"|null>(null);
  const [expanded,setExpanded]=useState(false);
  const [editing, setEditing] = useState(false);
  const [sourcePicker, setSourcePicker] = useState(false);
  const [sourceFolder, setSourceFolder] = useState<{ id: string; name: string } | null>(null);
  const [sourceKind, setSourceKind] = useState<"series" | "movies">("series");
  const [autoNext, setAutoNext] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const requestId = useRef(0);

  async function reload(setup = false) {
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    try {
      const data = await (setup ? mediaApi.setup() : mediaApi.catalog());
      if (mounted.current && id === requestId.current) setCatalog(data);
    } catch (err) {
      if (mounted.current && id === requestId.current) setError(err instanceof ApiError ? err.message : "Não foi possível abrir a coleção.");
    } finally {
      if (mounted.current && id === requestId.current) setBusy(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => { mounted.current = false; requestId.current += 1; };
  }, []);

  const catalogRef = useRef(catalog);
  catalogRef.current=catalog;
  const ready=!!catalog;
  useEffect(()=>{
    if(!ready) return;
    function restore(){
      const params=new URLSearchParams(location.search);
      if(params.get("v")!=="media") return;
      let title=catalogRef.current?.titles.find(item=>item.id===params.get("t"));
      if(title && ((params.has("e") && !episodesOf(title).some(e=>e.id===params.get("e"))) || (params.has("s") && !title.seasons.some(s=>s.id===params.get("s"))))) title=undefined;
      const episode=title && episodesOf(title).find(item=>item.id===params.get("e"));
      const season=title?.seasons.find(item=>episode?item.episodes.some(e=>e.id===episode.id):item.id===params.get("s")) ?? title?.seasons[0];
      const chip=params.get("filter")??"all";
      setFilter(chip==="movie"||chip==="series"?chip:"all");
      setStatusFilter(["watchlist","not_started","in_progress","completed"].includes(chip)?chip:"all");
      setSelectedId(title?.id??null);setSeasonId(season?.id??null);setPlayingId(episode?.id??null);
      setCountdown(null);
      writeDriveUrl({t:title?.id??null,s:season?.id??null,e:episode?.id??null},true);
    }
    restore();
    window.addEventListener("popstate",restore);window.addEventListener("rwz-media-location",restore);
    return ()=>{window.removeEventListener("popstate",restore);window.removeEventListener("rwz-media-location",restore);};
  },[ready]);
  useEffect(()=>{
    if(query){setSelectedId(null);setPlayingId(null);setCountdown(null);writeDriveUrl({t:null,s:null,e:null},true);}
  },[query]);
  function closeEpisode(){
    setCountdown(null);
    closeDriveLevel("e",()=>{writeDriveUrl({e:null},true);setPlayingId(null);});
  }
  function closeTitle(){
    closeDriveLevel("t",()=>{writeDriveUrl({t:null,e:null,s:null},true);setSelectedId(null);});
  }
  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: "start" });
  }, [selectedId, playingId]);

  function applyProgress(progress: WatchProgress) {
    if (!mounted.current) return;
    setCatalog((previous) => previous && ({
      ...previous,
      titles: previous.titles.map((title) => ({
        ...title,
        seasons: title.seasons.map((season) => ({
          ...season,
          episodes: season.episodes.map((episode) => episode.id === progress.file_id ? {
            ...episode,
            watch_position_seconds: progress.position_seconds,
            watch_duration_seconds: progress.duration_seconds,
            watch_completed_at: progress.completed_at,
            watch_updated_at: progress.updated_at,
          } : episode),
        })),
      })),
    }));
  }

  async function toggleWatched(episode: MediaEpisode) {
    setUpdatingId(episode.id);
    setError(null);
    try {
      const progress = await filesApi.saveProgress(episode.id, 0, episode.watch_duration_seconds ?? null, {
        completed: !episode.watch_completed_at,
        expectedUpdatedAt: episode.watch_updated_at ?? null,
      });
      applyProgress(progress);
    } catch (err) {
      if (mounted.current) setError(err instanceof ApiError ? err.message : "Não foi possível atualizar o histórico.");
    } finally {
      if (mounted.current) setUpdatingId(null);
    }
  }

  useEffect(() => {
    try { setAutoNext(localStorage.getItem("rwz-auto-next") !== "off"); } catch {}
  }, []);

  async function registerSource(event: React.FormEvent) {
    event.preventDefault();
    if (!sourceFolder) return;
    setBusy(true);
    setError(null);
    try {
      setCatalog(await mediaApi.addSource(sourceFolder.id, sourceKind));
      setSourceFolder(null);
    } catch (err) { setError(err instanceof ApiError ? err.message : "Não foi possível adicionar a pasta."); }
    finally { setBusy(false); }
  }

  async function toggleWatchlist(title: MediaTitle) {
    setBusy(true);
    try { setCatalog(await mediaApi.updateTitle(title.id, { watchlist: !title.watchlist })); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Não foi possível atualizar a lista."); }
    finally { setBusy(false); }
  }

  function selectTitle(title: MediaTitle) {
    setMenu(null);setExpanded(false);
    setSelectedId(title.id);
    const next = episodesOf(title).find((episode) => !episode.watch_completed_at);
    const season=title.seasons.find(s=>s.episodes.some(e=>e.id===next?.id))??title.seasons[0];
    setSeasonId(season?.id??null);writeDriveUrl({v:"media",t:title.id,s:season?.id??null,e:null});
    setPlayingId(null);
    setError(null);
  }

  function play(title: MediaTitle, episode: MediaEpisode) {
    setCountdown(null);
    setSelectedId(title.id);
    if(new URLSearchParams(location.search).get("t")!==title.id) selectTitle(title);
    const season=title.seasons.find(s=>s.episodes.some(e=>e.id===episode.id));
    setSeasonId(season?.id??null);writeDriveUrl({t:title.id,s:season?.id??null,e:episode.id},!!new URLSearchParams(location.search).get("e"));
    setPlayingId(episode.id);
    setError(null);
  }

  const titles = catalog?.titles ?? [];
  const selected = titles.find((title) => title.id === selectedId);
  const selectedEpisodes = selected ? episodesOf(selected) : [];
  const playing = selectedEpisodes.find((episode) => episode.id === playingId);
  useEffect(() => { if (!playing && windowMode.expanded) windowMode.leave(); }, [playing, windowMode.expanded, windowMode.leave]);
  const playingIndex = selectedEpisodes.findIndex((episode) => episode.id === playingId);
  const previousEpisode = selectedEpisodes[playingIndex - 1];
  const nextEpisode = selectedEpisodes[playingIndex + 1];
  const currentSeason = selected?.seasons.find((season) => season.id === seasonId) ?? selected?.seasons[0];
  const recent = titles.flatMap((title) => title.seasons.flatMap((season) => season.episodes
    .filter((episode) => !episode.watch_completed_at && (episode.watch_position_seconds ?? 0) > 0)
    .map((episode) => ({ title, season, episode }))))
    .sort((a, b) => (b.episode.watch_updated_at ?? "").localeCompare(a.episode.watch_updated_at ?? ""));
  const needle = normalize(query);
  const matches = (title: MediaTitle) => !needle || normalize(title.name).includes(needle)
    || episodesOf(title).some((episode) => normalize(episode.title).includes(needle));
  const visible = titles.filter((title) => {
    const episodes = episodesOf(title);
    const watched = episodes.filter((episode) => episode.watch_completed_at).length;
    const started = watched > 0 || episodes.some((episode) => (episode.watch_position_seconds ?? 0) > 0);
    const statusMatches = statusFilter === "all"
      || (statusFilter === "watchlist" && title.watchlist)
      || (statusFilter === "not_started" && !started)
      || (statusFilter === "in_progress" && started && watched < episodes.length)
      || (statusFilter === "completed" && watched === episodes.length);
    return (filter === "all" || title.kind === filter) && matches(title) && statusMatches;
  });
  const featured = recent[0] ?? (titles[0] ? {
    title: titles[0],
    episode: episodesOf(titles[0]).find((episode) => !episode.watch_completed_at) ?? episodesOf(titles[0])[0],
  } : null);
  const rootFolders = [...(catalog?.roots.series ?? []), ...(catalog?.roots.movies ?? [])];
  const needsSetup = catalog && (!catalog.roots.series.length || !catalog.roots.movies.length);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown === 0) {
      if (selected && nextEpisode) play(selected, nextEpisode);
      else setCountdown(null);
      return;
    }
    const timeout = setTimeout(() => setCountdown((value) => value === null ? null : value - 1), 1000);
    return () => clearTimeout(timeout);
  }, [countdown, selected, nextEpisode]);

  const home=!query.trim() && filter==="all" && statusFilter==="all";
  const resume=recent.find(item=>item.title.id===selected?.id)?.episode;
  const primaryEpisode=resume??selectedEpisodes.find(e=>!e.watch_completed_at)??selectedEpisodes[0];
  const organization=<div className={styles.organize}>
        <p>Na raiz do Drive, use uma pasta <strong>Séries</strong> e outra <strong>Filmes</strong>.</p>
        <ul><li>Séries → Nome da série → Temporada 1 → 01 - Episódio.mp4</li>
          <li>Filmes → Nome do filme → Nome do filme.mp4</li></ul>
        <p>Use números nos nomes para ordenar episódios e temporadas. Coloque uma imagem <strong>capa.jpg</strong>, <strong>capa.png</strong> ou <strong>capa.webp</strong> na pasta da série ou do filme para usar como capa.</p>
        {(catalog?.sources ?? []).length > 0 && <div className={styles.sources}>
          <h3>Pastas adicionadas</h3>{catalog!.sources.map((source) => <div key={source.folder_id}>
            <span>{source.name} · {source.kind === "series" ? "Série" : "Filmes"}</span>
            <button type="button" className="btn" disabled={busy} onClick={async () => {
              setBusy(true);
              try { setCatalog(await mediaApi.removeSource(source.folder_id)); }
              catch (err) { setError(err instanceof ApiError ? err.message : "Não foi possível remover a classificação."); }
              finally { setBusy(false); }
            }}>Remover classificação</button>
          </div>)}
        </div>}
        <div className={styles.actions}>{rootFolders.map((folder) =>
          <button type="button" className="btn" key={folder.id} onClick={() => onOpenFolder(folder.id)}><FolderIcon size={16} /> Abrir {folder.name}</button>)}
          {needsSetup && <button type="button" className="btn" disabled={busy} onClick={() => void reload(true)}>Criar pastas Séries e Filmes</button>}
        </div>
  </div>;
  function chooseSeason(id:string){setSeasonId(id);writeDriveUrl({s:id},true);setMenu(null);}
  return <div ref={panelRef} className={styles.panel}>
    {!selected && <PanelHeader title="Acervo local" className={styles.heading}><div className={styles.menuAnchor}>
      <button className="btn-icon" aria-label="Opções da coleção" aria-expanded={menu==="home"} onClick={()=>setMenu(menu==="home"?null:"home")}><MenuDotsIcon/></button>
      {menu==="home" && <ActionMenu title="Coleção" onClose={()=>setMenu(null)}>
        <button onClick={()=>{setMenu(null);setSourcePicker(true);}}>Adicionar pasta</button>
        <button disabled={busy} onClick={()=>{setMenu(null);void reload();}}>Atualizar coleção</button>
        <MyJamsButton className="btn"/><button onClick={()=>setMenu("organize")}>Como organizar</button></ActionMenu>}
    </div></PanelHeader>}
    {error && <p role="alert" className={styles.error}><Mascot glyph="alert" size={40}/>{error}</p>}
    {!catalog && (busy ? <Loading label="Carregando coleção"/> : <button className="btn" onClick={()=>void reload()}>Atualizar coleção</button>)}
    {playing && selected ? <section className={styles.watch}><OfflineLink series={selected.kind==="series"?{id:selected.id,name:selected.name}:undefined} src={filesApi.streamUrl(playing.id)} title={[selected.name,episodeCode(selected,playing),playing.title].filter(Boolean).join(" · ")}/>
      <div ref={playerFrame} data-player-window={windowMode.expanded} className={styles.playerFrame}>
        <VideoPlayer windowMode={windowMode} key={playing.id} fileId={playing.id} title={playing.title}
          className={styles.video} onProgress={applyProgress}
          onBack={closeEpisode} onPrevious={previousEpisode?()=>play(selected,previousEpisode):undefined}
          onNext={nextEpisode?()=>play(selected,nextEpisode):undefined}
          artwork={selected.cover_file_id?filesApi.streamUrl(selected.cover_file_id):undefined}
          showName={selected.name} episodeLabel={[episodeCode(selected,playing),playing.title].filter(Boolean).join(" · ")}
          overlay={countdown!==null && nextEpisode && <div className={styles.autoNext} role="status">
            <div className={styles.nextArt}>{artwork(selected)}</div><span>Próximo: {nextEpisode.title} · {countdown}s</span>
            <button className="btn btn-primary" onClick={()=>play(selected,nextEpisode)}>Assistir agora</button>
            <button className="btn" onClick={()=>setCountdown(null)}>Cancelar</button></div>}
          onEnded={() => { if (autoNext && nextEpisode) setCountdown(8); }} />
      </div>
      <label className={styles.autoNextOption}><input type="checkbox" checked={autoNext} onChange={(event) => {
        setAutoNext(event.target.checked);
        if (!event.target.checked) setCountdown(null);
        try { localStorage.setItem("rwz-auto-next",event.target.checked ? "on" : "off"); } catch {}
      }} /> Reproduzir próximo episódio automaticamente</label>
      <div className={styles.watchMeta}><div><p className={styles.seasonName}>{currentSeason?.name}</p>
        <h2>{playing.title}</h2><p className={styles.subtitle}>{progressLabel(playing)}</p></div>
      </div>
    </section> : selected ? <section>
      <button type="button" className={styles.back} onClick={closeTitle}>← Voltar à coleção</button>
      <div className={styles.detailHero}>
        {selected.cover_file_id && <div className={styles.blurred} style={{backgroundImage:"url("+filesApi.streamUrl(selected.cover_file_id)+")"}}/>}
        <div className={styles.detailPoster} data-tone={selected.kind}>{artwork(selected)}</div>
        <div className={styles.detailCopy}>
          <h2>{selected.name}</h2>
          {selected.description && <><p className={styles.description} data-expanded={expanded}>{selected.description}</p><button className="btn btn-ghost" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Ver menos":"Ver mais"}</button></>}
          <p className={styles.subtitle}>{selectedEpisodes.filter((e) => e.watch_completed_at).length} de {selectedEpisodes.length} assistidos</p>
        </div>
        <div className={styles.detailActions}><button type="button" className="btn btn-primary" disabled={!primaryEpisode} onClick={()=>play(selected,primaryEpisode)}><PlayIcon/>{resume ? ["Continuar",episodeCode(selected,resume)].filter(Boolean).join(" ")+" · "+formatDuration(resume.watch_position_seconds??0) : selectedEpisodes.length && selectedEpisodes.every(e=>e.watch_completed_at)?"Assistir de novo":"Assistir"}</button>
          <button className="btn" aria-pressed={selected.watchlist} disabled={busy} onClick={()=>void toggleWatchlist(selected)}><StarIcon size={16}/>Quero assistir</button>
          {primaryEpisode && <CreateJamButton fileId={primaryEpisode.id} className="btn" label="Jam"/>}
          <div className={styles.menuAnchor}><button className="btn-icon" aria-label="Opções do título" aria-expanded={menu==="title"} onClick={()=>setMenu(menu==="title"?null:"title")}><MenuDotsIcon/></button>
            {menu==="title" && <ActionMenu title={selected.name} onClose={()=>setMenu(null)}><button onClick={()=>onOpenFolder(selected.folder_id)}>Abrir no Drive</button><button onClick={()=>{setMenu(null);setEditing(true);}}>Editar título e episódios</button>
              {selected.kind==="movie" && primaryEpisode && <button disabled={updatingId!==null} aria-pressed={!!primaryEpisode.watch_completed_at}
                onClick={()=>{setMenu(null);void toggleWatched(primaryEpisode);}}>{primaryEpisode.watch_completed_at?"Desmarcar assistido":"Marcar como assistido"}</button>}
            </ActionMenu>}</div>
        </div>
      </div>
      {selected.kind==="series" && <><div className={styles.seasons}>
        {selected.seasons.length>10 ? <button className="btn" onClick={()=>setMenu("seasons")}>{currentSeason?.name}</button> : <div className="chips">{selected.seasons.map(season=><button className="chip" key={season.id} aria-pressed={currentSeason?.id===season.id} onClick={()=>chooseSeason(season.id)}>{season.name}</button>)}</div>}
      </div>
      <ol className={styles.episodes}>
        {currentSeason?.episodes.map((episode, index) => <li key={episode.id} className={styles.episode}>
          <button type="button" className={styles.episodePlay} onClick={() => play(selected, episode)}>
            <span className={styles.episodeNumber}>{String(index + 1).padStart(2, "0")}</span>
            <span className={styles.episodeName}><strong>{episode.title}</strong><small>{episode.duration_seconds?Math.ceil(episode.duration_seconds/60)+" min":progressLabel(episode)}</small><ProgressBar episode={episode} /></span>

          </button>
          <button type="button" className={styles.watchedButton} disabled={updatingId !== null}
            aria-label={(episode.watch_completed_at ? "Desmarcar assistido em " : "Marcar como assistido: ") + episode.title}
            aria-pressed={!!episode.watch_completed_at} onClick={() => void toggleWatched(episode)}>
            {updatingId === episode.id ? <span className="spinner"/> : <CheckIcon/>}
          </button>
          <OfflineLink compact series={{id:selected.id,name:selected.name}} src={filesApi.streamUrl(episode.id)} title={[selected.name,episodeCode(selected,episode),episode.title].join(" · ")}/>
        </li>)}
      </ol></>}
    </section> : catalog && <>
      <div className={styles.filtersBar}><div className="chips" aria-label="Filtrar coleção">
        {([["all","Tudo"],["series","Séries"],["movie","Filmes"],["in_progress","Em andamento"],["watchlist","Quero assistir"],["completed","Concluídos"],["not_started","Não comecei"]] as const).map(([value,label])=><button className="chip" key={value} aria-pressed={(filter!=="all"?filter:statusFilter)===value} onClick={()=>{
          setFilter(value==="series"||value==="movie"?value:"all");setStatusFilter(["series","movie"].includes(value)?"all":value);writeDriveUrl({filter:value==="all"?null:value},true);
        }}>{label}</button>)}
      </div></div>
      {home && featured?.episode && <section className={styles.hero}><div className={styles.heroArt}>{artwork(featured.title)}</div>
        <div className={styles.heroCopy}><h2>{featured.title.name}</h2><p>{[episodeCode(featured.title,featured.episode),formatDuration(featured.episode.watch_position_seconds??0)].filter(Boolean).join(" · ")}</p><div className={styles.actions}>
        <button className="btn btn-primary" onClick={()=>play(featured.title,featured.episode)}><PlayIcon/>{recent.length?"Continuar assistindo":"Assistir"}</button>
        <button className="btn" onClick={()=>selectTitle(featured.title)}>Ver detalhes</button></div></div></section>}
      {home && recent.length>0 && <Carousel title="Continue assistindo" wide>{recent.map(({title,episode})=><button key={episode.id} className={styles.continueCard} onClick={()=>play(title,episode)}>
        <div className={styles.continueArt}>{artwork(title)}<ProgressBar episode={episode}/></div><div className={styles.continueCopy}><strong>{title.name}</strong>
        <small>{[episodeCode(title,episode),episode.watch_duration_seconds ? "faltam "+Math.ceil(Math.max(0,episode.watch_duration_seconds-(episode.watch_position_seconds??0))/60)+" min" : progressLabel(episode)].filter(Boolean).join(" · ")}</small></div></button>)}</Carousel>}
      {home ? (["Quero assistir","Séries","Filmes"] as const).map((label,i)=>{
        const items=titles.filter(t=>i===0?t.watchlist:t.kind===(i===1?"series":"movie"));
        return items.length>0 && <Carousel title={label} key={label}>{items.map(t=><TitleCard key={t.id} title={t} selectTitle={selectTitle}/>)}</Carousel>;
      }) : <div className={styles.titleGrid}>{visible.map(t=><TitleCard key={t.id} title={t} selectTitle={selectTitle}/>)}</div>}
      {!visible.length && <div className={styles.empty}><Mascot glyph={titles.length?"search":"folder"} size={88}/><h2>{titles.length?"Nenhum título encontrado":"Como organizar minha coleção?"}</h2>{titles.length?<p>Tente outro nome ou filtro.</p>:organization}</div>}
    </>}
    {menu==="organize" && <Sheet title="Como organizar minha coleção?" onClose={()=>setMenu(null)}>{organization}</Sheet>}
    {menu==="seasons" && selected && <Sheet title="Escolher temporada" onClose={()=>setMenu(null)}><div className="sheet-menu">{selected.seasons.map(s=><button key={s.id} aria-pressed={s.id===currentSeason?.id} onClick={()=>chooseSeason(s.id)}>{s.name}</button>)}</div></Sheet>}
    {editing && selected && <MediaEditor title={selected} onCancel={() => setEditing(false)}
      onSaved={(data) => { setCatalog(data); setEditing(false); }} />}
    {sourcePicker && <DrivePicker mode="folder" onCancel={() => setSourcePicker(false)}
      onFolder={(folder) => { setSourceFolder(folder); setSourcePicker(false); }} />}
    {sourceFolder && <Sheet title={sourceFolder.name} onClose={()=>{if(!busy)setSourceFolder(null);}}>
      <form className={dialogs.form}
        onClick={(event) => event.stopPropagation()} onSubmit={registerSource}>
        
        <label>Organizar como<select value={sourceKind} onChange={(event) => setSourceKind(event.target.value as "series" | "movies")}>
          <option value="series">Uma série, com temporadas dentro da pasta</option>
          <option value="movies">Uma coleção de filmes</option></select></label>
        <p className={dialogs.hint}>Os arquivos desta pasta entram no catálogo da sua conta.</p>
        {error && <p className={dialogs.error}>{error}</p>}
        <div className={dialogs.actions}><button type="button" className="btn" disabled={busy} onClick={() => setSourceFolder(null)}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Adicionando…" : "Adicionar à coleção"}</button></div>
      </form>
    </Sheet>}
  </div>;
}
