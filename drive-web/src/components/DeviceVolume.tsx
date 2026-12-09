"use client";
import { useEffect, useState, type RefObject } from "react";

const preference = "rwz-device-volume";

function savedLevel() {
  try {
    const stored = localStorage.getItem(preference);
    const value = stored === null
      ? JSON.parse(localStorage.getItem("rwz-jam-player") || "{}").volume
      : Number(stored);
    if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) return value;
  } catch {}
  return 1;
}

export function DeviceVolume({ media }: { media: RefObject<HTMLMediaElement> }) {
  const [level, setLevel] = useState(1);
  useEffect(() => {
    const player = media.current;
    if (!player) return;
    player.volume = savedLevel();
    const update = () => {
      setLevel(player.muted ? 0 : player.volume);
      try { localStorage.setItem(preference, String(player.volume)); } catch {}
    };
    update();
    player.addEventListener("volumechange", update);
    return () => player.removeEventListener("volumechange", update);
  }, [media]);
  return <label className="device-volume" title="Volume neste aparelho">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9h4l5-4v14l-5-4H3z"/>{level>0 ? <path d="M16 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12"/> : <path d="m16 9 5 6m0-6-5 6"/>}
    </svg>
    <input type="range" aria-label="Volume neste aparelho" aria-valuetext={Math.round(level*100)+"%"} min="0" max="1" step=".01" value={level} onChange={event => {
      if (media.current) {
        media.current.muted = false;
        media.current.volume = Number(event.target.value);
        setLevel(media.current.volume);
      }
    }}/>
    <span aria-hidden="true">{Math.round(level*100)}%</span>
  </label>;
}
