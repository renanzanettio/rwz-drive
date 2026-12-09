type Params = Partial<Record<"v"|"f"|"p"|"t"|"s"|"e"|"filter", string | null>>;
export function writeDriveUrl(values: Params, replace = false) {
  const url = new URL(location.href);
  for (const [key,value] of Object.entries(values)) {
    if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
  }
  if (url.href === location.href) return;
  const state = { ...history.state, rwzParent: replace ? history.state?.rwzParent : location.href };
  if (replace) history.replaceState(state,"",url); else history.pushState(state,"",url);
}

export function closeDriveLevel(key: "p" | "e" | "t", fallback: () => void) {
  const parent = history.state?.rwzParent;
  if (parent && !new URL(parent).searchParams.get(key)) history.back();
  else fallback();
}
