"use client";

import { TabBar, viewNames, type MainView } from "./TabBar";
import { Sheet, ActionMenu, useMobile } from "./Sheet";
import { writeDriveUrl, closeDriveLevel } from "@/lib/drive-history";
import { getImpersonation } from "@/lib/impersonation";
import { GridIcon, CloseIcon } from "./icons";
import { Mascot, Logo } from "@/components/Logo";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "@/app/drive/drive.module.css";
import {
  authApi,
  driveApi,
  filesApi,
  foldersApi,
  searchApi,
  storageApi,
  ApiError,
  type FileItem,
  type FolderItem,
  type StorageUsage,
  type WatchProgress,
} from "@/lib/api-client";
import { toUploadItems, type UploadBatchProgress } from "@/lib/upload";
import { setImpersonation, clearImpersonation } from "@/lib/impersonation";
import { formatBytes, formatDate, formatDuration, fileKind } from "@/lib/format";
import {
  FolderIcon,
  FileIcon,
  ImageIcon,
  VideoIcon,
  PdfIcon,
  SearchIcon,
  PlusIcon,
  MenuDotsIcon,
  HamburgerIcon, TvIcon, MusicIcon,
  DownloadIcon,
  TrashIcon,
  EditIcon,
  MoveIcon,
  ShareIcon,
  UploadIcon,
  UsersIcon,
} from "./icons";
import { PromptModal, ConfirmModal } from "./Modals";
import { MoveModal } from "./MoveModal";
import { ShareModal } from "./ShareModal";
import { SharesPanel } from "./SharesPanel";
import { UsersPanel } from "./UsersPanel";
import { Toast } from "./Toast";
import { MediaPanel } from "./MediaPanel";
import { TVPanel } from "./TVPanel";
import { StoragePanel } from "./StoragePanel";
import { VideoPlayer } from "./VideoPlayer";
import { MusicProvider } from "./MusicProvider";
import { MusicPanel } from "./MusicPanel";

interface CurrentUser {
  id: string;
  username: string;
  email: string | null;
  role: "admin" | "user";
}

type Crumb = { id: string | null; name: string };

type PendingAction =
  | { type: "new-folder" }
  | { type: "rename-folder"; folder: FolderItem }
  | { type: "rename-file"; file: FileItem }
  | { type: "delete-folder"; folder: FolderItem }
  | { type: "delete-file"; file: FileItem }
  | { type: "move-folder"; folder: FolderItem }
  | { type: "move-file"; file: FileItem }
  | { type: "share-folder"; folder: FolderItem }
  | { type: "share-file"; file: FileItem }
  | null;

export function DriveApp({ user }: { user: CurrentUser }) {
  const router = useRouter();

  const [breadcrumb, setBreadcrumb] = useState<Crumb[]>([{ id: null, name: "Meu Drive" }]);
  const currentFolderId = breadcrumb[breadcrumb.length - 1].id;
  const [mainView, applyView] = useState<MainView>("drive");
  const [impersonating, setImpersonatingState] = useState<{ userId: string; username: string } | null>(null);

  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [folderError,setFolderError]=useState("");
  const [loading, setLoading] = useState(true);
  const [usage, setUsage] = useState<StorageUsage | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ files: FileItem[]; folders: FolderItem[] } | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const mobile = useMobile();
  const [sheet, setSheet] = useState<"more"|"new"|"sort"|"upload"|null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"list"|"grid">("grid");
  const searchInput = useRef<HTMLInputElement>(null);
  const folderRequest = useRef(0);
  const press = useRef<{ x:number; y:number; timer:number } | null>(null);
  const held = useRef(false);
  const swipe = useRef<{x:number;y:number} | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [preview, setPreview] = useState<FileItem | null>(null);
  const [toast, setToast] = useState<{ message: string; danger?: boolean } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadBatchProgress | null>(null);

  const [sortOrder, setSortOrder] = useState("name");
  const [selectionMode, setSelectionMode] = useState(false);
  const [selection, setSelection] = useState<{ files: string[]; folders: string[] }>({ files: [], folders: [] });
  const [batchModal, setBatchModal] = useState<"move" | "trash" | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);
  const searchRequestRef = useRef(0);

  useEffect(() => {
    function dismiss(event: Event) {
      const target = event.target as Element;
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event.type === "pointerdown" && target.closest("[data-drive-menu], .sheet")) return;
      setOpenMenuId(null);
      setNewMenuOpen(false);
      setUserMenuOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, []);

  useEffect(() => {
    let mode = matchMedia("(max-width:900px)").matches ? "list" : "grid";
    try { mode = localStorage.getItem("rwz-view-mode") || mode; } catch {}
    setViewMode(mode === "list" ? "list" : "grid");
    return cancelPress;
  }, []);
  function toggleMode() {
    const mode = viewMode === "list" ? "grid" : "list";
    setViewMode(mode);
    try { localStorage.setItem("rwz-view-mode", mode); } catch {}
  }
  function cancelPress() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }
  function holdItem(kind:"folders"|"files", id:string) {
    return {
      onPointerDown: (event:React.PointerEvent) => {
        held.current=false;
        if (!mobile || selectionMode || event.button !== 0) return;
        cancelPress();
        press.current={x:event.clientX,y:event.clientY,timer:window.setTimeout(() => {
          held.current=true;
          setSelectionMode(true);
          setSelection({files:[],folders:[],[kind]:[id]});
        },500)};
      },
      onPointerMove: (event:React.PointerEvent) => {
        if (press.current && Math.hypot(event.clientX-press.current.x,event.clientY-press.current.y)>8) cancelPress();
      },
      onPointerUp:cancelPress, onPointerCancel:cancelPress, onPointerLeave:cancelPress,
      onContextMenu:(e:React.MouseEvent) => { if(mobile) e.preventDefault(); }
    };
  }
  function setMainView(view:MainView) {
    writeDriveUrl({v:view,f:view==="drive"?currentFolderId:null,p:null,t:null,e:null,s:null,filter:null});
    if(view===mainView && view==="media")window.dispatchEvent(new Event("rwz-media-location"));
    applyView(view);setPreview(null);setSheet(null);setSearchOpen(false);setUserMenuOpen(false);
  }
  useEffect(() => {
    let active = true;
    async function restore() {
      const href = location.href;
      const params = new URL(href).searchParams;
      const value = params.get("v");
      const view = value && Object.prototype.hasOwnProperty.call(viewNames,value) && (value!=="users" || user.role==="admin") ? value as MainView : "drive";
      applyView(view);setSheet(null);setOpenMenuId(null);setNewMenuOpen(false);setUserMenuOpen(false);setSearchOpen(false);
      setSearchQuery("");setSearchResults(null);setPreview(null);
      const owner = getImpersonation();
      setImpersonatingState(owner);
      const root = { id:null,name:owner ? "Drive de "+owner.username : "Meu Drive" };
      if (view !== "drive") {
        if(view !== "media") writeDriveUrl({v:view,f:null,p:null,t:null,s:null,e:null,filter:null},true);
        return;
      }
      let folder = params.get("f");
      let trail:Crumb[] = [root];
      try { if(folder) trail=trail.concat((await foldersApi.breadcrumb(folder)).breadcrumb); } catch { folder=null; }
      if (!active || href !== location.href) return;
      setBreadcrumb(trail);
      const id=params.get("p");
      let file:FileItem|undefined;
      if(id) {
        try { file=(await filesApi.list(folder)).files.find(item=>item.id===id && ["video","image"].includes(fileKind(item.mime_type))); } catch {}
        if(!active || href!==location.href) return;
        setPreview(file??null);
      }
      writeDriveUrl({v:view,f:folder,p:file?.id??null},true);
    }
    void restore();
    window.addEventListener("popstate",restore);
    return () => {active=false;window.removeEventListener("popstate",restore);};
  }, [user.role]);

  function notify(message: string, danger = false) {
    setToast({ message, danger });
    setTimeout(() => setToast(null), 3500);
  }

  const loadFolder = useCallback(async (folderId: string | null) => {
    const id=++folderRequest.current;
    setFolderError("");
    setLoading(true);
    try {
      const [foldersRes, filesRes] = await Promise.all([
        foldersApi.list(folderId),
        filesApi.list(folderId),
      ]);
      if(id !== folderRequest.current) return;
      setFolders(foldersRes.folders);
      setFiles(filesRes.files);
    } catch (err) {
      if(id===folderRequest.current) setFolderError(err instanceof ApiError?err.message:"Não foi possível carregar a pasta.");
    } finally {
      if(id === folderRequest.current) setLoading(false);
    }
  }, []);

  const loadUsage = useCallback(async () => {
    try {
      setUsage(await storageApi.usage());
    } catch {
      /* silencioso — não é crítico para a navegação */
    }
  }, []);

  useEffect(() => {
    loadFolder(currentFolderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFolderId]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage, folders.length, files.length]);

  // ---------- Visualizar como outro usuário (admin) ----------
  function viewAsUser(userId: string, username: string) {
    setImpersonation(userId, username);
    setImpersonatingState({ userId, username });
    applyView("drive");writeDriveUrl({v:"drive", f:null, p:null,t:null,s:null,e:null});
    setBreadcrumb([{ id: null, name: `Drive de ${username}` }]);
    setSearchResults(null);
    setSearchQuery("");
    loadFolder(null);
    loadUsage();
  }

  function stopImpersonating() {
    clearImpersonation();
    applyView("drive");setSheet(null);writeDriveUrl({v:"drive",f:null,p:null,t:null,s:null,e:null});
    setImpersonatingState(null);
    setBreadcrumb([{ id: null, name: "Meu Drive" }]);
    setSearchResults(null);
    setSearchQuery("");
    loadFolder(null);
    loadUsage();
  }

  function navigateTo(folderId: string | null, name: string) {
    if(searchResults && folderId){void openMediaFolder(folderId);return;}
    setSearchResults(null);
    setSearchQuery("");
    writeDriveUrl({v:"drive",f:folderId,p:null});
    if (folderId === null) {
      setBreadcrumb([{ id: null, name: "Meu Drive" }]);
      return;
    }
    setBreadcrumb((trail) => [...trail, { id: folderId, name }]);
  }

  function navigateToCrumb(index: number) {
    setSearchResults(null);
    setSearchQuery("");
    writeDriveUrl({v:"drive",f:breadcrumb[index].id,p:null});
    setBreadcrumb((trail) => trail.slice(0, index + 1));
  }

  async function handleSearch(q: string) {
    const requestId = ++searchRequestRef.current;
    setSearchQuery(q);
    setSelection({ files: [], folders: [] });
    if (mainView !== "drive") return;
    if (q.trim().length === 0) {
      setSearchResults(null);
      return;
    }
    try {
      const results = await searchApi.search(q.trim());
      if (requestId === searchRequestRef.current) setSearchResults(results);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Falha na busca.", true);
    }
  }

  useEffect(() => {
    searchRequestRef.current += 1;
    setSelection({ files: [], folders: [] });
    setSelectionMode(false);
    setBatchModal(null);
  }, [currentFolderId, mainView]);

  function toggleSelection(kind: "files" | "folders", id: string) {
    setSelection((previous) => !previous[kind].includes(id) && previous.files.length+previous.folders.length>=1000 ? previous : ({
      ...previous,
      [kind]: previous[kind].includes(id) ? previous[kind].filter((item) => item !== id) : [...previous[kind], id],
    }));
  }

  async function batchAction(action: "move" | "trash", target: string | null = null) {
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      await driveApi.batch(action, selection.files, selection.folders, target);
      setSelection({ files: [], folders: [] });
      setBatchModal(null);
      if (searchResults && searchQuery.trim()) setSearchResults(await searchApi.search(searchQuery.trim()));
      else await loadFolder(currentFolderId);
      await loadUsage();
      notify(action === "move" ? "Itens movidos." : "Itens excluídos.");
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível alterar os itens selecionados.", true);
    } finally { setBatchBusy(false); }
  }

  function openTV() {
    setMainView("tv");
    setSearchQuery("");
    setSearchResults(null);
  }

  // ---------- Upload ----------
  async function uploadFiles(fileList: FileList | File[]) {
    const items = toUploadItems(fileList);
    if (items.length === 0) return;

    try {
      const results = await filesApi.upload(items, currentFolderId, setUploadProgress);
      const okCount = results.filter((r) => r.success).length;
      const failed = results.filter((r) => !r.success);

      if (failed.length === 0) {
        notify(okCount === 1 ? "Arquivo enviado." : `${okCount} arquivos enviados.`);
      } else {
        notify(`${okCount} enviado(s), ${failed.length} falharam (${failed[0].error ?? "erro"}).`, true);
      }

      await loadFolder(currentFolderId);
      await loadUsage();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Falha no upload.", true);
    } finally {
      setUploadProgress(null);setSheet(previous=>previous==="upload"?null:previous);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current = 0;
    setDragOver(false);
    if (e.dataTransfer.files?.length) {
      uploadFiles(e.dataTransfer.files);
    }
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current += 1;
    setDragOver(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) setDragOver(false);
  }

  // ---------- Ações de pasta/arquivo ----------
  async function createFolder(name: string) {
    try {
      await foldersApi.create(name, currentFolderId);
      notify("Pasta criada.");
      loadFolder(currentFolderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível criar a pasta.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function renameFolder(folder: FolderItem, name: string) {
    try {
      await foldersApi.rename(folder.id, name);
      notify("Pasta renomeada.");
      loadFolder(currentFolderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível renomear.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function renameFile(file: FileItem, name: string) {
    try {
      await filesApi.rename(file.id, name);
      notify("Arquivo renomeado.");
      loadFolder(currentFolderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível renomear.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteFolder(folder: FolderItem) {
    try {
      await foldersApi.remove(folder.id);
      notify("Pasta excluída.");
      loadFolder(currentFolderId);
      loadUsage();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível excluir.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteFile(file: FileItem) {
    try {
      await filesApi.remove(file.id);
      notify("Arquivo excluído.");
      loadFolder(currentFolderId);
      loadUsage();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível excluir.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function moveFolder(folder: FolderItem, targetId: string | null) {
    try {
      await foldersApi.move(folder.id, targetId);
      notify("Pasta movida.");
      loadFolder(currentFolderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível mover.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function moveFile(file: FileItem, targetId: string | null) {
    try {
      await filesApi.move(file.id, targetId);
      notify("Arquivo movido.");
      loadFolder(currentFolderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível mover.", true);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleLogout() {
    try {
      await authApi.logout();
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  function iconFor(mime: string) {
    const kind = fileKind(mime);
    if (kind === "image") return <ImageIcon size={20} />;
    if (kind === "video") return <VideoIcon size={20} />;
    if (kind === "pdf") return <PdfIcon size={20} />;
    return <FileIcon size={20} />;
  }

  function openFile(file: FileItem) {
    if(file.mime_type.startsWith("audio/")||file.mime_type==="application/ogg"){
      setMainView("music");setSearchQuery("");setSearchResults(null);
      window.dispatchEvent(new CustomEvent("rwz-music-open",{detail:file.id}));return;
    }
    const kind = fileKind(file.mime_type);
    if (kind === "image" || kind === "video") {
      writeDriveUrl({v:"drive",f:file.folder_id,p:file.id});
      setPreview(file);
    } else {
      window.location.href = filesApi.downloadUrl(file.id);
    }
  }

  function updateWatchProgress(progress: WatchProgress) {
    const update = (items: FileItem[]) => items.map((file) => file.id === progress.file_id ? {
      ...file,
      watch_position_seconds: progress.position_seconds,
      watch_duration_seconds: progress.duration_seconds,
      watch_completed_at: progress.completed_at,
      watch_updated_at: progress.updated_at,
    } : file);
    setFiles(update);
    setSearchResults((previous) => previous && { ...previous, files: update(previous.files) });
  }

  const previewDialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(!preview)return;
    const dialog=previewDialog.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[preview?.id]);
  function closePreview() {
    closeDriveLevel("p", () => { setPreview(null);writeDriveUrl({p:null},true); });
  }

  async function openMediaFolder(folderId: string) {
    try {
      const { breadcrumb: trail } = await foldersApi.breadcrumb(folderId);
      setBreadcrumb([{ id: null, name: impersonating ? `Drive de ${impersonating.username}` : "Meu Drive" },
        ...trail.map((folder) => ({ id: folder.id, name: folder.name }))]);
      setSearchQuery("");
      setSearchResults(null);
      applyView("drive");writeDriveUrl({v:"drive",f:folderId,p:null,s:null,t:null,e:null,filter:null});
      await loadFolder(folderId);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : "Não foi possível abrir a pasta.", true);
    }
  }

  const usagePct = usage ? Math.min(100, Math.round((usage.usedBytes / usage.quotaBytes) * 100)) : 0;


  const showingSearch = searchResults !== null;
  const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
  const visibleFolders = [...(showingSearch ? searchResults!.folders : folders)].sort((a,b) =>
    (sortOrder === "size" ? (b.size_bytes ?? 0)-(a.size_bytes ?? 0) : sortOrder === "date" ? b.updated_at.localeCompare(a.updated_at) : 0)
    || collator.compare(a.name,b.name));
  const visibleFiles = [...(showingSearch ? searchResults!.files : files)].sort((a,b) =>
    (sortOrder === "size" ? b.size-a.size : sortOrder === "date" ? b.updated_at.localeCompare(a.updated_at) : 0)
    || collator.compare(a.original_name,b.original_name));
  const selectedCount = selection.files.length + selection.folders.length;
  const isEmpty = !folderError && !loading && visibleFolders.length === 0 && visibleFiles.length === 0;

  return (
    <MusicProvider key={impersonating?.userId??user.id} scope={impersonating?.userId??user.id}>
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <Logo size={52} />
          <span className="wordmark">rwz drive</span>
        </div>

        <div data-drive-menu style={{ position: "relative" }}>
          <button className={styles.newButton} onClick={() => {
            if (mainView !== "drive") {
              setSearchQuery("");
              setSearchResults(null);
              void loadFolder(currentFolderId);
            }
            setMainView("drive");
            setNewMenuOpen((v) => !v);
          }}>
            <PlusIcon size={16} />
            Novo
          </button>
          {newMenuOpen && (
            <div className={styles.newMenu}>
              <button
                className={styles.newMenuItem}
                onClick={() => {
                  setNewMenuOpen(false);
                  setPendingAction({ type: "new-folder" });
                }}
              >
                <FolderIcon size={16} /> Nova pasta
              </button>
              <button
                className={styles.newMenuItem}
                onClick={() => {
                  setNewMenuOpen(false);
                  fileInputRef.current?.click();
                }}
              >
                <FileIcon size={16} /> Enviar arquivos
              </button>
              <button
                className={styles.newMenuItem}
                onClick={() => {
                  setNewMenuOpen(false);
                  folderInputRef.current?.click();
                }}
              >
                <UploadIcon size={16} /> Enviar pasta
              </button>
            </div>
          )}
        </div>

        <nav>
          <button
            className={`${styles.navItem} ${mainView === "drive" ? styles.navItemActive : ""}`}
            onClick={() => {
              setMainView("drive");
              setSearchQuery("");
              setSearchResults(null);
              void loadFolder(currentFolderId);
            }}
          >
            <FolderIcon size={16} /> {impersonating ? `Drive de ${impersonating.username}` : "Meu Drive"}
          </button>
          <button
            className={`${styles.navItem} ${mainView === "media" ? styles.navItemActive : ""}`}
            onClick={() => {
              setMainView("media");
              setSearchQuery("");
              setSearchResults(null);
            }}
          >
            <VideoIcon size={16} /> Assistir
          </button>
          <button className={`${styles.navItem} ${mainView === "tv" ? styles.navItemActive : ""}`} onClick={openTV}>
            <TvIcon size={16} /> Modo TV
          </button>
          <button className={`${styles.navItem} ${mainView === "music" ? styles.navItemActive : ""}`} onClick={()=>{setMainView("music");setSearchQuery("");setSearchResults(null);}}>
            <MusicIcon size={16} /> Músicas
          </button>
          <button className={`${styles.navItem} ${mainView === "storage" ? styles.navItemActive : ""}`}
            onClick={() => { setMainView("storage"); }}>
            <FolderIcon size={16} /> Espaço por pasta
          </button>
          <button
            className={`${styles.navItem} ${mainView === "shares" ? styles.navItemActive : ""}`}
            onClick={() => setMainView("shares")}
          >
            <ShareIcon size={16} /> Compartilhamentos
          </button>
          {user.role === "admin" && (
            <button
              className={`${styles.navItem} ${mainView === "users" ? styles.navItemActive : ""}`}
              onClick={() => { setMainView("users"); }}
            >
              <UsersIcon size={16} /> Usuários
            </button>
          )}
        </nav>

        {impersonating && (
          <div className={styles.impersonationBanner}>
            <div>
              Vendo como <strong>{impersonating.username}</strong>
            </div>
            <button className="btn" onClick={stopImpersonating}>
              Voltar ao meu Drive
            </button>
          </div>
        )}

        <div className={styles.sidebarFooter}>
          <div className={styles.storageBox}>
            <div className={styles.storageLabel}>Armazenamento</div>
            <div className={styles.storageBar}>
              <div
                className={styles.storageBarFill}
                style={{
                  width: `${usagePct}%`,
                  background: usagePct >= 95 ? "var(--danger)" : usagePct >= 80 ? "var(--warning)" : undefined,
                }}
              />
            </div>
            <div className={styles.storageText}>
              {usage ? `${formatBytes(usage.usedBytes)} de ${formatBytes(usage.quotaBytes)}` : "..."}
            </div>
          </div>
        </div>
      </aside>

      <div className={styles.main}>
        <div className={styles.topbar}>
          <strong className="mobile-only mobile-title">{viewNames[mainView]}</strong><div id="view-actions" className="mobile-only"/>
          {(mainView==="drive"||mainView==="music"||mainView==="media") && <button className="mobile-only btn-icon" aria-label="Buscar" onClick={() => {setSearchOpen(true);requestAnimationFrame(()=>searchInput.current?.focus());}}><SearchIcon/></button>}
          <div className={styles.searchWrap} data-open={searchOpen}>
            {searchOpen && <button className="btn-icon" aria-label="Fechar busca" onClick={()=>{setSearchOpen(false);void handleSearch("");}}><CloseIcon/></button>}
            <span className={styles.searchIcon}>
              <SearchIcon size={16} />
            </span>
            <input
              ref={searchInput} onKeyDown={e=>{if(e.key==="Escape"){setSearchOpen(false);void handleSearch("");}}} aria-label="Buscar" className={styles.searchInput}
              placeholder={mainView === "media" ? "Buscar séries, filmes e episódios..." : mainView === "music" ? "Buscar músicas, artistas e álbuns..." : "Buscar arquivos e pastas..."}
              value={searchQuery}
              onChange={(e) => handleSearch(e.target.value)}
            />
          </div>

          <div data-drive-menu className={styles.userMenu}>
            <button aria-label="Menu da conta" aria-expanded={userMenuOpen} className={styles.userAvatar} onClick={() => setUserMenuOpen((v) => !v)}>
              {user.username.slice(0, 2).toUpperCase()}
            </button>
            {userMenuOpen && (
              <div className={styles.userDropdown}>
                <div className={styles.userDropdownName}>{user.username}</div>
                <button className={styles.dropdownItem} onClick={handleLogout}>
                  Sair
                </button>
              </div>
            )}
          </div>
        </div>

        <div
          className={`${styles.content} ${dragOver && mainView === "drive" ? styles.contentDragOver : ""}`}
          onDragEnter={mainView === "drive" ? handleDragEnter : undefined}
          onDragOver={mainView === "drive" ? (e) => e.preventDefault() : undefined}
          onDragLeave={mainView === "drive" ? handleDragLeave : undefined}
          onDrop={mainView === "drive" ? handleDrop : undefined}
        >
          {mainView === "shares" ? (
            <SharesPanel notify={notify} />
          ) : mainView === "users" ? (
            <UsersPanel notify={notify} onViewAsUser={viewAsUser} />
          ) : mainView === "media" ? (
            <MediaPanel key={impersonating?.userId ?? user.id} query={searchQuery} onOpenFolder={openMediaFolder} onOpenTV={openTV} />
          ) : mainView === "tv" ? (
            <TVPanel key={impersonating?.userId ?? user.id} />
          ) : mainView === "storage" ? (
            <StoragePanel key={impersonating?.userId ?? user.id} onOpenFolder={openMediaFolder} />
          ) : mainView === "music" ? (
            <MusicPanel query={searchQuery} onOpenDrive={()=>{setMainView("drive");setSearchQuery("");setSearchResults(null);void loadFolder(currentFolderId);}} onOpenFolder={openMediaFolder}/>
          ) : (
            <>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) uploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            hidden
            // @ts-expect-error - atributo não padronizado, suportado pelos navegadores baseados em Chromium/Safari
            webkitdirectory=""
            onChange={(e) => {
              if (e.target.files?.length) uploadFiles(e.target.files);
              e.target.value = "";
            }}
          />

          {!showingSearch && (
            <div className={styles.breadcrumbs}>
              {breadcrumb.map((crumb, idx) => (
                <span key={crumb.id ?? "root"} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {idx > 0 && <span>/</span>}
                  {idx === breadcrumb.length - 1 ? (
                    <span className={styles.breadcrumbCurrent}>{crumb.name}</span>
                  ) : (
                    <button className={styles.breadcrumbItem} onClick={() => navigateToCrumb(idx)}>
                      {crumb.name}
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {showingSearch && <h1 className={styles.sectionTitle}>Resultados para "{searchQuery}"</h1>}

          {mobile && <div className="drive-tools">
            {selectionMode ? <><strong>{selectedCount} selecionados</strong><button className="btn" disabled={visibleFiles.length+visibleFolders.length>1000} onClick={()=>setSelection({files:visibleFiles.map(f=>f.id),folders:visibleFolders.map(f=>f.id)})}>Selecionar tudo</button><button className="btn" onClick={()=>{setSelectionMode(false);setSelection({files:[],folders:[]});}}>Concluir</button>
            <div className="batch-bar"><button className="btn" disabled={!selectedCount||batchBusy} onClick={()=>setBatchModal("move")}>Mover</button><button className="btn btn-danger" disabled={!selectedCount||batchBusy} onClick={()=>setBatchModal("trash")}>Excluir</button></div></>
            : <><button className="btn" onClick={()=>setSheet("sort")}>Ordenar</button><button className="btn-icon" aria-label={viewMode==="list"?"Mostrar grade":"Mostrar lista"} onClick={toggleMode}>{viewMode==="list"?<GridIcon/>:<HamburgerIcon/>}</button><button className="btn" onClick={()=>setSelectionMode(true)}>Selecionar</button></>}
          </div>}
          <div className={styles.fileToolbar}>
            <button className="btn" onClick={toggleMode}>{viewMode==="list"?"Mostrar grade":"Mostrar lista"}</button>
            <label>Ordenar<select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
              <option value="name">Nome (A–Z)</option><option value="date">Atualizados recentemente</option>
              <option value="size">Maior tamanho</option></select></label>
            <button type="button" className="btn" onClick={() => {
              setSelectionMode(!selectionMode); setSelection({ files: [], folders: [] });
            }}>{selectionMode ? "Concluir seleção" : "Selecionar itens"}</button>
            {selectionMode && <>
              <button type="button" className="btn" disabled={visibleFiles.length+visibleFolders.length > 1000}
                onClick={() => setSelection({ files: visibleFiles.map((file) => file.id), folders: visibleFolders.map((folder) => folder.id) })}>Selecionar todos</button>
              <span>{selectedCount} selecionados</span>
              <button type="button" className="btn" disabled={!selectedCount || batchBusy} onClick={() => setBatchModal("move")}>Mover selecionados</button>
              <button type="button" className="btn btn-danger" disabled={!selectedCount || batchBusy} onClick={() => setBatchModal("trash")}>Excluir selecionados</button>
            </>}
          </div>

          {folderError && !showingSearch && <div className={styles.emptyState} role="alert"><Mascot glyph="alert"/><p>{folderError}</p><button className="btn" onClick={()=>void loadFolder(currentFolderId)}>Tentar de novo</button></div>}
          {isEmpty && (
            <div className={styles.emptyState}>
              <Mascot glyph={showingSearch?"search":"folder"} size={80} />
              <div className={styles.emptyStateTitle} style={{ marginTop: 14 }}>
                {showingSearch ? "Nada encontrado" : "Esta pasta está vazia"}
              </div>
              <p>{showingSearch ? "Tente outro termo de busca." : "Arraste arquivos aqui ou use o botão Novo."}</p>
            </div>
          )}

          {loading && !showingSearch && <div className="drive-skeleton" aria-label="Carregando arquivos" role="status">{[0,1,2,3].map(i=><div key={i} className="skeleton">{i===0 && <div className="loading-state"><Mascot size={48}/></div>}</div>)}</div>}
          {!isEmpty && ((!loading && !folderError) || showingSearch) && (
            <div className={styles.grid} data-mode={viewMode}>
              {visibleFolders.map((folder) => (
                <div
                  key={folder.id}
                  className={`${styles.card} ${selection.folders.includes(folder.id) ? styles.cardSelected : ""}`}
                  
                >
                  {selectionMode && <input type="checkbox" className={styles.itemCheckbox}
                    aria-label={"Selecionar pasta " + folder.name} checked={selection.folders.includes(folder.id)}
                    onClick={(event) => event.stopPropagation()} onChange={() => toggleSelection("folders",folder.id)} />}
                  <div className={styles.cardIcon} style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                    <FolderIcon size={20} />
                  </div>
                  <button type="button" className={styles.cardTarget} aria-label={folder.name} {...holdItem("folders",folder.id)} onClick={()=>{if(held.current){held.current=false;return;} selectionMode ? toggleSelection("folders",folder.id) : navigateTo(folder.id, folder.name);}}/>
                  <span className={styles.cardName} aria-hidden="true">{folder.name}</span>
                  <div className={styles.cardMeta}>{folder.size_bytes === undefined ? "Pasta" : formatBytes(folder.size_bytes) + " · " + folder.file_count + (folder.file_count === 1 ? " arquivo" : " arquivos")} · {formatDate(folder.updated_at)}</div>

                  <div data-drive-menu className={styles.cardActions}>
                    <button
                      aria-label={"Ações de "+folder.name} aria-expanded={openMenuId === folder.id} className={styles.cardMenuBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(openMenuId === folder.id ? null : folder.id);
                      }}
                    >
                      <MenuDotsIcon size={14} />
                    </button>
                    {openMenuId === folder.id && (
                      <ActionMenu title={folder.name} onClose={()=>setOpenMenuId(null)}>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            window.location.href = foldersApi.downloadZipUrl(folder.id);
                          }}
                        >
                          <DownloadIcon size={14} /> Baixar (.zip)
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "rename-folder", folder });
                          }}
                        >
                          <EditIcon size={14} /> Renomear
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "move-folder", folder });
                          }}
                        >
                          <MoveIcon size={14} /> Mover
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "share-folder", folder });
                          }}
                        >
                          <ShareIcon size={14} /> Compartilhar
                        </button>
                        <button
                          className={`${styles.dropdownItem} btn-danger`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "delete-folder", folder });
                          }}
                        >
                          <TrashIcon size={14} /> Excluir
                        </button>
                      </ActionMenu>
                    )}
                  </div>
                </div>
              ))}

              {visibleFiles.map((file) => (
                <div key={file.id} className={`${styles.card} ${selection.files.includes(file.id) ? styles.cardSelected : ""}`}
                  >
                  {selectionMode && <input type="checkbox" className={styles.itemCheckbox}
                    aria-label={"Selecionar arquivo " + file.original_name} checked={selection.files.includes(file.id)}
                    onClick={(event) => event.stopPropagation()} onChange={() => toggleSelection("files",file.id)} />}
                  {fileKind(file.mime_type) === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={filesApi.streamUrl(file.id)} alt={file.original_name} loading="lazy" decoding="async" className={styles.cardThumb} />
                  ) : (
                    <div className={styles.cardIcon} style={{ background: "var(--surface-2)", color: "var(--text-dim)" }}>
                      {iconFor(file.mime_type)}
                    </div>
                  )}
                  <button type="button" className={styles.cardTarget} aria-label={file.original_name} {...holdItem("files",file.id)} onClick={()=>{if(held.current){held.current=false;return;} selectionMode ? toggleSelection("files",file.id) : openFile(file);}}/>
                  <span className={styles.cardName} aria-hidden="true">{file.original_name}</span>
                  <div className={styles.cardMeta}>
                    {formatBytes(file.size)} · {formatDate(file.updated_at)}
                    {file.watch_completed_at && " · Assistido"}
                    {fileKind(file.mime_type) === "video" &&
                      !!file.watch_position_seconds &&
                      !file.watch_completed_at &&
                      !!file.watch_duration_seconds &&
                      ` · ${formatDuration(file.watch_position_seconds)} de ${formatDuration(file.watch_duration_seconds)}`}
                  </div>
                  {fileKind(file.mime_type) === "video" &&
                    !!file.watch_position_seconds &&
                    !file.watch_completed_at &&
                    !!file.watch_duration_seconds && (
                      <div className={styles.cardProgressTrack}>
                        <div
                          className={styles.cardProgressFill}
                          style={{
                            width: `${Math.min(100, (file.watch_position_seconds / file.watch_duration_seconds) * 100)}%`,
                          }}
                        />
                      </div>
                    )}

                  <div data-drive-menu className={styles.cardActions}>
                    <button
                      aria-label={"Ações de "+file.original_name} aria-expanded={openMenuId === file.id} className={styles.cardMenuBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(openMenuId === file.id ? null : file.id);
                      }}
                    >
                      <MenuDotsIcon size={14} />
                    </button>
                    {openMenuId === file.id && (
                      <ActionMenu title={file.original_name} onClose={()=>setOpenMenuId(null)}>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            window.location.href = filesApi.downloadUrl(file.id);
                          }}
                        >
                          <DownloadIcon size={14} /> Baixar
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "rename-file", file });
                          }}
                        >
                          <EditIcon size={14} /> Renomear
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "move-file", file });
                          }}
                        >
                          <MoveIcon size={14} /> Mover
                        </button>
                        <button
                          className={styles.dropdownItem}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "share-file", file });
                          }}
                        >
                          <ShareIcon size={14} /> Compartilhar
                        </button>
                        <button
                          className={`${styles.dropdownItem} btn-danger`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(null);
                            setPendingAction({ type: "delete-file", file });
                          }}
                        >
                          <TrashIcon size={14} /> Excluir
                        </button>
                      </ActionMenu>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
            </>
          )}
        </div>
      </div>

      {batchModal === "move" && <MoveModal excludeFolderIds={selection.folders}
        onCancel={() => { if (!batchBusy) setBatchModal(null); }}
        onMove={(id) => { if (!batchBusy) void batchAction("move",id); }} />}
      {batchModal === "trash" && <ConfirmModal title={"Excluir " + selectedCount + " itens?"}
        description="As pastas selecionadas e seu conteúdo serão excluídos do Drive."
        confirmLabel={batchBusy ? "Excluindo…" : "Excluir selecionados"} danger
        onCancel={() => { if (!batchBusy) setBatchModal(null); }} onConfirm={() => { if (!batchBusy) void batchAction("trash"); }} />}

      {/* ---------- Modais ---------- */}
      {pendingAction?.type === "new-folder" && (
        <PromptModal title="Nova pasta" confirmLabel="Criar" onConfirm={createFolder} onCancel={() => setPendingAction(null)} />
      )}
      {pendingAction?.type === "rename-folder" && (
        <PromptModal
          title="Renomear pasta"
          initialValue={pendingAction.folder.name}
          confirmLabel="Salvar"
          onConfirm={(name) => renameFolder(pendingAction.folder, name)}
          onCancel={() => setPendingAction(null)}
        />
      )}
      {pendingAction?.type === "rename-file" && (
        <PromptModal
          title="Renomear arquivo"
          initialValue={pendingAction.file.original_name}
          confirmLabel="Salvar"
          onConfirm={(name) => renameFile(pendingAction.file, name)}
          onCancel={() => setPendingAction(null)}
        />
      )}
      {pendingAction?.type === "delete-folder" && (
        <ConfirmModal
          title="Excluir pasta"
          description={`Tem certeza que deseja excluir "${pendingAction.folder.name}" e todo o seu conteúdo?`}
          confirmLabel="Excluir"
          danger
          onConfirm={() => deleteFolder(pendingAction.folder)}
          onCancel={() => setPendingAction(null)}
        />
      )}
      {pendingAction?.type === "delete-file" && (
        <ConfirmModal
          title="Excluir arquivo"
          description={`Tem certeza que deseja excluir "${pendingAction.file.original_name}"?`}
          confirmLabel="Excluir"
          danger
          onConfirm={() => deleteFile(pendingAction.file)}
          onCancel={() => setPendingAction(null)}
        />
      )}
      {pendingAction?.type === "move-folder" && (
        <MoveModal
          excludeFolderId={pendingAction.folder.id}
          onMove={(targetId) => moveFolder(pendingAction.folder, targetId)}
          onCancel={() => setPendingAction(null)}
        />
      )}
      {pendingAction?.type === "move-file" && (
        <MoveModal onMove={(targetId) => moveFile(pendingAction.file, targetId)} onCancel={() => setPendingAction(null)} />
      )}
      {pendingAction?.type === "share-folder" && (
        <ShareModal
          mode="create"
          type="folder"
          targetId={pendingAction.folder.id}
          targetName={pendingAction.folder.name}
          onCancel={() => setPendingAction(null)}
          onSaved={() => {
            setPendingAction(null);
            setMainView("shares");
          }}
          notify={notify}
        />
      )}
      {pendingAction?.type === "share-file" && (
        <ShareModal
          mode="create"
          type="file"
          targetId={pendingAction.file.id}
          targetName={pendingAction.file.original_name}
          onCancel={() => setPendingAction(null)}
          onSaved={() => {
            setPendingAction(null);
            setMainView("shares");
          }}
          notify={notify}
        />
      )}

      {/* ---------- Preview ---------- */}
      {preview && (
        <dialog ref={previewDialog} onCancel={e=>{e.preventDefault();closePreview();}} aria-modal="true" aria-label={preview.original_name} className={styles.previewOverlay} onClick={closePreview}>
          <button aria-label="Fechar prévia" className={styles.previewClose} onClick={e=>{e.stopPropagation();closePreview();}}>
            <CloseIcon/>
          </button>
          <div onClick={(e) => e.stopPropagation()}>
            {fileKind(preview.mime_type) === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img onTouchStart={e=>{swipe.current={x:e.touches[0].clientX,y:e.touches[0].clientY};}} onTouchEnd={e=>{const point=e.changedTouches[0];if(swipe.current && point.clientY-swipe.current.y>60 && Math.abs(point.clientX-swipe.current.x)<point.clientY-swipe.current.y) closePreview();swipe.current=null;}} src={filesApi.streamUrl(preview.id)} alt={preview.original_name} className={styles.previewImg} />
            ) : (
              <VideoPlayer
                key={preview.id}
                fileId={preview.id}
                title={preview.original_name}
                className={styles.previewVideo}
                onProgress={updateWatchProgress} onBack={closePreview}
              />
            )}
          </div>
          <div className={styles.previewCaption}>
            {preview.original_name} · {formatBytes(preview.size)} · {formatDate(preview.created_at)}
          </div>
        </dialog>
      )}

      {/* ---------- Toast & upload progress ---------- */}
      {toast && <Toast message={toast.message} variant={toast.danger ? "danger" : "default"} />}

      {mobile && <TabBar view={mainView} more={sheet==="more"} onMore={()=>setSheet("more")} navigate={view=>{setMainView(view);setSearchQuery("");setSearchResults(null);}}/>}
      {mobile && mainView==="drive" && !selectionMode && <button className="drive-fab" aria-label="Novo" onClick={()=>setSheet("new")}><PlusIcon size={26}/></button>}
      {sheet==="more" && <Sheet title="Mais" onClose={()=>setSheet(null)}><div className="sheet-menu">
        {(["storage","shares",...(user.role==="admin"?["users" as const]:[])] as const).map(v=><button key={v} onClick={()=>setMainView(v)}>{viewNames[v]}</button>)}
        {impersonating && <p>Vendo como {impersonating.username} <button className="btn" onClick={stopImpersonating}>Voltar ao meu Drive</button></p>}
        {usage && <p>Armazenamento · {formatBytes(usage.usedBytes)} de {formatBytes(usage.quotaBytes)}<progress value={usagePct} max={100}/></p>}
        <button onClick={handleLogout}>Sair</button></div></Sheet>}
      {sheet==="new" && <Sheet title="Novo" onClose={()=>setSheet(null)}><div className="sheet-menu">
        <button onClick={()=>{setSheet(null);setPendingAction({type:"new-folder"});}}><FolderIcon/>Nova pasta</button>
        <button onClick={()=>{fileInputRef.current?.click();setSheet(null);}}><FileIcon/>Enviar arquivos</button>
        <button onClick={()=>{folderInputRef.current?.click();setSheet(null);}}><UploadIcon/>Enviar pasta</button></div></Sheet>}
      {sheet==="sort" && <Sheet title="Ordenar" onClose={()=>setSheet(null)}><div className="sheet-menu">{[["name","Nome"],["date","Atualizados recentemente"],["size","Maior tamanho"]].map(([value,label])=><button key={value} aria-pressed={sortOrder===value} onClick={()=>{setSortOrder(value);setSheet(null);}}>{label}</button>)}</div></Sheet>}
      {uploadProgress && <button className="upload-pill btn" onClick={()=>setSheet("upload")}>{uploadProgress.retrying?"Tentando de novo":"Enviando"} {Math.min(uploadProgress.total,uploadProgress.completed+1)}/{uploadProgress.total} · {Math.round((uploadProgress.completed+uploadProgress.currentFilePct/100)/uploadProgress.total*100)}%</button>}
      {sheet==="upload" && uploadProgress && (
        <Sheet title="Envio de arquivos" onClose={()=>setSheet(null)}>
        <div className={styles.uploadProgressTitle}>
            {uploadProgress.retrying
              ? `Conexão instável, tentando de novo: ${uploadProgress.currentFile}`
              : uploadProgress.currentFile
              ? `Enviando (${uploadProgress.completed + 1}/${uploadProgress.total}): ${uploadProgress.currentFile}`
              : "Upload concluído"}
          </div>
          <div className={styles.storageBar}>
            <div
              className={styles.storageBarFill}
              style={{
                width: `${Math.round(((uploadProgress.completed + uploadProgress.currentFilePct / 100) / uploadProgress.total) * 100)}%`,
                background: uploadProgress.retrying ? "var(--warning)" : undefined,
              }}
            />
          </div>
        </Sheet>
      )}
    </div>
    </MusicProvider>
  );
}
