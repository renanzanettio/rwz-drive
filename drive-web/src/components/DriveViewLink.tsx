import type { ReactNode } from "react";
import { writeDriveUrl } from "@/lib/drive-history";
import type { MainView } from "./TabBar";

export function DriveViewLink({view,children,className}:{view:MainView;children:ReactNode;className?:string}) {
  return <a href={"/drive?v="+view} className={className} onClick={event=>{
    if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || location.pathname!=="/drive")return;
    event.preventDefault();
    writeDriveUrl({v:view,f:null,p:null,t:null,s:null,e:null,filter:null});
    window.dispatchEvent(new PopStateEvent("popstate",{state:history.state}));
  }}>{children}</a>;
}
