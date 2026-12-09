import { withImpersonation } from "./impersonation";

export type Kind="movie"|"series";
export interface Saved {id:string;name:string;url:string}
export interface Catalog {type:Kind;id:string;name?:string;extra?:{name:string;isRequired?:boolean;options?:string[]}[];extraSupported?:string[]}
export interface Manifest {name:string;catalogs?:Catalog[];resources?:(string|{name:string;types?:string[];idPrefixes?:string[]})[];types?:string[];idPrefixes?:string[]}
export interface Episode {id:string;title?:string;name?:string;season?:number;episode?:number;number?:number}
export interface Meta {id:string;type:Kind;name:string;poster?:string;description?:string;genres?:string[];runtime?:string;releaseInfo?:string;year?:string;videos?:Episode[]}
export interface Stream {name?:string;title?:string;description?:string;url?:string;infoHash?:string;fileIdx?:number;behaviorHints?:{proxyHeaders?:unknown}}
export interface ImportStatus {status:"idle"|"downloading"|"error"|"done";bytes?:number;total?:number;error?:string;file_id?:string}
export const universal="https://v3-cinemeta.strem.io/manifest.json";
export const apiUrl=(path:string)=>withImpersonation("/api/cinema"+path);
export async function api<T>(path:string,method="GET",body?:unknown):Promise<T>{
  const r=await fetch(apiUrl(path),{method,cache:"no-store",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
  const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível acessar o Drive.");return data;
}
export function manifestUrl(raw:string) {
  const url=new URL(raw.trim().replace(/^stremio:\/\//i,"https://"));
  if(!["https:","http:"].includes(url.protocol)||url.username||url.password)throw new Error("Cole um link HTTP ou HTTPS de manifest.json.");
  if(!url.pathname.endsWith("/manifest.json"))url.pathname=url.pathname.replace(/\/$/,"")+"/manifest.json";
  url.hash="";return url.href;
}
export async function addon<T>(manifest:string,path="",signal?:AbortSignal):Promise<T>{
  const url=new URL(manifest);
  if(path)url.pathname=url.pathname.replace(/manifest\.json$/,"")+path+".json";
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
  const stop=()=>abort.abort();if(signal?.aborted)stop();else signal?.addEventListener("abort",stop,{once:true});
  try{
    const r=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:abort.signal});
    if(!r.ok)throw new Error("O addon respondeu HTTP "+r.status+".");
    return await r.json();
  }catch(e){if(e instanceof TypeError)throw new Error("Não foi possível acessar o addon. Confira o endereço, o HTTPS e a permissão de CORS.");throw e;}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",stop);}
}
export function accepts(man:Manifest|null,type:Kind,id:string){
  if(!man?.resources)return true;
  return man.resources.some(r=>{
    const resource=typeof r==="string"?{name:r}:r;
    const types=resource.types??man.types,prefixes=resource.idPrefixes??man.idPrefixes;
    return resource.name==="stream"&&(!types||types.includes(type))&&(!prefixes||prefixes.some(p=>id.startsWith(p)));
  });
}
export const enc=(s:string)=>encodeURIComponent(s).replace(/%3A/gi,":");
export function playable(s:Stream){
  if(s.behaviorHints?.proxyHeaders)return false;
  if(s.infoHash||s.url?.startsWith("magnet:?"))return true;
  if(!s.url)return false;
  try {const u=new URL(s.url);return ["http:","https:"].includes(u.protocol)&&!(/\.(m3u8?|mpd|torrent)$/i.test(u.pathname));}catch{return false;}
}
export async function pageOf(manifest:string,c:Catalog,q:string,skip:number,signal:AbortSignal, filters:Record<string,string>={}){
  const supports=(name:string)=>c.extraSupported?.includes(name)||c.extra?.some(e=>e.name===name);
  if(skip&&!supports("skip"))return {items:[],next:0,fingerprint:""};
  const params=new Map<string,string>();
  for(const e of c.extra??[])if(e.isRequired&&e.name!=="skip"&&e.name!=="search"){
    if(!e.options?.length)throw new Error("Este catálogo exige o filtro "+e.name+". Use a busca universal.");
    params.set(e.name,filters[e.name]??e.options[0]);
  }
  if(q&&supports("search"))params.set("search",q);
  if(skip)params.set("skip",String(skip));
  const extra=[...params].map(([k,v])=>enc(k)+"="+encodeURIComponent(v)).join("&");
  const {metas}=await addon<{metas:Meta[]}>(manifest,"catalog/"+c.type+"/"+enc(c.id)+(extra?"/"+extra:""),signal);
  if(!Array.isArray(metas))throw new Error("O catálogo retornou uma lista inválida.");
  const all=metas.filter(m=>typeof m?.id==="string"&&typeof m.name==="string").map(m=>({...m,type:c.type}));
  const items=q&&!supports("search")?all.filter(m=>m.name.toLocaleLowerCase().includes(q.toLocaleLowerCase())):all;
  return {items,fingerprint:all.map(m=>m.id).join("\n"),next:supports("skip")&&metas.length?skip+metas.length:0};
}
