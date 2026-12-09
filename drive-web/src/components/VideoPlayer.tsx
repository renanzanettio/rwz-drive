"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, filesApi, mediaApi, type VideoDetails, type WatchProgress } from "@/lib/api-client";
import styles from "./VideoPlayer.module.css";
import { bindMediaSession } from "@/lib/media-session";
import { formatDuration } from "@/lib/format";
import { Sheet } from "./Sheet";
import {useCinemaProgress} from "@/lib/cinema-progress";
import { apiUrl } from "@/lib/cinema";
import { usePlayerWindow } from "./usePlayerWindow";
import { BackIcon, PlayerIcon } from "./icons";
import { CreateJamButton } from "./JamActions";

export function VideoPlayer({
  fileId,
  title,
  className,
  onProgress,
  onEnded,
  live, windowMode, onBack, onPrevious, onNext, episodeLabel, artwork, showName, extraControls, overlay, onFullscreen, onSurfaceTap,
}: {
  fileId: string;
  title: string;
  className?: string;
  onProgress?: (progress: WatchProgress) => void;
  onEnded?: () => void;
  onBack?:()=>void; onPrevious?:()=>void; onNext?:()=>void;
  episodeLabel?:string; artwork?:string; showName?:string; extraControls?:React.ReactNode; overlay?:React.ReactNode; onFullscreen?:()=>void; onSurfaceTap?:()=>void;
  windowMode?: ReturnType<typeof usePlayerWindow>;
  live?: { external?:boolean; channelId: string; position: number; receivedAt: number };
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useCinemaProgress(videoRef,live?.external?fileId:"",true,"","","");
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const liveRef = useRef(live);
  liveRef.current = live;
  const [details, setDetails] = useState<VideoDetails | null>(null);
  const [subtitle, setSubtitle] = useState("");
  const [subtitleSize, setSubtitleSize] = useState("22");
  const [subtitleColor, setSubtitleColor] = useState("#ffffff");
  const [delay, setDelay] = useState(0);
  const [delayInput, setDelayInput] = useState("0");
  const [speed, setSpeed] = useState("1");
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [uploading, setUploading] = useState(false);
  const [pipAvailable, setPipAvailable] = useState(false);
  const cueTimes = useRef(new WeakMap<TextTrackCue, { start: number; end: number }>());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = videoRef.current!;
    let disposed = false;
    let stopped = false;
    let ready = false;
    let interacted = false;
    let restoring = false;
    let savedPosition = 0;
    let savedEnded = false;
    let revision: string | null = null;
    let initialPosition = 0;
    let pending: { position: number; duration: number; ended: boolean; keepalive: boolean } | null = null;
    let saving = false;

    setError(null);
    setLoading(true);

    async function flush() {
      if (saving || !pending || stopped) return;
      const snapshot = pending;
      pending = null;
      saving = true;
      try {
        const progress = await filesApi.saveProgress(fileId, snapshot.position, snapshot.duration, {
          expectedUpdatedAt: revision,
          completed: snapshot.ended ? true : undefined,
          keepalive: snapshot.keepalive,
        });
        revision = progress.updated_at;
        savedPosition = snapshot.position;
        savedEnded = snapshot.ended;
        onProgressRef.current?.(progress);
        if (!disposed) setError(null);
      } catch (err) {
        if (err instanceof ApiError && [401, 403, 409].includes(err.status)) stopped = true;
        else pending ??= snapshot;
        if (!disposed) setError(err instanceof ApiError ? err.message : "Não foi possível salvar o progresso. Tentando novamente…");
      } finally {
        saving = false;
      }
      // Um novo checkpoint pode ter chegado enquanto a gravação estava em andamento.
      if (pending && !stopped && pending !== snapshot) void flush();
    }

    function persist(force = false, keepalive = false) {
      if (liveRef.current || stopped || !ready || !interacted || video.error || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const position = video.currentTime;
      if (video.ended === savedEnded && Math.abs(position - savedPosition) < (force ? 0.1 : 5) && !pending) return;
      pending = { position, duration: video.duration, ended: video.ended, keepalive };
      void flush();
    }

    const metadata = () => {
      const clock = liveRef.current;
      if (clock) initialPosition = clock.position + (Date.now() - clock.receivedAt) / 1000;
      if (initialPosition > 0 && initialPosition < video.duration) {
        restoring = true;
        video.currentTime = initialPosition;
      }
      video.playbackRate = liveRef.current ? 1 : Number(speedRef.current);
      video.defaultPlaybackRate = video.playbackRate;
      ready = true;
      setLoading(false);
      if (!clock?.external && Number.isFinite(video.duration) && video.duration > 0 && video.duration <= 86400) {
        mediaApi.updateVideo(fileId, { duration_seconds: video.duration }).catch(() => {});
      }
    };
    const playing = () => {
      window.dispatchEvent(new CustomEvent("rwz-media-play",{detail:{source:"drive-video"}}));
      interacted = true;
      const clock = liveRef.current;
      if (clock) {
        const position = clock.position + (Date.now() - clock.receivedAt) / 1000;
        if (Math.abs(video.currentTime-position) > 3 && position < video.duration) video.currentTime = position;
      }
    };
    const seeked = () => {
      if (restoring) restoring = false;
      else {
        interacted = true;
        persist(true);
      }
    };
    const pause = () => persist(true);
    const ended = () => { interacted = true; persist(true); onEndedRef.current?.(); };
    const hidden = () => { if (document.hidden) persist(true, true); };
    const pagehide = () => persist(true, true);
    const otherMedia=(event:Event)=>{if((event as CustomEvent).detail?.source!=="drive-video")video.pause();};
    const failed = () => {
      if (!disposed) {
        setLoading(false);
        setError("Não foi possível reproduzir este vídeo. Confira o arquivo e se o navegador suporta o formato.");
      }
    };

    video.addEventListener("loadedmetadata", metadata);
    video.addEventListener("playing", playing);
    video.addEventListener("seeked", seeked);
    video.addEventListener("pause", pause);
    video.addEventListener("ended", ended);
    video.addEventListener("error", failed);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("rwz-media-play",otherMedia);
    const interval = setInterval(() => { if (!video.paused || pending) persist(); }, 5000);

    const checkpoint = liveRef.current ? Promise.resolve({ updated_at: null, completed_at: null, position_seconds: 0 })
      : filesApi.getProgress(fileId);
    checkpoint.then((progress) => {
      if (disposed) return;
      revision = progress.updated_at;
      initialPosition = progress.completed_at ? 0 : progress.position_seconds;
      savedPosition = initialPosition;
      video.src = liveRef.current?.external ? apiUrl("/items/"+fileId+"/video") : filesApi.streamUrl(fileId);
    }).catch((err) => {
      if (disposed) return;
      setLoading(false);
      setError(err instanceof ApiError ? err.message : "Não foi possível carregar o ponto de retomada.");
    });

    return () => {
      persist(true, true);
      disposed = true;
      clearInterval(interval);
      video.removeEventListener("loadedmetadata", metadata);
      video.removeEventListener("playing", playing);
      video.removeEventListener("seeked", seeked);
      video.removeEventListener("pause", pause);
      video.removeEventListener("ended", ended);
      video.removeEventListener("error", failed);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("rwz-media-play",otherMedia);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [fileId, attempt]);

  useEffect(() => {
    let active = true;
    setDetails(null);
    setSubtitle("");
    if(liveRef.current?.external)return;
    mediaApi.video(fileId).then((data) => { if (active) setDetails(data); }).catch(() => {});
    return () => { active = false; };
  }, [fileId]);

  useEffect(() => {
    const video=videoRef.current as HTMLVideoElement & {webkitSupportsPresentationMode?:(mode:string)=>boolean};
    setPipAvailable(Boolean(document.pictureInPictureEnabled || video?.webkitSupportsPresentationMode?.("picture-in-picture")));
    try {
      const saved = JSON.parse(localStorage.getItem("rwz-player-options") || "{}");
      if (["16","22","30"].includes(saved.size)) setSubtitleSize(saved.size);
      if (["#ffffff","#ffff00","#00ffff"].includes(saved.color)) setSubtitleColor(saved.color);
      if (["0.5","0.75","1","1.25","1.5","2"].includes(saved.speed)) setSpeed(saved.speed);
    } catch {}
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = live ? 1 : Number(speed);
      videoRef.current.defaultPlaybackRate = videoRef.current.playbackRate;
    }
    try { localStorage.setItem("rwz-player-options", JSON.stringify({ size: subtitleSize, color: subtitleColor, speed })); } catch {}
  }, [speed, subtitleSize, subtitleColor, live]);

  function applySubtitles() {
    const tracks = videoRef.current?.querySelectorAll("track");
    tracks?.forEach((element) => {
      const track = element.track;
      track.mode = element.dataset.subtitleId === subtitle ? "showing" : "disabled";
      if (track.cues) for (const cue of Array.from(track.cues)) {
        let original = cueTimes.current.get(cue);
        if (!original) {
          original = { start: cue.startTime, end: cue.endTime };
          cueTimes.current.set(cue, original);
        }
        cue.startTime = Math.max(0, original.start + delay);
        cue.endTime = Math.max(cue.startTime + 0.01, original.end + delay);
      }
    });
  }
  useEffect(() => { applySubtitles(); }, [subtitle, delay, details]);

  const [sessionActive,setSessionActive]=useState(false);
  const [paused,setPaused]=useState(true);
  const [visible,setVisible]=useState(true);
  const [settings,setSettings]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [buffering,setBuffering]=useState(false);
  const [position,setPosition]=useState(0);
  const [duration,setDuration]=useState(0);
  const [feedback,setFeedback]=useState("");
  const localWindow = usePlayerWindow(containerRef);
  const playerWindow = windowMode ?? localWindow;
  const hideTimer=useRef<number>();
  const [volume,setVolume]=useState(1);
  const tapTimer=useRef<number>();
  const tapZone=useRef(0);
  const callbacks=useRef({onPrevious,onNext,onFullscreen});
  callbacks.current={onPrevious,onNext,onFullscreen};
  const isLive=!!live;
  function scheduleHide() {
    clearTimeout(hideTimer.current);
    hideTimer.current=window.setTimeout(()=>setVisible(false),3000);
  }
  function showControls(){setVisible(true);scheduleHide();}
  useEffect(()=>{
    const other=(e:Event)=>{if((e as CustomEvent).detail?.source!=="drive-video")setSessionActive(false);};
    window.addEventListener("rwz-media-play",other);return()=>window.removeEventListener("rwz-media-play",other);
  },[]);
  function start(){void videoRef.current?.play().catch(()=>setBlocked(true));}
  function toggle(){const video=videoRef.current;if(video?.paused) start();else video?.pause();}
  useEffect(()=>{
    if(paused || loading || buffering || error || settings) return;
    scheduleHide();
    return ()=>clearTimeout(hideTimer.current);
  },[paused,loading,buffering,error,settings]);
  useEffect(()=>()=>clearTimeout(hideTimer.current),[]);
  useEffect(()=>{if(!feedback)return;const timer=setTimeout(()=>setFeedback(""),650);return()=>clearTimeout(timer);},[feedback]);
  useEffect(()=>()=>clearTimeout(tapTimer.current),[]);
  function tap(event:React.MouseEvent<HTMLButtonElement>){
    onSurfaceTap?.();
    if(event.detail===0){if(isLive)showControls();else toggle();return;}
    const bounds=event.currentTarget.getBoundingClientRect();
    const zone=Math.floor(3*(event.clientX-bounds.left)/bounds.width);
    if(tapTimer.current && tapZone.current===zone){
      clearTimeout(tapTimer.current);tapTimer.current=undefined;
      if(!isLive){if(zone===1) toggle();else {seek(zone===0?-10:10);setFeedback(zone===0?"−10":"+10");}}
      showControls();return;
    }
    clearTimeout(tapTimer.current);tapZone.current=zone;
    tapTimer.current=window.setTimeout(()=>{setVisible(value=>!value);scheduleHide();tapTimer.current=undefined;},250);
  }
  useEffect(()=>{
    if(!sessionActive)return;
    const video=videoRef.current!;
    return bindMediaSession(video,{title,artist:showName,artwork},{
      play:start,pause:()=>video.pause(),
      previous:onPrevious?()=>callbacks.current.onPrevious?.():undefined,
      next:onNext?()=>callbacks.current.onNext?.():undefined,
      seek:isLive?undefined:time=>{if(Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,time));}
    });
  },[sessionActive,fileId,title,showName,artwork,isLive,!!onPrevious,!!onNext]);
  useEffect(()=>{
    if(paused || !navigator.wakeLock)return;
    let active=true;
    let ticket=0;
    let lock:WakeLockSentinel|null=null;
    async function acquire(){
      if(document.hidden || (lock && !lock.released))return;
      const id=++ticket;
      try{const next=await navigator.wakeLock.request("screen");if(!active || id!==ticket)await next.release();else lock=next;}catch{}
    }
    void acquire();document.addEventListener("visibilitychange",acquire);
    return()=>{active=false;void lock?.release().catch(()=>{});document.removeEventListener("visibilitychange",acquire);};
  },[paused]);
  useEffect(()=>{
    const video=videoRef.current!;
    const orientation=screen.orientation as ScreenOrientation & {lock?:(mode:string)=>Promise<void>};
    const lock=()=>{try{void orientation?.lock?.("landscape").catch(()=>{});}catch{}};
    const unlock=()=>{try{orientation?.unlock();}catch{}};
    const change=()=>{if(document.fullscreenElement?.contains(video))lock();else unlock();};
    document.addEventListener("fullscreenchange",change);video.addEventListener("webkitbeginfullscreen",lock);video.addEventListener("webkitendfullscreen",unlock);
    return()=>{document.removeEventListener("fullscreenchange",change);video.removeEventListener("webkitbeginfullscreen",lock);video.removeEventListener("webkitendfullscreen",unlock);};
  },[]);
  async function fullscreen() {
    if(containerRef.current?.closest("[data-player-window=true]")) playerWindow.leave();
    if(callbacks.current.onFullscreen){callbacks.current.onFullscreen();return;}
    const video=videoRef.current as HTMLVideoElement & {webkitEnterFullscreen?:()=>void};
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if(containerRef.current?.requestFullscreen) await containerRef.current.requestFullscreen();
      else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
      else setError("Tela cheia indisponível neste navegador.");
    } catch { setError("Tela cheia indisponível neste navegador."); }
  }
  async function pip() {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if(document.pictureInPictureEnabled)await videoRef.current?.requestPictureInPicture();
      else {
        const video=videoRef.current as HTMLVideoElement & {webkitPresentationMode?:string;webkitSetPresentationMode?:(mode:string)=>void};
        video.webkitSetPresentationMode?.(video.webkitPresentationMode==="picture-in-picture"?"inline":"picture-in-picture");
      }
    } catch { setError("Picture-in-picture indisponível para este vídeo."); }
  }
  function seek(seconds: number) {
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + seconds));
  }
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || (event.target as HTMLElement)?.closest("dialog[open],input,textarea,select,button,[contenteditable]")) return;
      const video = videoRef.current;
      if (!video) return;
      if ([" ","ArrowLeft","ArrowRight"].includes(event.key)) event.preventDefault();
      if (event.key === " ") {
        if (video.paused) start(); else video.pause();
      }
      if (!liveRef.current && event.key === "ArrowLeft") seek(-10);
      if (!liveRef.current && event.key === "ArrowRight") seek(10);
      if (event.key.toLowerCase() === "f") void fullscreen();
      if (event.key.toLowerCase() === "m") video.muted = !video.muted;
    };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, []);

  async function uploadSubtitle(file: File) {
    if (!details) return;
    if (!/\.(srt|vtt)$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
      setError("Use uma legenda SRT ou VTT de até 2 MB.");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await filesApi.uploadSingle(file, details.file.folder_id);
      const next = await mediaApi.addSubtitle(fileId, uploaded.id, file.name.replace(/\.[^.]+$/, ""));
      setDetails(next);
      setSubtitle(uploaded.id);
    } catch (err) { setError(err instanceof Error ? err.message : "Não foi possível enviar a legenda."); }
    finally { setUploading(false); }
  }

  const show=visible||paused||loading||buffering||!!error||settings;
  function changeDelay(value:number){
    const next=Math.max(-60,Math.min(60,value));setDelay(next);setDelayInput(String(next));
  }
  return <div ref={containerRef} data-player-window={localWindow.expanded} className={styles.player} onPointerMove={e=>{if(e.pointerType==="mouse" && !tapTimer.current)showControls();}}
    onFocusCapture={showControls} style={{"--subtitle-size":subtitleSize+"px","--subtitle-color":subtitleColor} as React.CSSProperties}>
    <video ref={videoRef} autoPlay playsInline preload="metadata" poster={artwork} aria-label={title} className={className}
      onLoadedMetadata={e=>{setDuration(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0);}}
      onCanPlay={()=>setBuffering(false)}
      onLoadedData={()=>{if(videoRef.current?.paused && videoRef.current.autoplay)start();}}
      onPlaying={()=>{setSessionActive(true);setPaused(false);setBlocked(false);setBuffering(false);showControls();}}
      onPause={()=>{setPaused(true);setVisible(true);setBuffering(false);}}
      onWaiting={()=>setBuffering(true)} onVolumeChange={e=>setVolume(e.currentTarget.muted?0:e.currentTarget.volume)}
      onTimeUpdate={e=>setPosition(Math.floor(e.currentTarget.currentTime))}>
      {details?.subtitles.map(track=><track key={track.id} kind="subtitles" label={track.label} data-subtitle-id={track.id} src={mediaApi.subtitleUrl(fileId,track.id)} onLoad={applySubtitles}/>)}
    </video>
    <button className={styles.touch} aria-label="Mostrar controles de reprodução" onClick={tap}/>
    <div className={styles.chrome} data-visible={show}>
      <div className={styles.top}>
        {onBack && <button aria-label="Voltar" onClick={onBack}><BackIcon/></button>}
        <div className={styles.caption}><strong>{showName??title}</strong>{episodeLabel && <small>{episodeLabel}</small>}</div>
        <CreateJamButton label="Jam" fileId={fileId} channelId={live?.channelId} position={()=>videoRef.current?.currentTime??0}/>
        <button aria-label="Legendas" onClick={()=>setSettings(true)}>CC</button>
        <button aria-label="Ajustes do vídeo" onClick={()=>setSettings(true)}><PlayerIcon name="settings"/></button>
      </div>
      <div className={styles.center}>
        {!live && onPrevious && <button aria-label="Episódio anterior" onClick={onPrevious}><PlayerIcon name="previous"/></button>}
        {!live && <button aria-label="Voltar 10 segundos" onClick={()=>seek(-10)}>−10</button>}
        <button className={styles.play} aria-label={paused?"Reproduzir":"Pausar"} onClick={toggle}><PlayerIcon size={28} name={paused?"play":"pause"}/></button>
        {!live && <button aria-label="Avançar 10 segundos" onClick={()=>seek(10)}>+10</button>}
        {!live && onNext && <button aria-label="Próximo episódio" onClick={onNext}><PlayerIcon name="next"/></button>}
      </div>
      <div className={styles.bottom}>
        {!live && <input className={styles.seek} type="range" aria-label="Posição do vídeo" min={0} max={duration||1} value={Math.min(position,duration||1)} step=".1" disabled={!duration} onChange={e=>{videoRef.current!.currentTime=Number(e.target.value);}}/>}
        <div className={styles.tools}>
          {live ? <><b className={styles.live}>Ao vivo</b><button onClick={()=>{const v=videoRef.current!,c=liveRef.current!;if(Number.isFinite(v.duration))v.currentTime=Math.max(0,Math.min(v.duration-.1,c.position+(Date.now()-c.receivedAt)/1000));start();}}>Retomar ao vivo</button></> : <small>{formatDuration(position)} / {formatDuration(duration)}</small>}
          {extraControls}
          {pipAvailable && <button aria-label="Miniatura (PiP)" onClick={pip}><PlayerIcon name="pip"/></button>}
          <button aria-label={playerWindow.expanded?"Sair do modo janela":"Tela cheia na janela"} title="Tela cheia na janela" aria-pressed={playerWindow.expanded} onClick={playerWindow.toggle}><PlayerIcon name="window"/></button>
          <button aria-label="Tela cheia" onClick={fullscreen}><PlayerIcon name="fullscreen"/></button>
        </div>
      </div>
    </div>
    {feedback && <b className={styles.feedback} role="status">{feedback}</b>}
    {(loading||buffering) && !error && <div className={styles.loading} role="status" aria-label="Carregando vídeo"><span className="spinner"/></div>}
    {blocked && !error && <button className={styles.blocked} onClick={start}>Toque para assistir</button>}
    {error && <div className={styles.error} role="alert"><p>{error}</p><button className="btn" onClick={()=>{setBuffering(false);setAttempt(v=>v+1);}}>Tentar de novo</button>{!live?.external&&<a className="btn" href={filesApi.downloadUrl(fileId)}>Baixar arquivo</a>}</div>}
    {overlay}
    {settings && <Sheet title="Legendas e aparência" onClose={()=>setSettings(false)}><div className={styles.settings}>
          <label>Legenda<select value={subtitle} onChange={(event) => setSubtitle(event.target.value)}>
            <option value="">Desativada</option>{details?.subtitles.map((track) => <option key={track.id} value={track.id}>{track.label}</option>)}
          </select></label>
          <button type="button" disabled={!details || uploading} onClick={() => subtitleInputRef.current?.click()}>{uploading ? "Enviando…" : "Carregar SRT/VTT"}</button>
          <input ref={subtitleInputRef} type="file" accept=".srt,.vtt" hidden onChange={(event) => {
            const file = event.target.files?.[0]; if (file) void uploadSubtitle(file); event.target.value = "";
          }} />
      <fieldset><legend>Tamanho</legend>{[["16","Pequena"],["22","Média"],["30","Grande"]].map(([v,label])=><button key={v} className="chip" aria-pressed={subtitleSize===v} onClick={()=>setSubtitleSize(v)}>{label}</button>)}</fieldset>
      <fieldset><legend>Cor</legend>{[["#ffffff","Branco"],["#ffff00","Amarelo"],["#00ffff","Ciano"]].map(([v,label])=><button key={v} aria-label={label} aria-pressed={subtitleColor===v} className="chip" onClick={()=>setSubtitleColor(v)}><i style={{background:v}}/>{label}</button>)}</fieldset>
      <fieldset><legend>Atraso da legenda (s)</legend><button className="btn" onClick={()=>changeDelay(delay-.5)}>−0,5</button>
      <input aria-label="Atraso em segundos" type="number" min="-60" max="60" step=".5" value={delayInput} onChange={e=>{setDelayInput(e.target.value);setDelay(Math.max(-60,Math.min(60,Number(e.target.value)||0)));}} onBlur={()=>setDelayInput(String(delay))}/>
      <button className="btn" onClick={()=>changeDelay(delay+.5)}>+0,5</button></fieldset>
      {!live && <fieldset><legend>Velocidade</legend>{["0.5","0.75","1","1.25","1.5","2"].map(v=><button className="chip" key={v} aria-pressed={speed===v} onClick={()=>setSpeed(v)}>{v.replace(".",",")}×</button>)}</fieldset>}
      <label>Volume<input type="range" min="0" max="1" step=".05" value={volume} onChange={e=>{videoRef.current!.muted=false;videoRef.current!.volume=Number(e.target.value);}}/></label>
    </div></Sheet>}
  </div>;
}
