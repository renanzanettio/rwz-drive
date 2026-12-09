"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

// Keep the media element mounted so switching presentation never reloads the stream.
export function usePlayerWindow(ref: RefObject<HTMLDivElement>) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const leave = useCallback(() => {
    const player = ref.current;
    if (player?.hasAttribute("popover")) {
      player.hidePopover?.();
      player.removeAttribute("popover");
    }
    setExpanded(false);
    if (trigger.current?.isConnected) trigger.current.focus({preventScroll:true});
    trigger.current = null;
  }, [ref]);

  async function toggle() {
    if (expanded) { leave(); return; }
    if (document.fullscreenElement) await document.exitFullscreen();
    const player = ref.current;
    if (!player) return;
    trigger.current = document.activeElement as HTMLElement;
    if (player.showPopover) {
      player.setAttribute("popover","manual");
      player.showPopover();
    }
    setExpanded(true);
  }
  useEffect(() => {
    if (!expanded) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const dialog = (event.target as Element)?.closest("dialog[open]");
      if (dialog && !dialog.contains(ref.current)) return;
      event.preventDefault();
      event.stopPropagation();
      leave();
    }
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [expanded, leave, ref]);
  return {expanded, toggle, leave};
}
