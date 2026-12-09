"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./icons";

export function useMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = matchMedia("(max-width: 900px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return mobile;
}

export function Sheet({ title, children, onClose, className="" }: { className?:string; title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => { dialog.close(); if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<dialog ref={ref} className="sheet-backdrop" aria-modal="true" aria-label={title}
    onCancel={event => { event.stopPropagation(); event.preventDefault(); if(event.target===event.currentTarget)onClose(); }}
    onClick={event => { event.stopPropagation(); if (event.target === ref.current) onClose(); }}>
    <section className={"sheet "+className}><header><h2>{title}</h2><button className="btn-icon" aria-label="Fechar" onClick={onClose}><CloseIcon /></button></header>{children}</section>
  </dialog>, document.fullscreenElement ?? document.body);
}

export function ActionMenu({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const mobile = useMobile();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mobile) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest("[aria-expanded=true], dialog[open]")) onClose(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose(); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [mobile, onClose]);
  return mobile ? <Sheet title={title} onClose={onClose}><div className="sheet-menu">{children}</div></Sheet>
    : <div ref={ref} className="popup-menu sheet-menu" aria-label={title}>{children}</div>;
}

export function PanelHeader({ title, className, children }: {title:string;className:string;children:ReactNode}) {
  const mobile=useMobile();
  const slot=mobile ? document.getElementById("view-actions") : null;
  return slot ? createPortal(children,slot) : <div className={className}><h1>{title}</h1>{children}</div>;
}
