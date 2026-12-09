import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { HttpError } from "../../middlewares/errorHandler";

type Source = {url:string} | {hash:string; index:number; trackers:string[]; match:string[]};
const bad = (message:string) => new HttpError(400,message);

export function httpUrl(input:unknown): URL {
  if (typeof input !== "string" || input.length > 8192) throw bad("Link inválido.");
  let url:URL;
  try { url = new URL(input); } catch { throw bad("Link inválido."); }
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password) throw bad("Use um link HTTP ou HTTPS.");
  return url;
}

export function parseSource(input:any): Source {
  const magnet = typeof input?.url==="string" && input.url.startsWith("magnet:?") ? new URL(input.url) : null;
  let hash = magnet?.searchParams.getAll("xt").find(xt=>/^urn:btih:/i.test(xt))?.slice(9) ?? input?.infoHash;
  if (!magnet && !hash) {
    const url = httpUrl(input?.url);
    if (/\.(m3u8?|mpd|torrent)$/i.test(url.pathname)) throw bad("Escolha um arquivo de vídeo, um magnet ou um torrent por infoHash.");
    return {url:url.href};
  }
  if (typeof hash==="string" && /^[a-z2-7]{32}$/i.test(hash)) {
    const bits = Array.from(hash.toUpperCase(),c=>"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5,"0")).join("");
    hash = Buffer.from(bits.match(/.{8}/g)!.map(b=>parseInt(b,2))).toString("hex");
  }
  if (typeof hash!=="string" || !/^[a-f0-9]{40}$/i.test(hash)) throw bad("Hash BitTorrent v1 inválido.");
  const index = input.fileIdx ?? -1;
  if (!Number.isInteger(index) || index < -1 || index > 65535) throw bad("Índice do arquivo inválido.");
  const allowed = new Set((process.env.CINEMA_TRACKERS ?? "").split(",").map(s=>s.trim()).filter(Boolean));
  const requested = magnet?.searchParams.getAll("tr") ?? input.sources ?? input.announce ?? [];
  const trackers = (Array.isArray(requested)?requested:[]).filter((s):s is string=>typeof s==="string")
    .map(s=>s.replace(/^tracker:/,"")).filter(s=>allowed.has(s)).slice(0,12);
  const match = Array.isArray(input.fileMustInclude) ? input.fileMustInclude.filter((v:unknown)=>typeof v==="string" && v.length<=150).slice(0,8) : [];
  return {hash:hash.toLowerCase(),index,trackers,match};
}

function publicAddress(address:string) {
  const ip = ipaddr.process(address);
  return ip.range()==="unicast" && (ip.kind()==="ipv4" || (ip as ipaddr.IPv6).match(ipaddr.parse("2000::") as ipaddr.IPv6,3));
}

async function request(url:URL, trusted:boolean, signal:AbortSignal, range?:string) {
  const host = url.hostname.replace(/^\[|\]$/g,"");
  const records = net.isIP(host) ? [{address:host,family:net.isIP(host)}] : await dns.lookup(host,{all:true});
  if (!records.length || (!trusted && records.some(r=>!publicAddress(r.address)))) throw bad("A fonte de vídeo precisa ter endereço público.");
  const {address,family} = records.find(r=>r.family===4) ?? records[0];
  return new Promise<IncomingMessage>((resolve,reject)=>{
    const transport = url.protocol==="https:" ? https : http;
    const req=transport.get(url,{hostname:address,servername:net.isIP(host)?undefined:host, family,
      headers:{Host:url.host,"Accept-Encoding":"identity",...(range?{Range:range}:{})},signal,agent:false},resolve);
    req.setTimeout(90000,()=>req.destroy(new Error("timeout")));
    req.on("error",reject);
  });
}

// Refresh expiring provider URLs using the saved manifest, with the same public-address
// check on each redirect that applies to direct video requests.
export async function resolveEpisode(manifest:string,video:string,version:string,signal:AbortSignal) {
  let url=httpUrl(manifest);
  url.pathname=url.pathname.replace(/manifest\.json$/,"")+"stream/series/"+encodeURIComponent(video).replace(/%3A/gi,":")+".json";
  for(let i=0;i<6;i++){
    const response=await request(url,false,signal);
    const status=response.statusCode??500;
    if([301,302,303,307,308].includes(status)&&response.headers.location){
      response.destroy();url=httpUrl(new URL(response.headers.location,url).href);continue;
    }
    if(status!==200){response.destroy();break;}
    const chunks:Buffer[]=[];let bytes=0;
    for await(const chunk of response){
      bytes+=chunk.length;if(bytes>2097152){response.destroy();throw bad("Resposta do addon muito grande.");}
      chunks.push(Buffer.from(chunk));
    }
    const list=JSON.parse(Buffer.concat(chunks).toString()).streams;
    if(!Array.isArray(list))break;
    const choices=[...list.filter(s=>s?.name===version),...list.filter(s=>s?.name!==version)];
    for(const stream of choices){
      if(!stream||stream.behaviorHints?.proxyHeaders)continue;
      try{return JSON.stringify(parseSource(stream));}catch{continue;}
    }
    break;
  }
  throw new HttpError(502,"O addon não tem uma fonte disponível para este episódio.");
}

export async function openVideo(raw:string, signal:AbortSignal, range?:string) {
  const source:Source=JSON.parse(raw);
  const torrent="hash" in source;
  const url=torrent?httpUrl(process.env.STREMIO_SERVER_URL||"http://127.0.0.1:11470"):httpUrl(source.url);
  if (torrent) {
    url.pathname=url.pathname.replace(/\/$/,"")+"/"+source.hash+"/"+source.index;
    for(const tracker of source.trackers) url.searchParams.append("tr","tracker:"+tracker);
    for(const pattern of source.match) url.searchParams.append("f",pattern);
  }
  let current=url;
  try {
    for(let count=0;count<6;count++) {
      const response=await request(current,torrent,signal,range);
      const status=response.statusCode??502;
      if ([301,302,303,307,308].includes(status) && response.headers.location) {
        response.destroy();
        current=httpUrl(new URL(response.headers.location,current).href);
        if (torrent && current.origin!==url.origin) throw bad("Redirecionamento inesperado do servidor de torrent.");
        continue;
      }
      if(status===416) return response;
      const type=(response.headers["content-type"]??"").split(";")[0].toLowerCase();
      if(![200,206].includes(status) || (type && !type.startsWith("video/") && !["application/octet-stream","binary/octet-stream","application/mp4","application/x-matroska"].includes(type))) {
        response.destroy(); throw new HttpError(502,"A fonte não entregou um arquivo de vídeo. Experimente outra versão.");
      }
      return response;
    }
  } catch(err) {
    if(err instanceof HttpError) throw err;
    throw new HttpError(502,torrent?"Não foi possível abrir o torrent. Confira o Stremio Service no servidor do Drive e a disponibilidade de pares.":"A origem do vídeo não respondeu.");
  }
  throw new HttpError(502,"A fonte redirecionou o vídeo muitas vezes.");
}

export async function relayVideo(raw:string, req:Request, res:Response) {
  const abort=new AbortController();
  const stop=()=>abort.abort();
  res.once("close",stop);
  try {
    const range=req.headers.range;
    if(range && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) throw new HttpError(416,"Intervalo de vídeo inválido.");
    const source=await openVideo(raw,abort.signal,range);
    res.status(source.statusCode!);
    for(const key of ["accept-ranges","content-length","content-range"]) {
      const val=source.headers[key]; if(val!==undefined)res.setHeader(key,val);
    }
    res.setHeader("Content-Type",source.headers["content-type"]?.startsWith("video/")?source.headers["content-type"]:"application/octet-stream");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Cache-Control","private, no-store");
    if(source.statusCode===416){source.destroy();res.end();return;}
    await pipeline(source,res);
  } finally {res.off("close",stop);abort.abort();}
}
