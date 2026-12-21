export const OPTION_STYLES = [
  {
    label: "A",
    bg: "bg-rose-500 hover:bg-rose-600 active:bg-rose-700 text-white",
    bar: "bg-rose-500",
    border: "border-rose-200",
    softBg: "bg-rose-50",
    badge: "bg-rose-100 text-rose-700",
    solidBadge: "bg-white/25 text-white",
  },
  {
    label: "B",
    bg: "bg-sky-500 hover:bg-sky-600 active:bg-sky-700 text-white",
    bar: "bg-sky-500",
    border: "border-sky-200",
    softBg: "bg-sky-50",
    badge: "bg-sky-100 text-sky-700",
    solidBadge: "bg-white/25 text-white",
  },
  {
    label: "C",
    bg: "bg-amber-400 hover:bg-amber-500 active:bg-amber-600 text-slate-900",
    bar: "bg-amber-400",
    border: "border-amber-200",
    softBg: "bg-amber-50",
    badge: "bg-amber-100 text-amber-800",
    solidBadge: "bg-black/15 text-slate-900",
  },
  {
    label: "D",
    bg: "bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white",
    bar: "bg-emerald-500",
    border: "border-emerald-200",
    softBg: "bg-emerald-50",
    badge: "bg-emerald-100 text-emerald-700",
    solidBadge: "bg-white/25 text-white",
  },
] as const;

export function getOrCreatePlayerId(): string {
  const key = "panquiz_player_id";
  let id = localStorage.getItem(key);
  if (!id || id.length < 8) {
    id = crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export function saveHostToken(code: string, token: string): void {
  sessionStorage.setItem(`panquiz_host_${code}`, token);
  localStorage.setItem(`panquiz_host_${code}`, token);
}

export function getHostToken(code: string): string | null {
  return sessionStorage.getItem(`panquiz_host_${code}`) ?? localStorage.getItem(`panquiz_host_${code}`);
}
