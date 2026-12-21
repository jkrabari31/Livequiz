import { useEffect, useState } from "react";

export function useCountdown(
  startedAt: number | null,
  endTime: number | null,
  clockOffsetMs: number,
  active: boolean
): { remainingSec: number; remainingMs: number; progressPct: number } {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active || !endTime) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [active, endTime]);

  if (!active || !endTime) {
    return { remainingSec: 0, remainingMs: 0, progressPct: 0 };
  }

  const serverNow = now + clockOffsetMs;
  const remainingMs = Math.max(0, endTime - serverNow);
  const totalMs = startedAt ? Math.max(1000, endTime - startedAt) : Math.max(1000, remainingMs);
  const progressPct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const remainingSec = Math.ceil(remainingMs / 1000);

  return { remainingSec, remainingMs, progressPct };
}
