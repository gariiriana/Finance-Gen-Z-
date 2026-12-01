const STORAGE_KEY = "fgzm_reset_attempts";
const COOLDOWN_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_PER_HOUR = 5;

function readAttempts(nowMs: number): number[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (ts): ts is number => typeof ts === "number" && Number.isFinite(ts) && nowMs - ts < HOUR_MS,
    );
  } catch {
    return [];
  }
}

export function getResetLimitState(nowMs: number = Date.now()): {
  cooldownRemainingSec: number;
  remainingInHour: number;
  canSend: boolean;
} {
  const attempts = readAttempts(nowMs);
  const last = attempts.length > 0 ? Math.max(...attempts) : 0;
  const elapsed = nowMs - last;
  const cooldownRemainingSec =
    last > 0 && elapsed < COOLDOWN_MS ? Math.ceil((COOLDOWN_MS - elapsed) / 1000) : 0;
  const remainingInHour = Math.max(0, MAX_PER_HOUR - attempts.length);

  return {
    cooldownRemainingSec,
    remainingInHour,
    canSend: cooldownRemainingSec === 0 && remainingInHour > 0,
  };
}

export function recordResetAttempt(nowMs: number = Date.now()): void {
  const attempts = readAttempts(nowMs);
  attempts.push(nowMs);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}
