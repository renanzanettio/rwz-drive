"use client";
import {useEffect,useRef,type RefObject} from "react";
import {api,apiUrl} from "./cinema";
export interface CinemaMark {video_id:string;position:number;duration:number;finished:number;updated_at:number}
interface Playback {session:string;position:number;finished:number}
export function useCinemaProgress(ref:RefObject<HTMLVideoElement>,id:string,live:boolean,title:string,catalog:string,provider:string,onSave?:(p:number,d:number,f:boolean)=>void) {
  const notify=useRef(onSave);notify.current=onSave;
  useEffect(()=>{
    const v=ref.current;
    if(!id||!v)return;
    const video=v;
    let active=true,started=false,ready=false,ticket:Playback|undefined,sequence=0,lastSent=-1;
    let marked=false;
    let last={position:0,duration:0,finished:false};
    function sample(){
      if(!ready||!Number.isFinite(video.duration)||video.duration<=0||video.seeking||video.error)return false;
      last={position:video.currentTime,duration:video.duration,finished:marked||video.ended};
      return true;
    }
    function send(force=false,keepalive=false){
      if(!ticket||!ready||last.duration<=0||last.position<=0&&!last.finished)return;
      if(!force&&Math.abs(last.position-lastSent)<5)return;
      const snapshot={...last,session:ticket.session,sequence:++sequence};
      lastSent=last.position;
      void fetch(apiUrl("/history"),{method:"PUT",keepalive,headers:{"Content-Type":"application/json"},body:JSON.stringify(snapshot)})
        .then(r=>{if(!r.ok)throw new Error();if(active&&snapshot.sequence===sequence)notify.current?.(snapshot.position,snapshot.duration,snapshot.finished);})
        .catch(()=>{if(sequence===snapshot.sequence)lastSent=-1;});
    }
    function restore(){
      if(!active||ready||!ticket||!Number.isFinite(video.duration)||video.duration<=0)return;
      if(!live&&!ticket.finished&&ticket.position>0&&ticket.position<video.duration)video.currentTime=ticket.position;
      ready=true;
    }
    function begin(){
      if(started)return;
      started=true;void api<Playback>("/items/"+id+"/session","POST",{title_id:title,catalog_id:catalog,provider_id:provider})
        .then(value=>{ticket=value;restore();}).catch(()=>{started=false;});
    }
    const tick=()=>{if(!started&&!video.paused)begin();if(sample())send();};
    const flush=()=>{if(sample())send(true,true);};
    const finish=()=>{marked=true;flush();};
    video.addEventListener("rwz-finish",finish);
    const hidden=()=>{if(document.hidden)flush();};
    video.addEventListener("playing",begin);video.addEventListener("loadedmetadata",restore);
    for(const event of ["pause","ended","seeked"])video.addEventListener(event,flush);
    video.addEventListener("timeupdate",tick);window.addEventListener("pagehide",flush);document.addEventListener("visibilitychange",hidden);
    if(!live||!video.paused)begin();
    return()=>{
      active=false;sample();send(true,true);
      video.removeEventListener("rwz-finish",finish);
      video.removeEventListener("playing",begin);video.removeEventListener("loadedmetadata",restore);
      for(const event of ["pause","ended","seeked"])video.removeEventListener(event,flush);
      video.removeEventListener("timeupdate",tick);window.removeEventListener("pagehide",flush);document.removeEventListener("visibilitychange",hidden);
    };
  },[ref,id,live,title,catalog,provider]);
}
