"use client";
import {formatDuration} from "@/lib/format";
import { DriveViewLink } from "./DriveViewLink";
import {useEffect,useRef,useState} from "react";
import {Sheet} from "./Sheet";
import {CinemaDetail} from "./CinemaDetail";
import {addon,api,manifestUrl,pageOf,universal,type Catalog,type Saved,type Manifest,type Meta} from "@/lib/cinema";
import css from "./Cinema.module.css";

const message=(e:unknown)=>e instanceof Error?e.message:"Ocorreu um erro.";
const universalCatalogs:Catalog[]=(["movie","series"] as const).map(type=>({type,id:"top",extraSupported:["search"]}));

function ManifestManager({list,onChange,onClose}:{list:Saved[];onChange:(items:Saved[])=>void;onClose:()=>void}){
  const [input,setInput]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  async function save(){
    setBusy(true);setError("");
    try{
      const url=manifestUrl(input),man=await addon<Manifest>(url);
      if(!man||!Array.isArray(man.resources)&&!Array.isArray(man.catalogs))throw new Error("Este endereço não retornou um manifest de addon.");
      const row=await api<Saved>("/manifests","POST",{url,name:man.name||new URL(url).hostname});
      onChange([...list.filter(m=>m.id!==row.id),row]);setInput("");
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function remove(id:string){
    setBusy(true);setError("");
    try{await api("/manifests/"+id,"DELETE");onChange(list.filter(m=>m.id!==id));}catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <Sheet title="Manifests salvos" onClose={onClose}><form className={css.form} onSubmit={e=>{e.preventDefault();void save();}}>
    <label>Link do manifest.json<input value={input} type="text" required placeholder="https://…/manifest.json" autoComplete="off" onChange={e=>setInput(e.target.value)}/></label>
    <button className="btn btn-primary" disabled={busy||!input.trim()}>Salvar manifest</button>
  </form>{list.map(m=><div className={css.saved} key={m.id}><span><strong>{m.name}</strong><small>{new URL(m.url).hostname}</small></span>
    <button className="btn" disabled={busy} onClick={()=>void remove(m.id)} aria-label={"Remover "+m.name}>Remover</button></div>)}
    {error&&<p role="alert">{error}</p>}</Sheet>;
}

export function Cinema(){
  const [saved,setSaved]=useState<Saved[]>([]),[manager,setManager]=useState(false),[loaded,setLoaded]=useState(false);
  const [sourceId,setSource]=useState(""),[catalogId,setCatalog]=useState(""),[catalogIndex,setIndex]=useState(0);
  const source=saved.find(m=>m.id===sourceId)??saved[0],catalog=saved.find(m=>m.id===catalogId);
  const [manifest,setManifest]=useState<Manifest|null>(null),[query,setQuery]=useState(""),[kind,setKind]=useState("all");
  const [filters,setFilters]=useState<Record<string,string>>({});
  const lastPage=useRef("");
  const [results,setResults]=useState<Meta[]>([]),[searching,setSearching]=useState(false),[searched,setSearched]=useState(false);
  const [error,setError]=useState(""),[selection,select]=useState<Meta|null>(null),[offset,setOffset]=useState(0);
  type Recent={title:string;title_id:string;kind:"movie"|"series";catalog_id:string;provider_id:string;position:number;season:number;episode:number;finished:number};
  const [recent,setRecent]=useState<Recent[]>([]);
  useEffect(()=>{if(selection)return;let active=true;api<Recent[]>("/recent").then(rows=>{if(active)setRecent(rows);}).catch(()=>{});return()=>{active=false;};},[selection]);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>{let ok=true;api<Saved[]>("/manifests").then(v=>{if(ok)setSaved(v);}).catch(e=>{if(ok)setError(message(e));}).finally(()=>{if(ok)setLoaded(true);});return()=>{ok=false;active.current?.abort();};},[]);
  const catalogs=manifest?.catalogs?.filter(c=>["movie","series"].includes(c.type))??[];
  useEffect(()=>{
    const controller=new AbortController();setManifest(null);setIndex(0);setFilters({});
    if(catalog)addon<Manifest>(catalog.url,"",controller.signal).then(m=>{if(!controller.signal.aborted)setManifest(m);}).catch(e=>{if(!controller.signal.aborted)setError(message(e));});
    return()=>controller.abort();
  },[catalog?.url]);
  function clear(){active.current?.abort();setSearching(false);setError("");setResults([]);select(null);setOffset(0);setSearched(false);}
  async function search(more=false){
    active.current?.abort();const controller=new AbortController();active.current=controller;setSearching(true);setError("");select(null);
    if(!more){setResults([]);setOffset(0);setSearched(false);}
    try {
      const targets=catalog?(catalogs[catalogIndex]?[catalogs[catalogIndex]]:[]):universalCatalogs.filter(c=>kind==="all"||c.type===kind);
      if(!targets.length)throw new Error("Este addon não oferece catálogo de filmes ou séries. Selecione Busca universal.");
      const pages=await Promise.allSettled(targets.map(c=>pageOf(catalog?.url??universal,c,query.trim(),more?offset:0,controller.signal,filters)));
      if(controller.signal.aborted)return;
      const found=new Map((more?results:[]).map(m=>[m.type+":"+m.id,m]));
      let next=0,success=false;
      for(const page of pages)if(page.status==="fulfilled"){success=true;next=more && lastPage.current===page.value.fingerprint?0:page.value.next;lastPage.current=page.value.fingerprint;for(const m of page.value.items)found.set(m.type+":"+m.id,m);}
      const failed=pages.find(p=>p.status==="rejected");
      if(failed?.status==="rejected")setError(message(failed.reason));
      setOffset(more && found.size===results.length && !query.trim()?0:next);setResults([...found.values()]);setSearched(success);
    }catch(e){if(!controller.signal.aborted)setError(message(e));}finally{if(!controller.signal.aborted)setSearching(false);}
  }
  return <section className={css.page}><header className={css.header}><h1>Assistir online</h1><div className={css.actions}>
    <DriveViewLink className="btn" view="downloads">Downloads</DriveViewLink><button className="btn" onClick={()=>setManager(true)}>Fontes de vídeo</button></div></header>
    <p className={css.intro}>Encontre filmes e séries para assistir agora, compartilhar em uma Jam ou salvar no Drive.</p>
    {loaded&&!saved.length&&<button className="btn btn-primary" onClick={()=>setManager(true)}>Adicionar primeiro manifest</button>}
    <form className={css.search} onSubmit={e=>{e.preventDefault();void search();}}>
      <label>Catálogo<select value={catalog?.id??""} onChange={e=>{clear();setCatalog(e.target.value);}}><option value="">Busca universal · Cinemeta</option>{saved.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      {catalog?<label>Lista<select value={catalogIndex} onChange={e=>{clear();setIndex(+e.target.value);setFilters({});}}>{catalogs.map((c,i)=><option key={i} value={i}>{c.name??c.id} · {c.type==="movie"?"Filmes":"Séries"}</option>)}</select></label>
        :<label>Tipo<select value={kind} onChange={e=>{clear();setKind(e.target.value);}}><option value="all">Filmes e séries</option><option value="movie">Filmes</option><option value="series">Séries</option></select></label>}
      <label>Fonte de vídeo<select value={source?.id??""} onChange={e=>setSource(e.target.value)}>{!saved.length&&<option>Adicione um manifest</option>}{saved.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      {catalog && catalogs[catalogIndex]?.extra?.filter(e=>e.isRequired && e.options?.length && !["search","skip"].includes(e.name)).map(e=><label key={e.name}>{e.name}<select value={filters[e.name]??e.options![0]} onChange={event=>{clear();setFilters({...filters,[e.name]:event.target.value});}}>{e.options!.map(value=><option key={value}>{value}</option>)}</select></label>)}
      <div className={css.query}><label>Nome do filme ou série<input type="search" value={query} required={!catalog} onChange={e=>{clear();setQuery(e.target.value);}} placeholder="Buscar título"/></label>
      <button className="btn btn-primary" disabled={searching||!!catalog&&!catalogs.length}>{searching?"Buscando…":"Buscar"}</button></div>
    </form>
    {!selection&&recent.length>0&&<section><h2>Seu histórico</h2><div className={css.actions}>{recent.map(row=><button className="btn" key={row.catalog_id+row.kind+row.title_id} onClick={()=>{
      clear();setCatalog(row.catalog_id==="cinemeta"?"":row.catalog_id);setSource(row.provider_id);select({id:row.title_id,name:row.title,type:row.kind});
    }}>{row.title}{row.kind==="series"?" · T"+row.season+" E"+row.episode:""} · {row.finished?"Assistido":formatDuration(row.position)}</button>)}</div></section>}
    {error&&<p role="alert">{error}</p>}
    {selection&&<Sheet title={selection.name} className={css.titleSheet} onClose={()=>select(null)}><div className={css.detail}><CinemaDetail key={[selection.type,selection.id,catalog?.id].join("/")} sources={saved} changeSource={setSource} meta={selection} catalog={catalog} source={source} manage={()=>setManager(true)} /></div></Sheet>}
    {searched&&!results.length&&<p role="status">Nenhum título encontrado nesta busca.</p>}
    <div className={css.grid}>{results.map(m=><button key={m.type+m.id} className={css.tile} onClick={()=>select(m)}>
      {m.poster&&/^https?:\/\//i.test(m.poster)?<img loading="lazy" referrerPolicy="no-referrer" alt="" src={m.poster}/>:<span className={css.noPoster} aria-hidden="true">{m.name.slice(0,1)}</span>}
      <span className={css.tileCopy}><small>{[m.type==="movie"?"Filme":"Série",m.releaseInfo||m.year].filter(Boolean).join(" · ")}</small><strong>{m.name}</strong></span></button>)}</div>
    {offset>0&&<button className="btn" disabled={searching} onClick={()=>void search(true)}>Carregar mais</button>}
    {manager&&<ManifestManager list={saved} onChange={items=>{setSaved(items);if(catalogId&&!items.some(m=>m.id===catalogId)){clear();setCatalog("");}}} onClose={()=>setManager(false)}/>}
  </section>;
}
