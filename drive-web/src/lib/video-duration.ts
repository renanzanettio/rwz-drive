export function measureDuration(url: string, signal: AbortSignal, timeout=25000): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    let settled = false;
    const timer = setTimeout(() => finish(new Error("O vídeo demorou para responder.")), timeout);
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      video.onloadedmetadata = null;
      video.onerror = null;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      const duration = video.duration;
      video.removeAttribute("src");
      video.load();
      if (error) reject(error);
      else if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) reject(new Error("Duração inválida."));
      else resolve(duration);
    }
    const abort = () => finish(new Error("Preparação cancelada."));
    signal.addEventListener("abort", abort, { once: true });
    video.preload = "metadata";
    video.onloadedmetadata = () => finish();
    video.onerror = () => finish(new Error("O navegador não conseguiu ler este formato."));
    if (signal.aborted) abort();
    else video.src = url;
  });
}

