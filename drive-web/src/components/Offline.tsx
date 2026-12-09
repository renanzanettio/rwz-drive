"use client";
import {useEffect} from "react";
import {DownloadIcon} from "./icons";
import {getImpersonation} from "@/lib/impersonation";
export function OfflineAccount({id}:{id:string}){
  useEffect(()=>{
    localStorage.setItem("rwz-offline-owner",id);
    navigator.serviceWorker?.register("/rwz-worker.js").catch(()=>{});
  },[id]);return null;
}
export function OfflineLink({src,title,kind="video",mediaKey,series,compact=false}:{src:string;title:string;kind?:"video"|"audio";mediaKey?:string;series?:{id:string;name:string};compact?:boolean}){
  if(getImpersonation())return null;
  const query=new URLSearchParams({src,title,kind,key:mediaKey??src});
  if(series){query.set("series",series.id);query.set("seriesName",series.name);}
  return <a className={compact?"episode-download":"btn"} aria-label={"Baixar no aparelho: "+title} title={"Baixar no aparelho: "+title} href={"/offline.html#"+query}><DownloadIcon size={17}/>{!compact&&"Baixar no aparelho"}</a>;
}
