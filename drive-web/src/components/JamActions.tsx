"use client";
import { Loading } from "./Logo";
import { Sheet } from "./Sheet";
import { useState } from "react";
import { jamApi } from "@/lib/jam-api";
import dialogs from "./MediaDialogs.module.css";

export function CreateJamButton({fileId,position,className,fileIds,playlistId,label,channelId,cinemaId}:{cinemaId?:string;channelId?:string;fileId:string;position?:()=>number;className?:string;label?:string;fileIds?:string[];playlistId?:string}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[guests,setGuests]=useState(false),[error,setError]=useState("");
  async function create(){
    setBusy(true);setError("");
    try{const room=cinemaId?await jamApi.createExternal(cinemaId,guests,position?.()??0):channelId?await jamApi.createChannel(channelId):await jamApi.create(fileId,guests,position?.(),playlistId?{playlist_id:playlistId}:fileIds?{file_ids:fileIds}:undefined);window.location.assign(`/jam/${room.token}?host=1`);}
    catch(err){setError(err instanceof Error?err.message:"Não foi possível criar a Jam.");setBusy(false);}
  }
  return <><button type="button" className={className} onClick={()=>setOpen(true)}>{label??(fileIds||playlistId?"Ouvir com amigos":"Assistir com amigos")}</button>
    {open&&<Sheet title="Criar Jam" onClose={()=>{if(!busy)setOpen(false);}}>
      <p>{channelId?"Quem entrar verá o programa que estiver passando no canal, inclusive nas trocas de episódio.":fileIds||playlistId?"Cada pessoa abre o convite e ouve a mesma música, junto com você.":"Cada pessoa abre o convite e assiste no próprio aparelho, junto com você."}</p>
      {!channelId && <label><input type="checkbox" checked={guests} disabled={busy} onChange={e=>setGuests(e.target.checked)}/> Convidados também podem controlar a reprodução</label>}
      <p className={dialogs.hint}>O convite vale por 12 horas. Quem tiver o link pode entrar na sala. Você pode encerrar a Jam a qualquer momento.</p>
      {error&&<p role="alert" className={dialogs.error}>{error}</p>}
      <div className={dialogs.actions}><button type="button" className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={()=>void create()}>{busy?"Criando…":"Criar Jam"}</button></div>
    </Sheet>}</>;
}
export function MyJamsButton({className}:{className?:string}){
  const [open,setOpen]=useState(false),[rooms,setRooms]=useState<{token:string;name:string;expires_at:number}[]|null>(null),[error,setError]=useState("");
  async function show(){setOpen(true);setRooms(null);setError("");try{setRooms((await jamApi.list()).rooms);}catch(err){setError(err instanceof Error?err.message:"Falha ao abrir as salas.");}}
  return <><button type="button" className={className} onClick={()=>void show()}>Minhas Jams</button>
    {open&&<Sheet title="Minhas Jams" onClose={()=>setOpen(false)}>
      {error&&<p role="alert">{error}</p>}{!error&&!rooms&&<Loading label="Abrindo salas"/>}
      {rooms?.length===0&&<p>Abra um vídeo ou uma playlist e escolha a opção para ouvir ou assistir com amigos.</p>}
      <div className={dialogs.pickerList}>{rooms?.map(room=><a className="btn" key={room.token} href={`/jam/${room.token}?host=1`}>{room.name} · Voltar à sala</a>)}</div>
    </Sheet>}</>;
}
