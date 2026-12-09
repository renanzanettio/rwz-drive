import { FolderIcon, VideoIcon, TvIcon, GridIcon, MenuDotsIcon } from "./icons";
export type MainView = "drive" | "shares" | "users" | "media" | "tv" | "storage" | "online" | "downloads";
export const viewNames: Record<MainView,string> = { downloads:"Downloads", drive:"Drive", media:"Acervo local", tv:"Modo TV", online:"Assistir online", storage:"Espaço por pasta", shares:"Compartilhamentos", users:"Usuários" };
const tabs = [
  ["drive","Drive",FolderIcon], ["media","Acervo",VideoIcon], ["online","Online",GridIcon], ["tv","TV",TvIcon], ["more","Mais",MenuDotsIcon],
] as const;
export function TabBar({ view, more, navigate, onMore }: { view:MainView; more:boolean; navigate:(view:MainView)=>void; onMore:()=>void }) {
  return <nav className="tab-bar" aria-label="Navegação principal">{tabs.map(([key,label,Icon]) =>
    <button key={key} aria-current={(key === "more" ? more || ["downloads","shares","storage","users"].includes(view) : key === view && !more) ? "page" : undefined}
      onClick={() => key === "more" ? onMore() : navigate(key)}><Icon size={24}/>{label}</button>)}</nav>;
}
