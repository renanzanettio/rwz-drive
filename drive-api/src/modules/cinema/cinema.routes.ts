import {history,recent,begin,writeCheckpoint} from "./history";
import {seasonState,seasonKey,enqueueSeason} from "./seasons";
import { Router } from "express";
import { db } from "../../db";
import { uuid } from "../../utils/uuid";
import { requireAuth,resolveEffectiveOwner } from "../../middlewares/auth";
import { HttpError } from "../../middlewares/errorHandler";
import { httpUrl } from "./source";
import { relayItem,itemFor,registerItem,startImport,status } from "./cinema.service";

export const cinemaRouter=Router();
cinemaRouter.use(requireAuth,resolveEffectiveOwner);
cinemaRouter.use((_req,res,next)=>{res.setHeader("Cache-Control","private, no-store");next();});
cinemaRouter.get("/manifests",(req,res)=>{
  res.json(db.prepare("SELECT id,name,url FROM cinema_manifests WHERE owner_id=? ORDER BY rowid").all(req.effectiveOwnerId!));
});
cinemaRouter.post("/manifests",(req,res)=>{
  const owner=req.effectiveOwnerId!, url=httpUrl(req.body.url);
  if(!url.pathname.endsWith("/manifest.json"))throw new HttpError(400,"Informe o link do manifest.json.");
  const name=String(req.body.name||url.hostname).trim().slice(0,100);
  const row=db.prepare("INSERT INTO cinema_manifests VALUES(?,?,?,?) ON CONFLICT(owner_id,url) DO UPDATE SET name=excluded.name RETURNING id,name,url").get(uuid(),owner,name,url.href);
  res.status(201).json(row);
});
cinemaRouter.delete("/manifests/:id",(req,res)=>{
  db.prepare("DELETE FROM cinema_manifests WHERE id=? AND owner_id=?").run(req.params.id,req.effectiveOwnerId!);res.json({ok:true});
});
cinemaRouter.post("/items",(req,res)=>res.status(201).json(registerItem(req.effectiveOwnerId!,req.body??{})));
cinemaRouter.get("/items/:id/video",async(req,res,next)=>{
  try{await relayItem(req.effectiveOwnerId!,req.params.id,req,res);}catch(err){if(!res.destroyed&&!res.headersSent)next(err);}
});
cinemaRouter.get("/items/:id/import",(req,res)=>res.json(status(itemFor(req.effectiveOwnerId!,req.params.id))));
cinemaRouter.post("/items/:id/import",(req,res)=>res.status(202).json(startImport(itemFor(req.effectiveOwnerId!,req.params.id))));

cinemaRouter.get("/history",(req,res)=>res.json(history(req.effectiveOwnerId!,String(req.query.catalog),String(req.query.kind),String(req.query.title))));
cinemaRouter.get("/recent",(req,res)=>res.json(recent(req.effectiveOwnerId!)));
cinemaRouter.post("/items/:id/session",(req,res)=>res.json(begin(req.effectiveOwnerId!,req.params.id,req.body??{})));
cinemaRouter.put("/history",(req,res)=>res.json(writeCheckpoint(req.effectiveOwnerId!,req.body??{})));
cinemaRouter.post("/seasons",(req,res)=>res.status(202).json(enqueueSeason(req.effectiveOwnerId!,req.body??{})));
cinemaRouter.get("/seasons",(req,res)=>res.json(seasonState(req.effectiveOwnerId!,seasonKey(String(req.query.catalog),String(req.query.series),Number(req.query.season)))));
