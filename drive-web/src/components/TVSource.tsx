"use client";
import {useEffect,useState} from "react";
import {api,type Saved} from "@/lib/cinema";
export function TVSource({item,changed}:{item:string;changed:()=>void}){
  const [sources,setSources]=useState<Saved[]>([]),[current,setCurrent]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    Promise.all([api<Saved[]>("/manifests"),api<{id:string}>("/tv-source/"+item)]).then(([rows,choice])=>{
      if(active){setSources(rows);setCurrent(choice.id);}
    }).catch(()=>{});return()=>{active=false;};
  },[item]);
  async function select(provider:string){
    setBusy(true);setError("");
    try{await api("/tv-source/"+item,"PUT",{provider});setCurrent(provider);changed();}
    catch(e){setError(e instanceof Error?e.message:"A fonte falhou.");}finally{setBusy(false);}
  }
  return <div><label>Fonte desta série <select disabled={busy} value={current} onChange={e=>void select(e.target.value)}>{sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {busy&&<small role="status">Verificando o episódio…</small>}{error&&<p role="alert">{error}</p>}</div>;
}
